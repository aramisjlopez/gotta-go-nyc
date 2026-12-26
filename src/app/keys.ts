import { back, close, open, overlay, route } from './router.ts';
import { snap, snapTo } from './sheet.ts';
import { findNearest, keysOn, nextNearest, phase, picking } from './store.ts';

const typing = (el: Element | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'));

function move(step: 1 | -1): void {
  const rows = [...document.querySelectorAll<HTMLElement>('.row__link')];
  const here = rows.indexOf(document.activeElement as HTMLElement);
  const next = rows[here < 0 ? 0 : here + step];
  if (next) next.focus();
  else if (here === 0) document.getElementById('answer')?.focus();
}

/** Single letters are only listened to when the person wants them: they can be switched off in the menu. */
export function listenToKeys(): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(document.activeElement))
      return;
    if (event.key === 'Escape') {
      if (picking.value === 'here') picking.value = null;
      else if (overlay.value) close();
      else if (route.value.view !== 'home') back();
      else if (snap.value !== 'peek') snapTo('peek');
      return;
    }
    if (!keysOn.value || overlay.value) return;
    const act: Record<string, () => void> = {
      '/': () => open('search', { step: false }),
      '?': () => open('keys'),
      f: () => void findNearest(),
      n: () => (phase.value === 'answer' || route.value.view === 'place') && nextNearest(),
      d: () => document.getElementById('directions')?.click(),
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
    };
    const run = act[event.key];
    if (!run) return;
    // The map moves with the arrow keys when it has the focus.
    if (event.key.startsWith('Arrow') && document.activeElement?.closest('.map')) return;
    event.preventDefault();
    run();
  };
  addEventListener('keydown', onKey);
  return () => removeEventListener('keydown', onKey);
}
