import { updateReady } from './store.ts';

/**
 * Says so when a newer version of the app has been downloaded and is waiting. Pressing "Reload" tells the waiting
 * service worker to take over, then loads the page again. Whatever registers the worker is not this file's business.
 */
export function watchForUpdate(): void {
  const workers = navigator.serviceWorker;
  if (!workers) return;

  const offer = (waiting: ServiceWorker) => {
    updateReady.value = () => {
      workers.addEventListener('controllerchange', () => location.reload(), { once: true });
      waiting.postMessage({ type: 'SKIP_WAITING' });
    };
  };

  void workers.ready.then((registration) => {
    // Only an update when something is already running: the very first install is not news.
    if (registration.waiting && workers.controller) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const next = registration.installing;
      next?.addEventListener('statechange', () => {
        if (next.state === 'installed' && workers.controller) offer(next);
      });
    });
  });
}
