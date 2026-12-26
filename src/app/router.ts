import { batch, signal } from '@preact/signals';
import type { LatLon } from '../lib/types.ts';
import type { MapMode } from '../map/index.ts';

export type View = 'home' | 'place' | 'add' | 'about';

/** Things that open over a screen. They have no address of their own, but Back closes them. */
export type Overlay = 'search' | 'filters' | 'menu' | 'keys' | 'point';

export interface Route {
  view: View;
  /** The place, when `view` is `place`. */
  id: string | null;
  /** `?at=lat,lon`: look around this point instead of asking the phone. */
  at: LatLon | null;
  /** `?now`: go straight to the answer. */
  now: boolean;
  /** `?map=off|lite|flat|3d`. `null` when the address doesn't say. */
  map: Exclude<MapMode, 'auto'> | null;
}

/** Where a screen was when it was left, so Back can put it there again. */
export interface Spot {
  snap?: string;
  top?: number;
  /** Id of the element that had the focus. */
  focus?: string;
}

interface Entry {
  /** How many screens of ours are behind this one. */
  depth: number;
  overlay: Overlay | null;
  spot: Spot | null;
}

const HOME: Route = { view: 'home', id: null, at: null, now: false, map: null };
const MAP_MODES = ['off', 'lite', 'flat', '3d'] as const;

const base = import.meta.env.BASE_URL.replace(/\/$/, '');

function readPoint(text: string | null): LatLon | null {
  const match = text?.match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function parse(url: URL): Route {
  const path = (url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname).replace(/\/+$/, '');
  const map = MAP_MODES.find((mode) => mode === url.searchParams.get('map')) ?? null;
  const shared = { at: readPoint(url.searchParams.get('at')), now: url.searchParams.has('now'), map };
  const place = path.match(/^\/place\/([^/]+)$/);
  if (place?.[1]) return { ...HOME, ...shared, view: 'place', id: safeDecode(place[1]) };
  if (path === '/add' || path === '/about') return { ...HOME, ...shared, view: path.slice(1) as View };
  return { ...HOME, ...shared };
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function format(route: Route): string {
  const path =
    route.view === 'place' && route.id
      ? `/place/${encodeURIComponent(route.id)}/`
      : route.view === 'add' || route.view === 'about'
        ? `/${route.view}/`
        : '/';
  const query = [
    route.at && `at=${route.at.lat.toFixed(5)},${route.at.lon.toFixed(5)}`,
    route.now && 'now',
    route.map && `map=${route.map}`,
  ].filter(Boolean);
  return base + path + (query.length ? `?${query.join('&')}` : '');
}

const inBrowser = typeof location !== 'undefined' && typeof history !== 'undefined';

export const route = signal<Route>(inBrowser ? parse(new URL(location.href)) : HOME);
export const overlay = signal<Overlay | null>(null);
/** Set by Back and Forward: the screen that comes back puts itself here, then clears it. */
export const restored = signal<Spot | null>(null);

/** Each screen says where it stands just before it is left. */
let describe: () => Spot = () => ({});
export function describeWith(fn: () => Spot): void {
  describe = fn;
}

function entry(): Entry {
  const state = (inBrowser ? history.state : null) as Partial<Entry> | null;
  return { depth: state?.depth ?? 0, overlay: state?.overlay ?? null, spot: state?.spot ?? null };
}

function remember(): void {
  history.replaceState({ ...entry(), spot: describe() } satisfies Entry, '');
}

/** The address for a link, keeping the parts of this one that should travel with it. */
export function link(to: Partial<Route>): string {
  const { at, map } = route.value;
  return format({ ...HOME, at, map, ...to });
}

export function go(to: Partial<Route>, { replace = false } = {}): void {
  const { at, map } = route.value;
  const next: Route = { ...HOME, at, map, ...to };
  const here = entry();
  // An open overlay is a step of its own. Going somewhere from it takes its place, so Back doesn't reopen it.
  const swap = replace || here.overlay !== null;
  if (!swap) remember();
  const state: Entry = { depth: swap ? here.depth : here.depth + 1, overlay: null, spot: null };
  history[swap ? 'replaceState' : 'pushState'](state, '', format(next));
  batch(() => {
    overlay.value = null;
    restored.value = null;
    route.value = next;
  });
}

/** `step: false` leaves the history alone, for things a click elsewhere should close without going "back". */
export function open(name: Overlay, { step = true } = {}): void {
  if (overlay.value === name) return;
  if (!step) {
    overlay.value = name;
    return;
  }
  const here = entry();
  const swap = here.overlay !== null;
  if (!swap) remember();
  history[swap ? 'replaceState' : 'pushState'](
    { depth: swap ? here.depth : here.depth + 1, overlay: name, spot: null } satisfies Entry,
    '',
  );
  overlay.value = name;
}

export function close(): void {
  if (!overlay.value) return;
  if (entry().overlay && entry().depth > 0) history.back();
  else overlay.value = null;
}

/** Back one screen, or to the start when this is the first screen of the visit. */
export function back(): void {
  if (entry().depth > 0) history.back();
  else go({ view: 'home', id: null }, { replace: true });
}

/** Follow the browser's own Back and Forward. */
export function listen(): () => void {
  const onPop = () => {
    const now = entry();
    batch(() => {
      const next = parse(new URL(location.href));
      if (format(next) !== format(route.value)) {
        restored.value = now.spot ?? {};
        route.value = next;
      }
      overlay.value = now.overlay;
    });
  };
  // A reload keeps the browser's state, but nothing is open yet.
  if (entry().overlay) history.replaceState({ ...entry(), overlay: null } satisfies Entry, '');
  addEventListener('popstate', onPop);
  return () => removeEventListener('popstate', onPop);
}
