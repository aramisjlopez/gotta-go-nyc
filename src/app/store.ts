import { batch, computed, effect, signal } from '@preact/signals';
import { loadPlaces } from '../lib/data.ts';
import { type Fix, type LocateProblem, locate, watch } from '../lib/device.ts';
import { openNow } from '../lib/hours.ts';
import { loadStreets, matches, rank, walkBetween } from '../lib/rank.ts';
import { loadReports, sendReport } from '../lib/reports.ts';
import {
  type Filters,
  type LatLon,
  NO_FILTERS,
  type OpenNow,
  type Place,
  type PlacesFile,
  type Ranked,
  type ReportKind,
  type ReportSummary,
  type SearchHit,
} from '../lib/types.ts';
import type { MapMode, MapStatus } from '../map/index.ts';
import { active, apart, byArea, choose, type Listed, opensFirst, reachable } from './answer.ts';
import { go, route } from './router.ts';
import { read, write } from './storage.ts';

/**
 * Everything the screens show, in one place. Signals hold what is known, `computed` works out the rest, and the
 * functions below are the only things that change it.
 */

// ---------------------------------------------------------------- the list

export const file = signal<PlacesFile | null>(null);
export const fileFailed = signal(false);
export const reports = signal<Record<string, ReportSummary>>({});

/** Moves once a minute. Everything about opening hours hangs on it. */
export const clock = signal(new Date());

const places = computed(() => file.value?.places ?? []);
const byId = computed(() => new Map(places.value.map((place) => [place.id, place])));

export function placeOf(id: string | null): Place | null {
  return (id && byId.value.get(id)) || null;
}

/** Open or not, for every place, worked out once a minute. */
const opening = computed(() => new Map(places.value.map((place) => [place.id, openNow(place, clock.value)])));

export function openOf(place: Place): OpenNow {
  return opening.value.get(place.id) ?? openNow(place, clock.value);
}

export const openCount = computed(() => {
  let open = 0;
  for (const place of places.value) {
    const { state } = openOf(place);
    if (place.access !== 'fare' && (state === 'open' || state === 'closing')) open += 1;
  }
  return open;
});

/** It may hand over a newer list later, when there is a connection again. */
const fetchList: (onNewer?: (newer: PlacesFile) => void) => Promise<PlacesFile> = loadPlaces;

export async function loadList(): Promise<void> {
  fileFailed.value = false;
  try {
    file.value = await fetchList((newer) => {
      file.value = newer;
    });
  } catch {
    fileFailed.value = true;
  }
}

/**
 * The city's streets, for real walking distances. Without them a walk is a guess that can't see rivers, so the first
 * answer waits for them, but never for long.
 */
const streets = signal<'waiting' | 'here' | 'without'>('waiting');
const PATIENCE = 1500;

function getStreets(): void {
  const goWithout = () => {
    if (streets.peek() === 'waiting') streets.value = 'without';
  };
  setTimeout(goWithout, PATIENCE);
  loadStreets().then(
    () =>
      batch(() => {
        streets.value = 'here';
        // The distances just got better, so the answer may too, unless they are already on their way to it.
        if (!skipped.peek().length && !visit.peek()) pinned.value = null;
      }),
    goWithout,
  );
}

async function refreshReports(): Promise<void> {
  try {
    reports.value = await loadReports();
  } catch {
    // Without them the page is only a little less informed.
  }
}

// ---------------------------------------------------------------- filters

export const filters = signal<Filters>(clean(read<Partial<Filters>>('filters', {})));

function clean(saved: Partial<Filters>): Filters {
  const kinds = Array.isArray(saved.kinds) && saved.kinds.length > 0 ? saved.kinds : null;
  return {
    openNow: saved.openNow === true,
    stepFree: saved.stepFree === true,
    changing: saved.changing === true,
    allGender: saved.allGender === true,
    period: saved.period === true,
    kinds,
    insideFare: saved.insideFare === true,
  };
}

export function setFilters(change: Partial<Filters>): void {
  batch(() => {
    filters.value = clean({ ...filters.value, ...change });
    startOver();
  });
  write('filters', active(filters.value) || filters.value.insideFare ? filters.value : null);
}

export function clearFilters(): void {
  setFilters(NO_FILTERS);
}

// ---------------------------------------------------------------- where they are

export interface Origin extends LatLon {
  /** How we know: the phone, a search, a tap on the map, or the address of the page. */
  from: 'phone' | 'search' | 'pin' | 'link';
  /** What a search called it. */
  label?: string;
  accuracy?: number;
}

export const origin = signal<Origin | null>(null);
/** The phone's newest reading, untouched. `origin` follows it in steps big enough to matter. */
export const fix = signal<Fix | null>(null);
export const locating = signal<'idle' | 'busy' | LocateProblem>('idle');
/** Waiting for a tap on the map: "I am here", or "the door is here". */
export const picking = signal<'here' | 'pin' | null>(null);

let stopWatching: (() => void) | null = null;
let firstFix = 0;

function takeFix(next: Fix): void {
  const now = Date.now();
  if (!firstFix) firstFix = now;
  const was = origin.peek();
  const moved = was?.from === 'phone' ? apart(was, next) : Number.POSITIVE_INFINITY;
  const sharper = was?.accuracy !== undefined && next.accuracy < was.accuracy * 0.6;
  batch(() => {
    fix.value = next;
    if (moved > 12 || sharper) {
      origin.value = { lat: next.lat, lon: next.lon, accuracy: next.accuracy, from: 'phone' };
    }
    locating.value = 'idle';
  });
  // The first reading is rough. Once it settles, the answer stops moving under their thumb.
  if (next.accuracy <= 65 || now - firstFix > 6000) settle();
}

function settle(): void {
  const { main } = choice.peek();
  const best = ranked.peek().length ? choose(ranked.peek(), clock.peek(), { skipped: skipped.peek() }).main : null;
  if (!main || !best) return;
  const passedIt = main !== best && main.walk.minutes >= best.walk.minutes + 4;
  pinned.value = passedIt ? best.place.id : main.place.id;
}

function follow(): void {
  stopWatching?.();
  stopWatching = watch(takeFix);
}

function unfollow(): void {
  stopWatching?.();
  stopWatching = null;
}

/** The yellow button. */
export async function findNearest(): Promise<void> {
  if (locating.value === 'busy') return;
  batch(() => {
    locating.value = 'busy';
    picking.value = null;
    startOver();
    if (origin.value && origin.value.from !== 'phone') origin.value = null;
  });
  firstFix = 0;
  try {
    takeFix(await locate());
    follow();
  } catch (problem) {
    const known: LocateProblem[] = ['denied', 'unavailable', 'timeout', 'outside'];
    batch(() => {
      locating.value = known.includes(problem as LocateProblem) ? (problem as LocateProblem) : 'unavailable';
      if (origin.value?.from === 'phone') origin.value = null;
    });
  }
}

/** Look around a point they chose instead of the phone's. */
export function lookFrom(at: Origin): void {
  unfollow();
  batch(() => {
    origin.value = at;
    fix.value = null;
    locating.value = 'idle';
    picking.value = null;
    startOver();
  });
}

export function forgetOrigin(): void {
  unfollow();
  batch(() => {
    origin.value = null;
    fix.value = null;
    locating.value = 'idle';
    startOver();
  });
}

// ---------------------------------------------------------------- the answer

/** Places they passed on with "Next nearest", oldest first. */
export const skipped = signal<readonly string[]>([]);
/** The answer they were given. It stays while they walk to it. */
const pinned = signal<string | null>(null);

function startOver(): void {
  skipped.value = [];
  pinned.value = null;
  visit.value = null;
}

/** Whether the list can be sorted by distance yet. */
export const sorted = computed(() => origin.value !== null && streets.value !== 'waiting');

export const ranked = computed<Ranked[]>(() =>
  origin.value && sorted.value && streets.value ? rank(places.value, origin.value, filters.value, clock.value) : [],
);

export const choice = computed(() =>
  choose(ranked.value, clock.value, { skipped: skipped.value, pinned: pinned.value }),
);

/** Two ways out when nothing close is open: wait for this one, or take a train to that one. */
export const firstToOpen = computed(() => (choice.value.main ? null : opensFirst(ranked.value)));
export const openFar = computed(() =>
  choice.value.main ? null : (ranked.value.find((one) => reachable(one, clock.value)) ?? null),
);

export type Phase = 'idle' | 'picking' | 'locating' | 'problem' | 'answer' | 'none' | 'empty' | 'failed';

/** Which face the sign shows. */
export const phase = computed<Phase>(() => {
  if (picking.value === 'here') return 'picking';
  if (locating.value === 'busy' && !origin.value) return 'locating';
  if (locating.value !== 'busy' && locating.value !== 'idle') return 'problem';
  if (!origin.value) return 'idle';
  if (!file.value && fileFailed.value) return 'failed';
  if (!file.value || !sorted.value) return 'locating';
  if (choice.value.main) return 'answer';
  return ranked.value.length ? 'none' : 'empty';
});

/** One place, with its opening and, when we know where they are, the walk. */
export function lookAt(place: Place): Listed & { walk?: Ranked['walk'] } {
  const here = sorted.value && streets.value ? origin.value : null;
  return { place, open: openOf(place), ...(here && { walk: walkBetween(here, place) }) };
}

/** What comes after the one on screen, whether that is the answer or a place they opened. */
export const following = computed<Ranked | null>(() => {
  const id = route.value.view === 'place' ? route.value.id : null;
  if (!id || id === choice.value.main?.place.id) return choice.value.next;
  const good = ranked.value.findIndex((one) => one.place.id === id);
  const later = choose(ranked.value.slice(good + 1), clock.value, { skipped: [...skipped.value, id] });
  return good < 0 ? choice.value.main : (later.main ?? null);
});

export function nextNearest(): void {
  const next = following.value;
  const id = route.value.view === 'place' ? route.value.id : (choice.value.main?.place.id ?? null);
  if (!next || !id) return;
  batch(() => {
    if (!skipped.value.includes(id)) skipped.value = [...skipped.value, id];
    pinned.value = next.place.id;
    visit.value = null;
    if (route.value.view === 'place') go({ view: 'place', id: next.place.id }, { replace: true });
  });
}

export function previous(): void {
  const last = skipped.value.at(-1);
  if (!last) return;
  batch(() => {
    skipped.value = skipped.value.slice(0, -1);
    pinned.value = last;
  });
}

export interface Group {
  borough: Place['borough'] | null;
  rows: (Listed & { walk?: Ranked['walk'] })[];
}

/** The list under the sign: nearest first, or by borough when there is no "near" yet. */
export const groups = computed<Group[]>(() => {
  if (sorted.value) {
    const main = choice.value.main?.place.id;
    const rows = ranked.value.filter((one) => one.place.id !== main);
    return rows.length ? [{ borough: null, rows }] : [];
  }
  const now = clock.value;
  const rows = places.value
    .filter((place) => matches(place, filters.value, now))
    .map((place) => ({ place, open: openOf(place) }));
  return byArea(rows);
});

export const total = computed(() =>
  sorted.value ? ranked.value.length : groups.value.reduce((sum, group) => sum + group.rows.length, 0),
);

export function chooseHit(hit: SearchHit): void {
  if (hit.type === 'place') {
    go({ view: 'place', id: hit.id });
    return;
  }
  lookFrom({ lat: hit.lat, lon: hit.lon, from: 'search', label: hit.label });
  go({ view: 'home', id: null, at: null });
}

// ---------------------------------------------------------------- after they walked there

/** Set by "Directions". When they come back to the page we ask how it went. */
const visit = signal<{ id: string; since: number; back: boolean } | null>(null);

const LONG_ENOUGH = 90_000;

export const askAbout = computed(() => {
  const now = visit.value;
  return now?.back ? now.id : null;
});

export function leaveFor(id: string): void {
  visit.value = { id, since: Date.now(), back: false };
}

function cameBack(): void {
  const now = visit.peek();
  if (now && !now.back && Date.now() - now.since > LONG_ENOUGH) visit.value = { ...now, back: true };
}

export function answerVisit(gotIn: boolean): void {
  const now = visit.value;
  if (!now) return;
  visit.value = null;
  void report(now.id, gotIn ? 'open' : 'closed');
  if (!gotIn) nextNearest();
}

// ---------------------------------------------------------------- reports

export type ReportResult = 'sending' | 'sent' | 'queued' | 'failed';

/** What this phone reported in the last day, so the button stays pressed. */
export const mine = signal<Record<string, { kind: ReportKind; at: number; result: ReportResult }>>(recent());

function recent() {
  const saved = read<Record<string, { kind: ReportKind; at: number; result: ReportResult }>>('reported', {});
  return Object.fromEntries(Object.entries(saved).filter(([, one]) => Date.now() - one.at < 86_400_000));
}

export async function report(id: string, kind: ReportKind): Promise<void> {
  if (mine.value[id]?.result === 'sending') return;
  const at = Date.now();
  mine.value = { ...mine.value, [id]: { kind, at, result: 'sending' } };
  const result = await sendReport(id, kind).catch(() => 'failed' as const);
  batch(() => {
    mine.value = { ...mine.value, [id]: { kind, at, result } };
    if (result === 'failed') return;
    const so = reports.value[id] ?? { open: 0, closed: 0, dirty: 0, wrong: 0, last: '' };
    reports.value = { ...reports.value, [id]: { ...so, [kind]: so[kind] + 1, last: new Date(at).toISOString() } };
  });
  write('reported', Object.fromEntries(Object.entries(mine.value).filter(([, one]) => one.result !== 'failed')));
}

/** The one report worth interrupting for: more people found it shut, dirty or wrong than found it open. */
export function warning(id: string): { kind: ReportKind; count: number; last: string } | null {
  const so = reports.value[id];
  if (!so) return null;
  if (so.closed > 0 && so.closed >= so.open) return { kind: 'closed', count: so.closed, last: so.last };
  if (so.wrong > 1 && so.wrong > so.open) return { kind: 'wrong', count: so.wrong, last: so.last };
  if (so.dirty > 1 && so.dirty > so.open) return { kind: 'dirty', count: so.dirty, last: so.last };
  return null;
}

// ---------------------------------------------------------------- the page itself

export const online = signal(true);
export const updateReady = signal<(() => void) | null>(null);
export const mapStatus = signal<MapStatus>('loading');
/** Which way is up on the map, so the arrow on the sign agrees with it. */
export const mapBearing = signal(0);

export type Theme = 'auto' | 'light' | 'dark';
export const theme = signal<Theme>('auto');
const darkOutside = signal(false);
export const dark = computed(() => theme.value === 'dark' || (theme.value === 'auto' && darkOutside.value));

export function setTheme(next: Theme): void {
  theme.value = next;
  try {
    // Written plainly: the first script on the page reads it before anything is drawn.
    if (next === 'auto') localStorage.removeItem('theme');
    else localStorage.setItem('theme', next);
  } catch {
    // It lasts for this visit.
  }
}

const savedMap = signal<MapMode>(read<MapMode>('map', 'auto'));
export const mapMode = computed<MapMode>(() => route.value.map ?? savedMap.value);
/** Whether there is a map behind the page at all. Everything works when there isn't. */
export const mapOn = computed(() => mapMode.value !== 'off' && mapStatus.value !== 'failed');

export function setMapMode(next: MapMode): void {
  savedMap.value = next;
  write('map', next === 'auto' ? null : next);
  if (route.value.map) go({ ...route.value, map: null }, { replace: true });
}

export const keysOn = signal(read('keys', true));
export function setKeys(on: boolean): void {
  keysOn.value = on;
  write('keys', on ? null : false);
}

/** A line at the bottom of the screen that leaves by itself. */
export const toast = signal<string | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string): void {
  toast.value = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = null;
  }, 5000);
}

/** Days since the list was built. Past two weeks the page says so. */
export const staleSince = computed(() => {
  const built = file.value?.generated;
  if (!built) return null;
  return clock.value.getTime() - new Date(built).getTime() > 14 * 86_400_000 ? built : null;
});

async function alreadyAllowed(): Promise<boolean> {
  try {
    const permission = await navigator.permissions.query({ name: 'geolocation' });
    // They went to the settings and said yes: carry on without another tap.
    permission.addEventListener('change', () => {
      if (permission.state === 'granted' && locating.peek() === 'denied') void findNearest();
    });
    return permission.state === 'granted';
  } catch {
    return false;
  }
}

/** Runs once, in the browser. */
export function start(): void {
  const { at, now, view } = route.peek();

  const tick = () => {
    clock.value = new Date();
    setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
  };
  setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);

  online.value = navigator.onLine;
  addEventListener('online', () => {
    online.value = true;
    if (fileFailed.peek()) void loadList();
    if (streets.peek() === 'without') getStreets();
  });
  addEventListener('offline', () => {
    online.value = false;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      unfollow();
      return;
    }
    clock.value = new Date();
    if (origin.peek()?.from === 'phone') follow();
    cameBack();
    void refreshReports();
  });

  const scheme = matchMedia('(prefers-color-scheme: dark)');
  darkOutside.value = scheme.matches;
  scheme.addEventListener('change', () => {
    darkOutside.value = scheme.matches;
  });
  try {
    const saved = localStorage.getItem('theme');
    theme.value = saved === 'light' || saved === 'dark' ? saved : 'auto';
  } catch {
    // Automatic it is.
  }
  effect(() => {
    document.documentElement.dataset.theme = dark.value ? 'dark' : 'light';
    // The strip above the page, where the clock is.
    const strip = document.querySelector('meta[name="theme-color"]');
    strip?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  });

  void loadList();
  getStreets();
  void refreshReports();

  if (at) lookFrom({ ...at, from: 'link' });
  else if (now) void findNearest();
  else {
    void alreadyAllowed().then((yes) => {
      if (yes && !origin.peek() && locating.peek() === 'idle' && view !== 'add' && view !== 'about') void findNearest();
    });
  }
}
