/**
 * The offline worker. It is why the page opens underground.
 *
 * - **The app itself** (page, code, fonts, geography) is one sealed set, named after its contents. Every page load gets the
 *   page and the code from the same set, so an old page never meets new code. A new set installs quietly next to the old
 *   one and waits until the person says yes, or until every tab is closed.
 * - **The list of places** is kept on its own, because it changes every day and the app does not. `src/lib/data.ts` decides
 *   when it is replaced; this only hands out the copy that is there.
 * - **The map** keeps what was seen before, up to a limit (`tiles.ts`).
 * - **`/near/…`**, the lists by neighborhood, are plain pages without the app. They need a signal; without one, the app is
 *   there instead.
 * - **`/api/`** is never kept. A report is either live or not there. Reports that waited for a signal go out from here on
 *   phones that allow it (`src/lib/outbox.ts`).
 *
 * `scripts/site/worker.ts` builds this file to `/sw.js` and fills in `__APP__`.
 */
import { sendWaiting } from '../lib/outbox.ts';
import { mapFile, TILES_CACHE, trim } from './tiles.ts';

interface AppFiles {
  /** Changes when any file below changes, and never when only the list of places does. */
  version: string;
  /** `/`, or `/gotta-go-nyc/` for a copy that lives in a folder. */
  base: string;
  /** The page that every address in the app starts from. */
  shell: string;
  /** Without these there is no app. The install fails and is tried again later when one is missing. */
  core: string[];
  /** Everything else that should work offline, the most useful first: search, the simple map, the streets, the full map. */
  extra: string[];
  /** Where map tiles, letters and icons come from. */
  mapOrigins: string[];
}

declare const __APP__: AppFiles;

const app = __APP__;
const sw = self as unknown as ServiceWorkerGlobalScope;
const APP_CACHE = `gotta-go-app-${app.version}`;
const PLACES_CACHE = 'gotta-go-places';
const PLACES = `${app.base}data/places.json`;
const files = new Set([...app.core, ...app.extra]);

/** Names in `/assets/` change with their contents. The others keep their name, so ask past any copy in between. */
const current = (file: string) => new Request(file, { cache: file.includes('/assets/') ? 'default' : 'no-cache' });

/** The page and the code have to come from the same build. A deploy can land between two downloads. */
async function sealedShell(): Promise<Response> {
  const response = await fetch(app.shell, { cache: 'reload', redirect: 'follow' });
  if (!response.ok) throw new Error(`${app.shell}: ${response.status}`);
  const html = await response.text();
  for (const [, path] of html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)) {
    if (path && !files.has(path)) throw new Error(`The page wants ${path}, which is from another version`);
  }
  // A redirected response can't answer a page load, so make a clean one.
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/**
 * The page and the list of places: enough to find a bathroom. On a first visit the page has just loaded them, so this
 * takes nothing away from someone with one bar of signal. The rest comes when the page says it is done (`FILL`).
 */
async function install(): Promise<void> {
  const cache = await caches.open(APP_CACHE);
  await Promise.all([sealedShell().then((page) => cache.put(app.shell, page)), cache.addAll(app.core.map(current))]);
  const places = await caches.open(PLACES_CACHE);
  if (!(await places.match(PLACES))) await places.add(PLACES).catch(() => {});
  // A new version replaces one that has everything. It is not ready before it has everything too.
  if (sw.registration.active && !(await fill())) throw new Error('No signal. The old version stays for now');
}

/** One file at a time, in order, behind anything the page asks for. `false` when the signal went away. */
async function fillAll(): Promise<boolean> {
  const cache = await caches.open(APP_CACHE);
  for (const file of app.extra) {
    if (await cache.match(file)) continue;
    const response = await fetch(current(file), { priority: 'low' } as RequestInit).catch(() => null);
    if (!response) return false;
    // A full phone keeps what fits.
    if (response.ok) await cache.put(file, response).catch(() => {});
  }
  return true;
}

let filling: Promise<boolean> | null = null;
function fill(): Promise<boolean> {
  filling ??= fillAll().finally(() => {
    filling = null;
  });
  return filling;
}

async function activate(): Promise<void> {
  for (const name of await caches.keys()) {
    if (name.startsWith('gotta-go-app-') && name !== APP_CACHE) await caches.delete(name);
  }
  await sw.clients.claim();
  await trim(await caches.open(TILES_CACHE));
}

async function fromApp(request: Request, path: string): Promise<Response> {
  const cache = await caches.open(APP_CACHE);
  const kept = await cache.match(path);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok && files.has(path)) await cache.put(path, response.clone()).catch(() => {});
  return response;
}

async function page(request: Request, path: string): Promise<Response> {
  const shell = async () => (await caches.open(APP_CACHE)).match(app.shell);
  if (path.startsWith(`${app.base}near/`)) {
    return fetch(request).catch(async (error: unknown) => {
      const kept = await shell();
      if (kept) return kept;
      throw error;
    });
  }
  return (await shell()) ?? fetch(request);
}

async function places(request: Request): Promise<Response> {
  const cache = await caches.open(PLACES_CACHE);
  // `no-cache` and `reload` mean "I have a copy, is there a better one?"
  if (request.cache === 'default') {
    const kept = await cache.match(PLACES);
    if (kept) return kept;
    const response = await fetch(request);
    if (response.ok) await cache.put(PLACES, response.clone()).catch(() => {});
    return response;
  }
  return fetch(request);
}

let stored = 0;

sw.addEventListener('install', (event) => event.waitUntil(install()));
sw.addEventListener('activate', (event) => event.waitUntil(activate()));

/** Not in the type library yet, and not on iPhones. There, the page sends what is waiting the next time it opens. */
type SyncEvent = ExtendableEvent & { tag: string };
sw.addEventListener('sync' as 'activate', (event) => {
  if ((event as SyncEvent).tag !== 'outbox') return;
  event.waitUntil(
    sendWaiting(app.base).then((left) => {
      // Failing is how we ask to be woken again.
      if (left) throw new Error(`${left} still waiting`);
    }),
  );
});

sw.addEventListener('message', (event) => {
  const type = (event.data as { type?: string } | null)?.type;
  if (type === 'SKIP_WAITING') void sw.skipWaiting();
  if (type === 'FILL') event.waitUntil(fill());
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (app.mapOrigins.includes(url.origin)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(TILES_CACHE);
        const later = (work: Promise<unknown>) => {
          stored += 1;
          event.waitUntil(stored % 40 === 0 ? work.then(() => trim(cache)) : work);
        };
        return mapFile({ request, cache, fetch: (r) => fetch(r), later, now: Date.now() });
      })(),
    );
    return;
  }

  if (url.origin !== sw.location.origin || !url.pathname.startsWith(app.base)) return;
  const path = url.pathname;
  if (path.startsWith(`${app.base}api/`)) return;
  if (request.mode === 'navigate') {
    // An address with a file ending is a file: /data/places.json, /robots.txt. Everything else is the app.
    if (!/\.[a-z0-9]+$/i.test(path)) event.respondWith(page(request, path));
    return;
  }
  if (path === PLACES) event.respondWith(places(request));
  else if (files.has(path)) event.respondWith(fromApp(request, path));
});
