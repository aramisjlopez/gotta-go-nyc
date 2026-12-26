/**
 * The parts of the map people have already seen, kept for when there is no signal.
 *
 * A block of Manhattan is close to a megabyte of map, so there is a limit in bytes and not only in number. The oldest go
 * first. Phones that run low on space throw away a site's whole storage at once, and then nothing works offline.
 */

export const TILES_CACHE = 'gotta-go-map';

export const MAX_BYTES = 60 * 1024 * 1024;
export const MAX_ITEMS = 600;

/** Set on what we store, because a cache cannot say how big a thing is or when it came in. */
const SIZE = 'x-size';
const STORED = 'x-stored';

/** After this long the list of tiles may point at tiles that are gone. Ask first, use the kept one when nobody answers. */
const INDEX_FRESH = 2 * 24 * 3_600_000;

/** Files that never change under the same address: tiles, letters, icons. The rest says which tiles exist. */
export function isFixed(url: URL): boolean {
  return /\.(pbf|mvt|png|webp|jpe?g)$/.test(url.pathname) || /\/(fonts|sprites|glyphs)\//.test(url.pathname);
}

async function store(cache: Cache, request: Request, response: Response, now: number): Promise<void> {
  const body = await response.arrayBuffer();
  const headers = new Headers({ [SIZE]: String(body.byteLength), [STORED]: String(now) });
  const type = response.headers.get('content-type');
  if (type) headers.set('content-type', type);
  // Remove first, so that a refreshed one moves to the back of the line.
  await cache.delete(request);
  await cache.put(request, new Response(body, { status: 200, headers }));
}

/** Throws out the oldest until both limits hold. Returns how many went. */
export async function trim(cache: Cache, maxBytes = MAX_BYTES, maxItems = MAX_ITEMS): Promise<number> {
  const keys = await cache.keys();
  const sizes = await Promise.all(
    keys.map(async (key) => Number((await cache.match(key))?.headers.get(SIZE)) || 50_000),
  );
  let bytes = sizes.reduce((sum, size) => sum + size, 0);
  let items = keys.length;
  let gone = 0;
  while (gone < keys.length && (bytes > maxBytes || items > maxItems)) {
    bytes -= sizes[gone] as number;
    items -= 1;
    await cache.delete(keys[gone] as Request);
    gone += 1;
  }
  return gone;
}

export interface MapFetch {
  request: Request;
  cache: Cache;
  fetch: (request: Request) => Promise<Response>;
  /** Work that may go on after the answer is out. */
  later: (work: Promise<unknown>) => void;
  now: number;
}

export async function mapFile({ request, cache, fetch, later, now }: MapFetch): Promise<Response> {
  const kept = await cache.match(request);
  const ask = async () => {
    const response = await fetch(request);
    if (response.status === 200 && response.type !== 'opaque') {
      later(store(cache, request, response.clone(), now).catch(() => {}));
    }
    return response;
  };

  if (!kept) return ask();
  if (isFixed(new URL(request.url))) return kept;

  const age = now - (Number(kept.headers.get(STORED)) || 0);
  if (age < INDEX_FRESH) {
    later(ask().catch(() => {}));
    return kept;
  }
  try {
    const response = await ask();
    return response.ok ? response : kept;
  } catch {
    return kept;
  }
}
