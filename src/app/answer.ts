import { matches } from '../lib/rank.ts';
import type { Filters, LatLon, OpenNow, Place, PlaceKind, Ranked } from '../lib/types.ts';

/** Minutes. Past an hour nobody is walking it, so it is never the answer, only something to know about. */
export const TOO_FAR = 60;

/** Still open when they get there. No published hours means no promise, so those are never the answer. */
export function reachable({ open, walk }: Pick<Ranked, 'open' | 'walk'>, at: Date): boolean {
  if (open.state === 'maybe') return true;
  if (open.state !== 'open' && open.state !== 'closing') return false;
  return open.closesAt === undefined || open.closesAt - at.getTime() > walk.minutes * 60_000;
}

export interface Choice {
  main: Ranked | null;
  next: Ranked | null;
}

/**
 * The place to send someone to, and the one after it. `ranked` is best first. `pinned` keeps the answer still while
 * the person walks: it only changes when it stops being any good.
 */
export function choose(
  ranked: readonly Ranked[],
  at: Date,
  { skipped = [], pinned = null }: { skipped?: readonly string[]; pinned?: string | null } = {},
): Choice {
  const good = ranked.filter(
    (one) => one.walk.minutes < TOO_FAR && reachable(one, at) && !skipped.includes(one.place.id),
  );
  const main = good.find((one) => one.place.id === pinned) ?? good[0] ?? null;
  return { main, next: good.find((one) => one !== main) ?? null };
}

/** When nothing close is open: the place close by that opens first. */
export function opensFirst(ranked: readonly Ranked[], maxMinutes = 45): Ranked | null {
  let best: Ranked | null = null;
  for (const one of ranked) {
    if (!one.open.opensAt || one.walk.minutes > maxMinutes) continue;
    if (!best?.open.opensAt || one.open.opensAt < best.open.opensAt) best = one;
  }
  return best;
}

export const TOGGLES = ['openNow', 'stepFree', 'changing', 'allGender', 'period'] as const;
export type Toggle = (typeof TOGGLES)[number];

/** How many filters narrow the list. `insideFare` widens it, so it doesn't count. */
export function active(filters: Filters): number {
  return TOGGLES.filter((key) => filters[key]).length + (filters.kinds ? 1 : 0);
}

export interface Counts {
  total: number;
  toggles: Record<Toggle, number>;
  kinds: Record<PlaceKind, number>;
  insideFare: number;
}

/** What each switch would leave on the list, given everything else that is on. */
export function countAll(places: readonly Place[], filters: Filters, at: Date): Counts {
  const count = (change: Partial<Filters>) => {
    const with_ = { ...filters, ...change };
    return places.reduce((sum, place) => sum + (matches(place, with_, at) ? 1 : 0), 0);
  };
  const kinds = {} as Counts['kinds'];
  for (const place of places) {
    kinds[place.kind] ??= 0;
    if (matches(place, { ...filters, kinds: null }, at)) kinds[place.kind] += 1;
  }
  return {
    total: count({}),
    toggles: Object.fromEntries(TOGGLES.map((key) => [key, count({ [key]: true })])) as Counts['toggles'],
    kinds,
    insideFare: places.filter((place) => place.access === 'fare' && place.status !== 'gone').length,
  };
}

export interface Relaxed {
  key: Toggle | 'kinds';
  count: number;
}

/** Nothing matched: which one filter to drop, the most useful first. */
export function relax(places: readonly Place[], filters: Filters, at: Date): Relaxed[] {
  const on: Relaxed['key'][] = TOGGLES.filter((key) => filters[key]);
  if (filters.kinds) on.push('kinds');
  return on
    .map((key) => {
      const without = { ...filters, [key]: key === 'kinds' ? null : false };
      return { key, count: places.filter((place) => matches(place, without, at)).length };
    })
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
}

const BOROUGHS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'] as const;

export interface Listed {
  place: Place;
  open: OpenNow;
}

/** "5th Avenue" before "125th Street", the way people count. */
const byName = new Intl.Collator('en-US', { numeric: true });

/** With no location there is no "nearest", so the list reads like a directory: borough, neighborhood, name. */
export function byArea<T extends Listed>(rows: readonly T[]): { borough: Place['borough']; rows: T[] }[] {
  return BOROUGHS.map((borough) => ({
    borough,
    rows: rows
      .filter((row) => row.place.borough === borough)
      .sort((a, b) => byName.compare(a.place.hood, b.place.hood) || byName.compare(a.place.name, b.place.name)),
  })).filter((group) => group.rows.length > 0);
}

/** Straight-line meters. For "did they move?" and "is it the same door?", never shown to anyone. */
export function apart(a: LatLon, b: LatLon): number {
  const y = (b.lat - a.lat) * 111_195;
  const x = (b.lon - a.lon) * 111_195 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(x, y);
}

/** The place closest to a point, open or not. */
export function closest(places: readonly Place[], at: LatLon): { place: Place; meters: number } | null {
  let best: { place: Place; meters: number } | null = null;
  for (const place of places) {
    if (place.status === 'gone') continue;
    const meters = apart(at, place);
    if (!best || meters < best.meters) best = { place, meters };
  }
  return best;
}
