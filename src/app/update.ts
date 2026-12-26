import { onUpdate, startOffline } from '../sw/client.ts';
import { updateReady } from './store.ts';

/**
 * Keeps the app on the phone, and says so when a newer version is waiting. Pressing "Reload" switches to it, and the page
 * loads again by itself.
 */
export function watchForUpdate(): void {
  onUpdate((apply) => {
    updateReady.value = apply;
  });
  startOffline();
}
