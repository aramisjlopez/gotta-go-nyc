/**
 * The page's side of the offline worker.
 *
 *   import { onUpdate, startOffline } from './sw/client.ts';
 *
 *   startOffline();
 *   onUpdate((apply) => showToast('New version ready', { button: 'Update', onPress: apply }));
 */

type Apply = () => void;
type Listener = (apply: Apply) => void;

const listeners = new Set<Listener>();
let ready: Apply | null = null;
let started = false;

/** Ask for a new version when the page comes back to the front after this long. */
const ASK_AGAIN = 60 * 60_000;
/**
 * After the page has loaded, it still gets the map. Give that a head start before fetching things for later. Not longer:
 * people look, put the phone away and go down the stairs.
 */
const QUIET = 3_000;

/**
 * Called when a new version is on the phone and ready, also when that happened before you asked. `apply()` switches to it:
 * the page reloads. Doing nothing is fine too, the next visit gets it. Returns a function that stops listening.
 */
export function onUpdate(listener: Listener): () => void {
  listeners.add(listener);
  if (ready) listener(ready);
  return () => listeners.delete(listener);
}

function announce(worker: ServiceWorker): void {
  ready = () => worker.postMessage({ type: 'SKIP_WAITING' });
  for (const listener of listeners) listener(ready);
}

/** Keeps the app on the phone. Call it once, after the page is on screen. Does nothing in development. */
export function startOffline(): void {
  if (started) return;
  started = true;

  // A tab left open during a release can ask for a piece of code that no longer exists. A fresh page has the new names.
  addEventListener('vite:preloadError', (event) => {
    if (!navigator.onLine) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem('reloaded') ?? 0) < 60_000) return;
      sessionStorage.setItem('reloaded', String(Date.now()));
    } catch {
      return;
    }
    event.preventDefault();
    location.reload();
  });

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const { serviceWorker } = navigator;

  // The first worker takes over a page that already runs the same version. Later ones bring new code: start again with it.
  let hadWorker = serviceWorker.controller !== null;
  serviceWorker.addEventListener('controllerchange', () => {
    if (hadWorker) location.reload();
    hadWorker = true;
  });

  const register = async () => {
    try {
      const base = import.meta.env.BASE_URL;
      const registration = await serviceWorker.register(`${base}sw.js`, { scope: base });
      if (registration.waiting && serviceWorker.controller) announce(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && serviceWorker.controller) announce(worker);
        });
      });
      // The search, the streets and the map, for the next time without a signal. People who asked their phone to save data
      // keep what they have used and nothing more.
      const { connection } = navigator as { connection?: { saveData?: boolean } };
      if (!connection?.saveData) {
        const { active } = await serviceWorker.ready;
        setTimeout(() => active?.postMessage({ type: 'FILL' }), QUIET);
      }
      let asked = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - asked < ASK_AGAIN) return;
        asked = Date.now();
        registration.update().catch(() => {});
      });
    } catch {
      // No worker, no harm: the page works, it only needs a connection.
    }
  };
  // The person's first bathroom comes before our housekeeping.
  if (document.readyState === 'complete') void register();
  else addEventListener('load', () => void register(), { once: true });
}
