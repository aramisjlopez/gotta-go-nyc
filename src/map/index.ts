import type { LatLon, OpenNow, PlaceKind } from '../lib/types.ts';
import { CREDITS, PATIENCE, START, ZOOM } from './config.ts';
import type { Engine, EngineOptions, Goal, UserFix } from './engine.ts';
import type { GlEngine, Quality } from './gl.ts';
import { createLite, type Land, type LiteEngine } from './lite.ts';
import './map.css';
import type { SearchFile } from './names.ts';

export type MapMode = 'auto' | '3d' | 'flat' | 'lite' | 'off';
export type MapStatus = 'loading' | 'ready' | 'lite' | 'failed';

export interface MapPin extends LatLon {
  id: string;
  kind: PlaceKind;
  state: OpenNow['state'];
  /** Said by screen readers and shown beside the selected pin. */
  label: string;
}

/** Screen edges covered by the panel, the sheet and the search bar, in CSS pixels. */
export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapView extends LatLon {
  zoom: number;
  pitch: number;
  bearing: number;
  bounds: { west: number; south: number; east: number; north: number };
}

export interface MapOptions {
  container: HTMLElement;
  theme: 'light' | 'dark';
  mode: MapMode;
  reducedMotion: boolean;
  padding: Padding;
  /** What a screen reader says when it reaches the map. In English when left out. */
  label?: string | undefined;
  /** A pin was tapped, or `null` when the bare map was. */
  onSelect(id: string | null): void;
  /** The view came to rest. `byUser` is false when the app moved it. */
  onMove(view: MapView, byUser: boolean): void;
  /** Long press, or a tap while `setPicking(true)`: "I am here". */
  onPick(at: LatLon): void;
  onStatus(status: MapStatus): void;
}

export interface MapHandle {
  setPins(pins: MapPin[]): void;
  setSelected(id: string | null): void;
  /** Where the person is. `heading` in degrees from north, when the phone knows it. */
  setUser(at: (LatLon & { accuracy?: number; heading?: number }) | null): void;
  /** Move so that `at` sits in the middle of the uncovered part of the screen. */
  focus(at: LatLon, zoom?: number): void;
  /** Show all of these at once. */
  fit(points: LatLon[]): void;
  setPadding(padding: Padding): void;
  setTheme(theme: 'light' | 'dark'): void;
  setMode(mode: MapMode): void;
  setPicking(on: boolean): void;
  zoomBy(steps: number): void;
  /** North up. */
  resetBearing(): void;
  getView(): MapView;
  destroy(): void;
}

const MODES: MapMode[] = ['auto', '3d', 'flat', 'lite', 'off'];

/** `?map=lite` in the address wins over `auto`: for tests, and for anyone whose device struggles. */
export function modeFrom(asked: MapMode, search: string): MapMode {
  const wanted = new URLSearchParams(search).get('map') as MapMode | null;
  return asked === 'auto' && wanted && MODES.includes(wanted) ? wanted : asked;
}

/** A robot, saved data or a very slow line: stay with the simple map and don't even fetch the full one. */
function keepSimple(): boolean {
  const { connection } = navigator as { connection?: { saveData?: boolean; effectiveType?: string } };
  return Boolean(navigator.webdriver || connection?.saveData || connection?.effectiveType?.includes('2g'));
}

/** One of our own files. Asked for once, and again later if that failed. */
function ourFile<T>(name: string): () => Promise<T | null> {
  let file: Promise<T | null> | undefined;
  return () => {
    file ??= fetch(`${import.meta.env.BASE_URL}data/${name}`)
      .then((response) => (response.ok ? (response.json() as Promise<T>) : null))
      .catch(() => null)
      .then((content) => {
        if (!content) file = undefined;
        return content;
      });
    return file;
  };
}
/** The shore and the parks. */
const getLand = ourFile<Land>('land.json');
/** Neighborhoods, stations and landmarks: the same file the search box uses. */
const getNames = ourFile<SearchFile>('search.json');

const NOWHERE: MapView = {
  ...START,
  zoom: ZOOM.start,
  pitch: 0,
  bearing: 0,
  bounds: { west: -74.05, south: 40.68, east: -73.9, north: 40.83 },
};

/**
 * Two maps behind one handle. The simple one draws at once, so there is never a blank screen. The full one loads behind
 * it and takes over when its first picture is complete. If it can't, or stops working, the simple one is still there.
 */
export async function createMap(options: MapOptions): Promise<MapHandle> {
  const { container, reducedMotion, onStatus } = options;
  let { theme, padding } = options;
  let mode = modeFrom(options.mode, location.search);
  let pins: MapPin[] = [];
  let selected: string | null = null;
  let user: UserFix | null = null;
  let picking = false;
  let status: MapStatus | undefined;
  /** Where the app sent the map last, until a person moves it. Each map then works out its own best view of it. */
  let goal: Goal | null = null;
  let lite: LiteEngine | undefined;
  let full: GlEngine | undefined;
  let fullLayer: HTMLElement | undefined;
  let active: Engine | undefined;
  let patience: ReturnType<typeof setTimeout> | undefined;
  let lost: ReturnType<typeof setTimeout> | undefined;
  /** Goes up whenever the full map starts or stops, so a late answer from an old one is ignored. */
  let attempt = 0;

  const root = document.createElement('div');
  root.className = 'map-root';
  root.dataset.theme = theme;
  const credits = document.createElement('div');
  credits.className = 'map-credits';
  CREDITS.forEach(({ name, url }, i) => {
    if (i) credits.append(' · ');
    const link = document.createElement('a');
    Object.assign(link, { href: url, target: '_blank', rel: 'noopener', textContent: name });
    credits.appendChild(link);
  });
  root.appendChild(credits);
  const layer = (name: string) => {
    const element = document.createElement('div');
    element.className = `map-layer ${name}`;
    element.dataset.shown = 'false';
    root.insertBefore(element, credits);
    return element;
  };
  const liteLayer = layer('map-simple');
  container.appendChild(root);

  const say = (next: MapStatus) => {
    if (next === status) return;
    status = next;
    onStatus(next);
  };
  const placeCredits = () => {
    // Above the sheet, but never pushed off the top when the sheet is all the way up. A small padding is only breathing
    // room for the pins, and the credits belong in the corner.
    const covered = (edge: number) => (edge > 40 ? edge : 0);
    const up = Math.min(covered(padding.bottom), Math.max(0, root.clientHeight - 120));
    credits.style.transform = `translate(${covered(padding.left)}px, ${-up}px)`;
  };
  placeCredits();

  const engineOptions = (which: () => Engine | undefined, element: HTMLElement): EngineOptions => ({
    container: element,
    theme,
    reducedMotion,
    padding,
    label: options.label,
    view: active?.getView() ?? NOWHERE,
    onSelect: options.onSelect,
    onPick: options.onPick,
    onMove(view, byUser) {
      if (which() !== active) return;
      if (byUser) goal = null;
      options.onMove(view, byUser);
      // While the full map is still loading, keep it loading the right streets.
      if (active === lite) full?.follow(goal ?? view);
    },
  });
  const fill = (engine: Engine) => {
    engine.setPins(pins);
    engine.setSelected(selected);
    engine.setUser(user);
    engine.setPicking(picking);
  };
  /** Every change goes to both maps, so either can take over at any moment. */
  const both = (tell: (engine: Engine) => void) => {
    if (lite) tell(lite);
    if (full) tell(full);
  };

  function showLite() {
    if (active && active === lite) return;
    if (!lite) {
      lite = createLite(
        engineOptions(() => lite, liteLayer),
        getLand(),
        getNames(),
      );
      fill(lite);
    }
    const from = active?.getView();
    lite.setShown(true);
    if (goal || from) lite.follow(goal ?? (from as MapView));
    liteLayer.dataset.shown = 'true';
    if (fullLayer) fullLayer.dataset.shown = 'false';
    active = lite;
  }

  function showFull(mine: number) {
    const next = full;
    if (mine !== attempt || !next || active === next) return;
    // Never swap the map out from under a finger.
    if (lite?.busy) {
      setTimeout(showFull, 120, mine);
      return;
    }
    next.follow(goal ?? active?.getView() ?? NOWHERE);
    next.whenDrawn(() => {
      if (mine !== attempt || !fullLayer) return;
      if (lite?.busy) return showFull(mine);
      clearTimeout(patience);
      active = next;
      fullLayer.dataset.shown = 'true';
      say('ready');
      setTimeout(() => {
        if (active !== next) return;
        liteLayer.dataset.shown = 'false';
        lite?.setShown(false);
      }, 260);
    });
  }

  function dropFull() {
    attempt++;
    clearTimeout(patience);
    clearTimeout(lost);
    full?.destroy();
    full = undefined;
    fullLayer?.remove();
    fullLayer = undefined;
  }

  async function loadFull(quality: Quality) {
    const mine = ++attempt;
    say('loading');
    patience = setTimeout(() => say('lite'), PATIENCE);
    try {
      const { createGl } = await import('./gl.ts');
      if (mine !== attempt) return;
      fullLayer = layer('map-full');
      full = createGl({
        ...engineOptions(() => full, fullLayer),
        quality,
        land: getLand,
        names: getNames,
        onReady: () => showFull(mine),
        onContext(alive) {
          clearTimeout(lost);
          if (mine !== attempt) return;
          if (alive) return showFull(mine);
          // Browsers often give the graphics back within a moment.
          lost = setTimeout(() => {
            showLite();
            say('lite');
          }, 1500);
        },
      });
      fill(full);
      full.follow(goal ?? active?.getView() ?? NOWHERE);
    } catch {
      // No graphics chip, or the file didn't arrive. The simple map carries on.
      if (mine !== attempt) return;
      dropFull();
      say('lite');
    }
  }

  function begin() {
    root.hidden = mode === 'off';
    if (mode === 'off') {
      dropFull();
      lite?.destroy();
      lite = undefined;
      active = undefined;
      say('failed');
    } else if (mode === 'lite' || (mode === 'auto' && keepSimple())) {
      showLite();
      dropFull();
      say('lite');
    } else if (full) {
      full.setQuality(mode);
    } else {
      showLite();
      loadFull(mode);
    }
  }
  /** If the full map never arrived because the line was down, try again when it is back. */
  const onOnline = () => {
    if (!full && status === 'lite') begin();
  };
  window.addEventListener('online', onOnline);
  begin();

  return {
    setPins(next) {
      pins = next;
      both((engine) => engine.setPins(next));
    },
    setSelected(id) {
      selected = id;
      both((engine) => engine.setSelected(id));
    },
    setUser(at) {
      user = at;
      both((engine) => engine.setUser(at));
    },
    focus(at, zoom) {
      goal = zoom === undefined ? { type: 'focus', at } : { type: 'focus', at, zoom };
      active?.focus(at, zoom);
    },
    fit(points) {
      if (!points.length) return;
      goal = { type: 'fit', points };
      active?.fit(points);
    },
    setPadding(next) {
      padding = { ...next };
      placeCredits();
      both((engine) => engine.setPadding(padding));
    },
    setTheme(next) {
      theme = next;
      root.dataset.theme = next;
      both((engine) => engine.setTheme(next));
    },
    setMode(next) {
      const wanted = modeFrom(next, location.search);
      if (wanted === mode) return;
      mode = wanted;
      begin();
    },
    setPicking(on) {
      picking = on;
      both((engine) => engine.setPicking(on));
    },
    zoomBy(steps) {
      goal = null;
      active?.zoomBy(steps);
    },
    resetBearing: () => active?.resetBearing(),
    getView: () => active?.getView() ?? NOWHERE,
    destroy() {
      window.removeEventListener('online', onOnline);
      dropFull();
      lite?.destroy();
      lite = undefined;
      active = undefined;
      root.remove();
    },
  };
}
