/**
 * Reports and suggestions on their way out.
 *
 * Locked doors are often underground, where there is no signal. What can't be sent waits here and goes out as soon as there
 * is one: from the page, or on phones that allow it from the offline worker after the page is closed.
 *
 * It lives in the Cache storage because that is the one simple place that both the page and the worker can reach.
 */

export interface Letter {
  path: 'reports' | 'suggestions';
  body: Record<string, unknown>;
  /** When it was written, in milliseconds. */
  at: number;
}

/**
 * - `sent`: it arrived.
 * - `wait`: no signal, or the server is busy. Worth trying again.
 * - `refused`: the server read it and said no. Trying again won't help.
 * - `missing`: this copy of the site has no server.
 */
export type Sent = 'sent' | 'wait' | 'refused' | 'missing';

const CACHE = 'gotta-go-outbox';
const BOX = 'https://gottagonyc.pages.dev/outbox';
const MOST = 20;

const MINUTE = 60_000;
/** A closed door from last night says nothing about today. A new place is still new next month. */
const LASTS: Record<Letter['path'], number> = { reports: 12 * 60 * MINUTE, suggestions: 30 * 24 * 60 * MINUTE };

/** Private windows may not keep anything. Then it lasts as long as the page does. */
let inMemory: Letter[] = [];

export async function readBox(now = Date.now()): Promise<Letter[]> {
  let letters = inMemory;
  try {
    const kept = await (await caches.open(CACHE)).match(BOX);
    if (kept) letters = (await kept.json()) as Letter[];
  } catch {
    // Use the ones in memory.
  }
  return letters.filter(({ path, at }) => now - at < (LASTS[path] ?? 0));
}

async function writeBox(letters: Letter[]): Promise<void> {
  inMemory = letters.slice(-MOST);
  try {
    const cache = await caches.open(CACHE);
    if (inMemory.length) await cache.put(BOX, Response.json(inMemory));
    else await cache.delete(BOX);
  } catch {
    // Same.
  }
}

/** One at a time, in the page and in the worker together. */
async function alone<T>(work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? ((await locks.request('gotta-go-outbox', work)) as T) : work();
}

export async function post({ path, body, at }: Letter, base: string, now = Date.now()): Promise<Sent> {
  const ago = Math.round((now - at) / MINUTE);
  let response: Response;
  try {
    response = await fetch(`${base}api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(path === 'reports' && ago > 0 ? { ...body, ago } : body),
      signal: AbortSignal.timeout(10_000),
      keepalive: true,
    });
  } catch {
    return 'wait';
  }
  const ours = response.headers.get('content-type')?.includes('json') ?? false;
  if (response.ok) return ours ? 'sent' : 'missing';
  if (response.status === 501) return 'missing';
  // "Too many at once" and "resting" pass. So does the error page the host shows when its daily limit is used up.
  if (response.status >= 500 || response.headers.has('retry-after')) return 'wait';
  if (response.status === 429) return ours ? 'refused' : 'wait';
  return ours ? 'refused' : 'missing';
}

/** Puts it in the box, to be sent later. */
export function keepLetter(letter: Letter): Promise<void> {
  return alone(async () => writeBox([...(await readBox()), letter]));
}

/** Sends what is waiting. Stops at the first one that has to wait longer. Returns how many are left. */
export function sendWaiting(base: string): Promise<number> {
  return alone(async () => {
    const letters = await readBox();
    while (letters.length) {
      if ((await post(letters[0] as Letter, base)) === 'wait') break;
      letters.shift();
    }
    await writeBox(letters);
    return letters.length;
  });
}
