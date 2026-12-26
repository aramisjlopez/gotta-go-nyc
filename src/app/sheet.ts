import { computed, signal } from '@preact/signals';
import { calm } from '../ui/arrow.tsx';
import type { Spot } from './router.ts';
import { mapOn } from './store.ts';

/**
 * The sheet that holds the answer on phones.
 *
 * It is one ordinary scrolling box laid over the map, with an empty stretch at the top that lets touches through.
 * Scrolling the box is what raises the sheet, and going on scrolling moves the list inside it, so there is only ever
 * one scroll and nothing to fight over. The browser does the following, the flinging and the stopping (CSS scroll
 * snapping); this file only says where the stops are.
 */
export type Snap = 'peek' | 'half' | 'full';

/** Panel beside the map. The same line is in `layout.css`. */
export const WIDE = '(min-width: 52rem), (min-width: 36rem) and (max-height: 30rem)';

const wideQuery = typeof matchMedia === 'undefined' ? null : matchMedia(WIDE);
export const wide = signal(wideQuery?.matches ?? false);
wideQuery?.addEventListener('change', () => {
  wide.value = wideQuery.matches;
});

/** `sheet`: over the map. `panel`: beside it. `page`: no map, so an ordinary page. */
export const layout = computed(() => (wide.value ? 'panel' : mapOn.value ? 'sheet' : 'page'));

export const snap = signal<Snap>('peek');
/** How much of the map the resting sheet hides, in pixels from the bottom. */
export const covered = signal(0);

let stage: HTMLElement | null = null;
let sheet: HTMLElement | null = null;
let peek = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;

/** Smaller steps than this feel like a slip, not a stop. */
const STEP = 72;

function stops(): Record<Snap, number> {
  const height = stage?.clientHeight ?? 0;
  const full = Math.max(0, height - peek);
  const half = [0.6, 0.8].map((part) => Math.round(height * part) - peek).find((top) => top >= STEP) ?? full;
  return { peek: 0, half: Math.min(half, full), full };
}

function describeStops(): void {
  const { half } = stops();
  stage?.style.setProperty('--peek', `${peek}px`);
  stage?.style.setProperty('--half', `${half}px`);
}

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Slide from where the sheet was to where it now is. */
function glide(before: number): void {
  if (!sheet || !stage || calm()) return;
  const ceiling = stage.getBoundingClientRect().top;
  const now = Math.max(ceiling, sheet.getBoundingClientRect().top);
  const from = Math.max(ceiling, before) - now;
  if (Math.abs(from) < 2) return;
  sheet.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: 320, easing: EASE });
}

function settled(): void {
  if (!stage || layout.peek() !== 'sheet') return;
  const top = stage.scrollTop;
  const at = stops();
  const near = (['peek', 'half', 'full'] as const).reduce((a, b) =>
    Math.abs(at[b] - top) < Math.abs(at[a] - top) ? b : a,
  );
  snap.value = top >= at.full - 4 ? 'full' : near;
  covered.value = peek + Math.min(top, at.half);
}

function onScroll(): void {
  if (!stage) return;
  const { full } = stops();
  document.documentElement.toggleAttribute('data-full', layout.peek() === 'sheet' && stage.scrollTop > full - 2);
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settled, 120);
}

/** The top part changed size: keep the sheet at the same stop, and slide there instead of jumping. */
export function measure(height: number): void {
  if (!stage || !sheet || height === peek) return;
  const before = sheet.getBoundingClientRect().top;
  const first = peek === 0;
  peek = height;
  describeStops();
  if (layout.peek() !== 'sheet') return;
  if (snap.peek() !== 'peek') {
    const at = stops();
    // Deep in the list, leave the reading position alone.
    if (stage.scrollTop <= at.full + 1) stage.scrollTop = at[snap.peek()];
  }
  if (!first) glide(before);
  settled();
}

/** Go to a stop because someone asked. */
export function snapTo(to: Snap): void {
  if (!stage) return;
  const behavior = calm() ? 'auto' : 'smooth';
  if (layout.peek() === 'sheet') stage.scrollTo({ top: stops()[to], behavior });
  else if (to !== 'peek') document.getElementById('list')?.scrollIntoView({ block: 'start', behavior });
  else stage.scrollTo({ top: 0, behavior });
}

/** What the handle does, for anyone who taps or uses keys instead of dragging. */
export function step(): void {
  const { half, full } = stops();
  snapTo(snap.peek() === 'peek' && half < full ? 'half' : snap.peek() === 'full' ? 'peek' : 'full');
}

/** A new screen is in the sheet: put it at its stop, or exactly where it was left. */
export function settleAt(spot: Spot | null, fallback: Snap): void {
  if (!stage || !sheet) return;
  const before = sheet.getBoundingClientRect().top;
  if (layout.peek() === 'sheet') {
    const to = (spot?.snap as Snap | undefined) ?? fallback;
    stage.scrollTop = to === 'full' && spot?.top !== undefined ? spot.top : stops()[to];
    snap.value = to;
    glide(before);
  } else {
    stage.scrollTop = spot?.top ?? 0;
  }
  onScroll();
  settled();
}

export function whereIsIt(): Spot {
  return { snap: snap.peek(), top: stage?.scrollTop ?? 0 };
}

/** Focus can land below the fold. Raise the sheet all the way rather than let a stop hide it again. */
function onFocus(event: FocusEvent): void {
  const el = event.target as HTMLElement;
  if (!stage || layout.peek() !== 'sheet' || snap.peek() === 'full') return;
  if (el.closest('.peek') || !el.matches(':focus-visible')) return;
  requestAnimationFrame(() => {
    if (!stage) return;
    stage.scrollTop = Math.max(stops().full, stage.scrollTop);
    el.scrollIntoView({ block: 'nearest' });
  });
}

export function attach(stageElement: HTMLElement, sheetElement: HTMLElement): () => void {
  stage = stageElement;
  sheet = sheetElement;
  const resized = new ResizeObserver(() => {
    describeStops();
    if (layout.peek() === 'sheet' && stage && stage.scrollTop < stops().full) stage.scrollTop = stops()[snap.peek()];
    settled();
  });
  resized.observe(stage);
  stage.addEventListener('scroll', onScroll, { passive: true });
  stage.addEventListener('focusin', onFocus);
  return () => {
    resized.disconnect();
    stage?.removeEventListener('scroll', onScroll);
    stage?.removeEventListener('focusin', onFocus);
    stage = null;
    sheet = null;
  };
}
