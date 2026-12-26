import { computed, effect, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { go, route } from '../app/router.ts';
import { covered, layout, snap, snapTo, wide } from '../app/sheet.ts';
import {
  choice,
  dark,
  findNearest,
  fix,
  groups,
  locating,
  lookFrom,
  mapBearing,
  mapMode,
  mapOn,
  mapStatus,
  origin,
  picking,
  placeOf,
} from '../app/store.ts';
import { t } from '../i18n/index.ts';
import type { LatLon } from '../lib/types.ts';
import type { MapHandle, MapPin, Padding } from '../map/index.ts';
import { Arrow, calm } from './arrow.tsx';
import { Icon } from './icons.tsx';

/** The door they are putting on the map while adding a place. */
export const newPin = signal<LatLon | null>(null);

const handle = signal<MapHandle | null>(null);
const attempt = signal(0);
/** Not here after a while: say so, once, and let them get on with it. */
export const mapSlow = signal(false);

export function retryMap(): void {
  mapStatus.value = 'loading';
  attempt.value += 1;
}

const pins = computed<MapPin[]>(() => {
  const main = choice.value.main;
  const rows = groups.value.flatMap((group) => group.rows);
  return (main ? [main, ...rows] : rows).map(({ place, open }) => ({
    id: place.id,
    lat: place.lat,
    lon: place.lon,
    kind: place.kind,
    state: open.state,
    label: place.name,
  }));
});

const selected = computed(() =>
  route.value.view === 'place'
    ? route.value.id
    : route.value.view === 'home'
      ? (choice.value.main?.place.id ?? null)
      : null,
);

/** What the app itself is covering, so the map can keep the important part in the open. */
const padding = computed<Padding>(() => {
  if (layout.value === 'sheet') {
    return { top: barHeight() + 12, right: 12, bottom: covered.value + 12, left: 12 };
  }
  return { top: 24, right: 24, bottom: 24, left: panelWidth() + 24 };
});

const barHeight = () => document.querySelector<HTMLElement>('.bar')?.offsetHeight ?? 0;
const panelWidth = () => document.querySelector<HTMLElement>('.stage')?.offsetWidth ?? 0;

/** Once someone moves the map it is theirs, until the subject changes. */
let theirs = false;

function connect(map: MapHandle): () => void {
  let drawn = '';
  let aimed = '';
  let room = '';
  const stops = [
    effect(() => {
      // The list is rebuilt every minute; the pins only change when a door opens or shuts.
      const next = pins.value;
      const key = next.map((pin) => pin.id + pin.state).join();
      if (key !== drawn) map.setPins(next);
      drawn = key;
    }),
    effect(() => map.setSelected(selected.value)),
    effect(() => {
      const here = fix.value ?? origin.value;
      map.setUser(here);
    }),
    effect(() => map.setTheme(dark.value ? 'dark' : 'light')),
    effect(() => map.setMode(mapMode.value)),
    effect(() => map.setPicking(picking.value !== null)),
    effect(() => {
      // Move when the subject changes or the sheet covers more of it, never because a reading sharpened by a few meters.
      const place = placeOf(selected.value);
      const here = origin.value;
      const added = route.value.view === 'add' ? newPin.value : null;
      const key = `${place?.id ?? ''} ${here ? here.from + (here.label ?? '') : ''} ${added ? 'pin' : ''}`;
      const around = Object.values(padding.value).map(Math.round).join();
      map.setPadding(padding.value);
      if (key === aimed && (theirs || around === room)) return;
      aimed = key;
      room = around;
      theirs = false;
      if (added) map.focus(added);
      else if (place && here) map.fit([here, place]);
      else if (place) map.focus(place, 16);
      else if (here) map.focus(here, 15);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

export function MapView() {
  const box = useRef<HTMLElement>(null);
  const off = mapMode.value === 'off';

  useEffect(() => {
    const container = box.current;
    if (off || !container) return;
    let gone = false;
    let map: MapHandle | null = null;
    let disconnect: (() => void) | null = null;
    mapStatus.value = 'loading';
    const slow = setTimeout(() => {
      mapSlow.value = mapStatus.peek() === 'loading';
    }, 9000);

    // After the first paint: the page is already usable by the time the map asks for anything.
    const begin = async () => {
      try {
        const { createMap } = await import('../map/index.ts');
        if (gone) return;
        map = await createMap({
          container,
          theme: dark.peek() ? 'dark' : 'light',
          mode: mapMode.peek(),
          reducedMotion: calm(),
          padding: padding.peek(),
          onSelect(id) {
            if (picking.peek()) return;
            if (id) {
              go({ view: 'place', id }, { replace: route.peek().view === 'place' });
            } else if (route.peek().view === 'home' && snap.peek() !== 'peek') snapTo('peek');
          },
          onMove(view, byUser) {
            mapBearing.value = view.bearing;
            if (byUser) theirs = true;
          },
          onPick(at) {
            if (route.peek().view === 'add') newPin.value = at;
            else {
              lookFrom({ ...at, from: 'pin' });
              if (route.peek().view !== 'home') go({ view: 'home', id: null });
            }
          },
          onStatus(next) {
            mapStatus.value = next;
            if (next !== 'loading') mapSlow.value = false;
          },
        });
        if (gone) {
          map.destroy();
          return;
        }
        handle.value = map;
        disconnect = connect(map);
      } catch {
        mapStatus.value = 'failed';
        mapSlow.value = false;
      }
    };
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 60));
    idle(() => void begin(), { timeout: 600 });

    return () => {
      gone = true;
      clearTimeout(slow);
      disconnect?.();
      map?.destroy();
      handle.value = null;
    };
  }, [off, attempt.value]);

  if (off) return wide.value ? <Poster /> : null;
  return (
    <>
      <section class="map" ref={box} aria-label={t().map.label} />
      {mapStatus.value === 'failed' && wide.value && <Poster />}
    </>
  );
}

/** On a wide screen with no map, the space goes to the sign. The panel says all of this in words. */
function Poster() {
  const main = selected.value ? placeOf(selected.value) : null;
  const walk = choice.value.main?.place.id === main?.id ? choice.value.main?.walk : null;
  return (
    <div class="poster" aria-hidden="true">
      <Arrow turn={walk ? walk.bearing : 0} hunting={locating.value === 'busy' && !walk} />
    </div>
  );
}

export function MapControls() {
  const m = t().map;
  const map = handle.value;
  if (!mapOn.value) return null;
  const goToMe = () => {
    const here = origin.peek();
    if (here?.from === 'phone' && map) map.focus(here, 16);
    else void findNearest();
  };
  return (
    <div class="controls">
      {map && Math.abs(mapBearing.value) > 1 && (
        <button type="button" class="control" aria-label={m.north} onClick={() => map.resetBearing()}>
          <Arrow turn={-mapBearing.value} />
        </button>
      )}
      {map && wide.value && (
        <div class="controls__zoom">
          <button type="button" class="control" aria-label={m.zoomIn} onClick={() => map.zoomBy(1)}>
            <Icon name="plus" />
          </button>
          <button type="button" class="control" aria-label={m.zoomOut} onClick={() => map.zoomBy(-1)}>
            <Icon name="minus" />
          </button>
        </div>
      )}
      <button type="button" class="control" aria-label={m.locate} onClick={goToMe}>
        <Icon name="crosshair-simple" />
      </button>
    </div>
  );
}
