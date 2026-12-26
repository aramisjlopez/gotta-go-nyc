import type { PlacesFile } from './types.ts';
import { checkPlaces } from './validate.ts';

/**
 * Where the list of places comes from.
 *
 * 1. At once: `/data/places.json`. The offline worker answers with the copy kept on the phone, so this works underground.
 * 2. Then, quietly: is there a newer list on our own site, or in the open data feed? A fix that was merged an hour ago is
 *    in the feed before the site itself is built again. A tiny `version.json` answers that, so nobody downloads the whole
 *    list to find out it is the same one.
 *
 * A newer list is kept on the phone and handed to `onNewer`. Older and broken files are ignored.
 */

/** Also the name the offline worker uses. Both read and write this one copy. */
export const PLACES_CACHE = 'gotta-go-places';

const BASE = import.meta.env.BASE_URL;
const OURS = `${BASE}data/`;
const FEED = 'https://aramisjlopez.github.io/gotta-go-nyc/';

/** Look again when the page comes back to the front after this long. */
const STALE = 60 * 60_000;

let latest: PlacesFile | null = null;
let lastLook = 0;
let looking: Promise<PlacesFile | null> | null = null;
let following = false;

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), ...init });
  // Some hosts answer a missing file with the home page and a cheerful 200.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
    throw new Error(`${url}: ${response.status}`);
  }
  return response.json();
}

const newerThan = (a: string, b: string) => Date.parse(a) > Date.parse(b);

/** Keep it for the next visit, under the address the app always asks for. */
async function keep(file: PlacesFile): Promise<void> {
  try {
    const cache = await caches.open(PLACES_CACHE);
    const headers = { 'content-type': 'application/json' };
    await cache.put(new URL(`${OURS}places.json`, location.href).href, new Response(JSON.stringify(file), { headers }));
  } catch {
    // Private windows and full phones say no. The list still works for this visit.
  }
}

async function lookAt(folder: string, than: PlacesFile): Promise<PlacesFile | null> {
  try {
    const version = (await getJson(`${folder}version.json`, { cache: 'no-cache' })) as { generated?: unknown } | null;
    if (typeof version?.generated !== 'string' || !newerThan(version.generated, than.generated)) return null;
    const file = checkPlaces(await getJson(`${folder}places.json`, { cache: 'no-cache' }), than.places.length);
    return file && newerThan(file.generated, than.generated) ? file : null;
  } catch {
    return null;
  }
}

/** Is there a newer list? Our own site first, then the feed. Resolves with `null` when there is not. */
export function refreshPlaces(): Promise<PlacesFile | null> {
  looking ??= (async () => {
    const had = latest;
    if (!had || !navigator.onLine) return null;
    lastLook = Date.now();
    const ours = await lookAt(OURS, had);
    const newest = (await lookAt(FEED, ours ?? had)) ?? ours;
    if (!newest) return null;
    latest = newest;
    await keep(newest);
    return newest;
  })().finally(() => {
    looking = null;
  });
  return looking;
}

/**
 * The list to show right now. Pass `onNewer` to be told when a newer one arrives: soon after the page opens, or when
 * someone comes back to it an hour later. Without it, a newer list is kept for the next visit.
 */
export async function loadPlaces(onNewer?: (file: PlacesFile) => void): Promise<PlacesFile> {
  const url = `${OURS}places.json`;
  let file = checkPlaces(await getJson(url).catch(() => null));
  // The copy on the phone can be damaged. Ask past it once.
  file ??= checkPlaces(await getJson(url, { cache: 'reload' }).catch(() => null));
  file ??= checkPlaces(await getJson(`${FEED}places.json`).catch(() => null));
  if (!file) throw new Error('No list of places: no connection, and nothing kept on this phone');
  latest = file;

  const look = async () => {
    const newer = await refreshPlaces();
    if (newer) onNewer?.(newer);
  };
  void look();
  if (!following) {
    following = true;
    addEventListener('online', look);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLook > STALE) void look();
    });
  }
  return file;
}
