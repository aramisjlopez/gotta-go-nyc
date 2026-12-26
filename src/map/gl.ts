import {
  type FilterSpecification,
  type GeoJSONSource,
  type LayerSpecification,
  LngLat,
  MapLibreMap,
  type MapMouseEvent,
  setWorkerUrl,
  type VectorTileSource,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { LatLon } from '../lib/types.ts';
import { clamp, keepInCity, metersBetween, pixelsPerMeter, shotFor, tiltAt } from './camera.ts';
import { FLIGHT, TAP, TILES, TILT, ZOOM } from './config.ts';
import { type Engine, type EngineOptions, type Goal, LABEL, samePadding, samePins, type UserFix } from './engine.ts';
import type { MapPin, MapView, Padding } from './index.ts';
import type { Land } from './lite.ts';
import { boroughs, hoodsIn, marksIn, type SearchFile, waters } from './names.ts';
import { type Level, pixelRatio, savedLevel, saveLevel, watchPace } from './pace.ts';
import { type Palette, paletteFor } from './palette.ts';
import {
  type ClusterSize,
  clusterSprite,
  coneSprite,
  isLive,
  type Look,
  MARK,
  markSprite,
  PIN_SCALE,
  pinSprite,
  type Sprite,
  stationSprite,
  youSprite,
} from './pins.ts';
import { buildingFilter, buildStyle, type Detail, light, namesData, SOURCES } from './style.ts';

setWorkerUrl(workerUrl);

/** `auto` steps down when the device can't keep up. The others are orders. */
export type Quality = 'auto' | '3d' | 'flat';

export interface GlOptions extends EngineOptions {
  quality: Quality;
  /** The shore and the parks, to stand in for streets that don't arrive. */
  land(): Promise<Land | null>;
  /** Neighborhoods and landmarks to put on the map. */
  names(): Promise<SearchFile | null>;
  /** The first complete picture is ready to show. */
  onReady(): void;
  /** The graphics chip took its memory back, or gave it to us again. */
  onContext(alive: boolean): void;
}

export interface GlEngine extends Engine {
  setQuality(quality: Quality): void;
  /** Go somewhere at once, without telling anyone. */
  follow(where: Goal | (LatLon & { zoom: number })): void;
  /** Call back when everything in view is on the canvas. */
  whenDrawn(then: () => void): void;
}

type CityTile = { state: string; tileID: { canonical: { x: number; y: number; z: number } } };
type Point = { type: 'Point'; coordinates: [number, number] };
type Data = Parameters<GeoJSONSource['setData']>[0];

const point = ({ lat, lon }: LatLon): Point => ({ type: 'Point', coordinates: [lon, lat] });
const collection = (features: object[]) => ({ type: 'FeatureCollection', features }) as Data;
/** `[lon, lat, lon, lat]` to `[[lon, lat], [lon, lat]]`. */
const pairs = (ring: number[]) => ring.flatMap((lon, i) => (i % 2 ? [] : [[lon, ring[i + 1]]]));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const detailAt = (level: Level): Detail => (level === 3 ? 'none' : level === 2 ? 'simple' : 'full');

/** Every picture the style asks for by name, drawn the first time it is needed. */
function picture(id: string, colors: Palette, ratio: number): Sprite | null {
  const [kind, name, live] = id.split('-');
  if (kind === 'pin') return pinSprite(name as Look, false, colors, ratio);
  if (kind === 'chosen') return pinSprite(name === 'closed' ? 'closed' : 'open', true, colors, ratio);
  if (kind === 'cluster') return clusterSprite(name as ClusterSize, live === 'live', colors, ratio);
  if (id === 'you') return youSprite(colors, ratio);
  if (id === 'cone') return coneSprite(colors, ratio);
  if (id === 'station') return stationSprite(colors, ratio);
  if (id === 'mark') return markSprite(colors, ratio);
  return null;
}

export function createGl(options: GlOptions): GlEngine {
  const { container, reducedMotion } = options;
  let { theme, padding, quality } = options;
  let level: Level = quality === 'auto' ? savedLevel() : quality === 'flat' ? 3 : 0;
  /** How far the person tilted the map compared to what we would have chosen. */
  let leaning = 1;
  let tilting = false;
  let pins: MapPin[] = [];
  let byId = new Map<string, MapPin>();
  let selected: string | null = null;
  let user: UserFix | null = null;
  let picking = false;
  let goal: Goal | null = null;
  let zoomGoal: number | null = null;
  let flying = false;
  let byUser = false;
  let latePadding = false;
  let gone = false;
  const drawn = new Set<string>();

  const flat = () => level === 3 || quality === 'flat';
  const tilt = (zoom: number) => (flat() ? 0 : Math.min(TILT.max, tiltAt(zoom) * leaning));
  const size = () => ({ width: container.clientWidth || 1, height: container.clientHeight || 1 });
  const ratio = () => pixelRatio(quality === 'flat' ? 0 : level, size().width, size().height, devicePixelRatio || 1);
  /** Drawn a little finer than the screen, so they stay sharp between pixels. */
  const spriteRatio = () => clamp(Math.ceil(ratio() * 1.5), 2, 4);

  const start = keepInCity(options.view, options.view.zoom);
  const map = new MapLibreMap({
    container,
    style: buildStyle({ theme, detail: flat() ? 'none' : detailAt(level) }),
    center: [start.lon, start.lat],
    zoom: start.zoom,
    pitch: tilt(start.zoom),
    minZoom: ZOOM.min,
    maxZoom: ZOOM.max,
    maxPitch: flat() ? 0 : TILT.max,
    transformConstrain: ({ lng, lat }, zoom) => {
      const kept = keepInCity({ lat, lon: lng }, zoom);
      return { center: new LngLat(kept.lon, kept.lat), zoom: kept.zoom };
    },
    transformCameraUpdate: ({ zoom, pitch }) => {
      const natural = tiltAt(zoom);
      if (tilting && natural > 3) leaning = clamp(pitch / natural, 0, TILT.max / natural);
      return { pitch: tilt(zoom) };
    },
    canvasContextAttributes: {
      powerPreference: 'low-power',
      // Building edges are the only thing the map doesn't smooth by itself. On a dense screen nobody sees them.
      antialias: ratio() < 1.75,
      // Without a graphics chip the processor would draw every frame. The simple map is the better answer then.
      failIfMajorPerformanceCaveat: quality === 'auto',
    },
    pixelRatio: ratio(),
    fadeDuration: reducedMotion ? 0 : 160,
    maxTileCacheZoomLevels: 2,
    refreshExpiredTiles: false,
    renderWorldCopies: false,
    attributionControl: false,
    localIdeographFontFamily: false,
    validateStyle: false,
    reduceMotion: reducedMotion,
    clickTolerance: 7,
    locale: { 'Map.Title': options.label ?? LABEL },
  });

  map.setMissingStyleImageResolver((id) => {
    const made = picture(id, paletteFor(theme), spriteRatio());
    if (!made || map.hasImage(id)) return;
    drawn.add(id);
    map.addImage(id, made.image, { pixelRatio: made.ratio });
  });

  // ---- What is on the map

  const source = (id: string) => map.getSource(id) as GeoJSONSource | undefined;
  const put = (id: string, features: object[]) => source(id)?.setData(collection(features));

  /** The chosen place has a layer of its own, so it is left out here. */
  const drawPins = () =>
    put(
      SOURCES.pins,
      pins
        .filter((pin) => pin.id !== selected)
        .map((pin) => ({
          type: 'Feature',
          properties: { id: pin.id, state: pin.state, live: isLive(pin.state) ? 1 : 0 },
          geometry: point(pin),
        })),
    );

  const chosen = () => (selected ? byId.get(selected) : undefined);

  const drawChosen = () => {
    const pin = chosen();
    put(
      SOURCES.chosen,
      pin
        ? [
            {
              type: 'Feature',
              properties: { id: pin.id, state: pin.state, label: pin.label },
              geometry: point(pin),
            },
          ]
        : [],
    );
  };

  const drawHint = () => {
    const pin = chosen();
    const line = user && pin && { type: 'LineString', coordinates: [point(user).coordinates, point(pin).coordinates] };
    put(SOURCES.hint, line ? [{ type: 'Feature', properties: {}, geometry: line }] : []);
  };

  const drawUser = () => {
    if (!user) return put(SOURCES.you, []);
    const { accuracy = 0, heading } = user;
    put(SOURCES.you, [
      {
        type: 'Feature',
        properties: {
          // A good fix needs no circle around it.
          reach: accuracy > 12 ? accuracy * pixelsPerMeter(user.lat, 0) : 0,
          ...(heading === undefined ? {} : { heading: Math.round(heading) }),
        },
        geometry: point(user),
      },
    ]);
  };

  const drawAll = () => {
    drawPins();
    drawChosen();
    drawUser();
    drawHint();
  };

  // A hidden tab draws nothing at all. Whatever changed meanwhile is drawn once when it comes back.
  let stale = false;
  const whenSeen = (draw: () => void) => {
    if (document.hidden) stale = true;
    else if (map.isStyleLoaded() || source(SOURCES.pins)) draw();
  };
  const onVisible = () => {
    if (document.hidden || !stale) return;
    stale = false;
    drawAll();
  };
  document.addEventListener('visibilitychange', onVisible);
  map.once('style.load', async () => {
    drawAll();
    const file = await options.names();
    if (file && !gone)
      source(SOURCES.names)?.setData(namesData([...boroughs(), ...waters(), ...hoodsIn(file), ...marksIn(file)]));
  });

  // ---- Camera

  const instant = () => reducedMotion || document.hidden;
  const own = { byApp: true };

  function target(where: Goal | (LatLon & { zoom: number })) {
    if (!('type' in where)) return keepInCity(where, where.zoom);
    if (where.type === 'focus') return keepInCity(where.at, where.zoom ?? Math.max(map.getZoom(), ZOOM.focus));
    const shot = shotFor(where.points, { ...size(), padding }, tilt, map.getBearing());
    return shot && keepInCity(shot, shot.zoom);
  }

  const cameraAt = (to: LatLon & { zoom: number }) => ({
    center: [to.lon, to.lat] as [number, number],
    zoom: to.zoom,
    pitch: tilt(to.zoom),
    padding,
  });

  function go(next: Goal) {
    const to = target(next);
    if (!to) return;
    const camera = cameraAt(to);
    if (instant()) return void map.jumpTo(camera, own);
    goal = next;
    flying = true;
    const { height } = size();
    const { lng, lat } = map.getCenter();
    const screens =
      (metersBetween({ lat, lon: lng }, to) * pixelsPerMeter(to.lat, Math.min(map.getZoom(), to.zoom))) / height;
    if (screens < 1.4) {
      map.easeTo({ ...camera, duration: FLIGHT.near, easing: easeOut, essential: true }, own);
    } else {
      map.flyTo({ ...camera, duration: FLIGHT.far, curve: 1.2, essential: true }, own);
    }
  }

  function applyPadding() {
    latePadding = false;
    if (samePadding(map.getPadding() as Padding, padding)) return;
    if (goal && flying) return go(goal);
    if (instant() || !map.loaded()) map.jumpTo({ padding }, own);
    else map.easeTo({ padding, duration: FLIGHT.padding, easing: easeOut, essential: true }, own);
  }

  const view = (): MapView => {
    const { lng, lat } = map.getCenter();
    const { width, height } = size();
    const left = Math.min(padding.left, width / 2);
    const right = Math.max(width - padding.right, width / 2);
    const top = Math.min(padding.top, height / 2);
    const bottom = Math.max(height - padding.bottom, height / 2);
    const corners = [
      [left, top],
      [right, top],
      [left, bottom],
      [right, bottom],
    ].map(([x, y]) => map.unproject([x as number, y as number]));
    const lons = corners.map((corner) => corner.lng);
    const lats = corners.map((corner) => corner.lat);
    return {
      lat,
      lon: lng,
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      bounds: {
        west: Math.min(...lons),
        south: Math.min(...lats),
        east: Math.max(...lons),
        north: Math.max(...lats),
      },
    };
  };

  // ---- Sharpness and detail

  function applyLevel() {
    const detail = flat() ? 'none' : detailAt(level);
    map.setMaxPitch(flat() ? 0 : TILT.max);
    map.setLayoutProperty('buildings', 'visibility', detail === 'none' ? 'none' : 'visible');
    map.setLayoutProperty('feet', 'visibility', detail === 'full' ? 'visible' : 'none');
    map.setLayerZoomRange('footprints', 13, detail === 'none' ? 24 : 14);
    map.setFilter('buildings', buildingFilter(detail) as FilterSpecification);
    if (map.getPixelRatio() !== ratio()) map.setPixelRatio(ratio());
    if (!flat() && !map.isMoving()) map.easeTo({ pitch: tilt(map.getZoom()), duration: FLIGHT.near }, own);
  }

  const pace = watchPace(level, (next) => {
    if (quality !== 'auto') return;
    level = next;
    saveLevel(level);
    // Not in the middle of a gesture: changing the canvas would end it.
    if (map.isMoving()) map.once('moveend', () => !gone && applyLevel());
    else applyLevel();
  });

  map.on('render', () => {
    if (quality === 'auto' && byUser && map.isMoving()) pace.frame(performance.now());
  });
  map.on('resize', () => {
    const wanted = ratio();
    if (Math.abs(map.getPixelRatio() - wanted) > 0.02) map.setPixelRatio(wanted);
  });

  // ---- What the person does

  map.on('movestart', (event) => {
    byUser = !('byApp' in event);
    if (!byUser) return;
    goal = null;
    flying = false;
    zoomGoal = null;
    pace.start();
  });
  map.on('pitchstart', (event) => {
    tilting = Boolean(event.originalEvent);
  });
  map.on('pitchend', () => {
    tilting = false;
  });
  map.on('moveend', () => {
    flying = false;
    goal = null;
    zoomGoal = null;
    if (latePadding) queueMicrotask(() => !gone && applyPadding());
    options.onMove(view(), byUser);
    byUser = false;
  });

  const headLift = (look: Look, chosenOne: boolean) =>
    (MARK.tip.y - MARK.core.y) * PIN_SCALE[chosenOne ? 'chosen' : look];

  function under(event: MapMouseEvent): { pin?: MapPin; cluster?: { id: number; at: LatLon } } {
    const { x, y } = event.point;
    const reach = TAP / 2;
    const layers = ['chosen', 'pins', 'pins-quiet', 'clusters'].filter((id) => map.getLayer(id));
    const box: [[number, number], [number, number]] = [
      [x - reach, y - reach],
      [x + reach, y + reach],
    ];
    let best: ReturnType<typeof under> = {};
    let bestAway = reach + 6;
    for (const feature of map.queryRenderedFeatures(box, { layers })) {
      const { id, cluster_id: clusterId } = feature.properties;
      if (typeof clusterId === 'number') {
        const [lon, lat] = (feature.geometry as Point).coordinates;
        const at = map.project([lon, lat]);
        const away = Math.hypot(at.x - x, at.y - y) - 8;
        if (away < bestAway) {
          best = { cluster: { id: clusterId, at: { lat, lon } } };
          bestAway = away;
        }
        continue;
      }
      const pin = byId.get(String(id));
      if (!pin) continue;
      const at = map.project([pin.lon, pin.lat]);
      const head = headLift(pin.state, feature.layer.id === 'chosen');
      // Between two pins that touch, prefer the one you could use.
      const away = Math.hypot(at.x - x, at.y - head - y) - (isLive(pin.state) ? 4 : 0);
      if (away < bestAway) {
        best = { pin };
        bestAway = away;
      }
    }
    return best;
  }

  let bareTap: ReturnType<typeof setTimeout> | undefined;
  map.on('click', async (event) => {
    clearTimeout(bareTap);
    if (picking) return options.onPick({ lat: event.lngLat.lat, lon: event.lngLat.lng });
    const { pin, cluster } = under(event);
    if (pin) return options.onSelect(pin.id);
    if (cluster) {
      const zoom = await source(SOURCES.pins)?.getClusterExpansionZoom(cluster.id);
      if (gone || zoom === undefined) return;
      go({ type: 'focus', at: cluster.at, zoom: Math.max(zoom + 0.4, map.getZoom() + 1) });
      return;
    }
    // Wait a moment: this may be the first half of a double tap.
    bareTap = setTimeout(() => options.onSelect(null), 260);
  });
  map.on('dblclick', () => clearTimeout(bareTap));
  map.on('contextmenu', (event) => options.onPick({ lat: event.lngLat.lat, lon: event.lngLat.lng }));

  const canvas = map.getCanvas();
  const cursor = (name: string) => {
    if (canvas.style.cursor !== name) canvas.style.cursor = name;
  };
  if (matchMedia('(hover: hover)').matches) {
    map.on('mousemove', (event) => {
      if (map.isMoving()) return;
      const { pin, cluster } = picking ? {} : under(event);
      cursor(picking ? 'crosshair' : pin || cluster ? 'pointer' : '');
    });
  }

  // ---- Trouble

  let ready = false;
  let streets = false;
  let troubled = false;
  let retry: ReturnType<typeof setInterval> | undefined;
  /** Tiles that didn't arrive. MapLibre asks for them again only after they left the screen, so we do it. */
  const failed = new Set<CityTile>();

  const again = () => {
    const city = map.getSource<VectorTileSource>(SOURCES.city);
    if (gone || document.hidden || !troubled || !city) return;
    if (!city.tiles) return void city.setUrl(TILES);
    mend();
    map.refreshTiles(
      SOURCES.city,
      [...failed].map((tile) => tile.tileID.canonical),
    );
  };

  function mend() {
    for (const tile of failed) if (tile.state === 'loaded' || tile.state === 'unloaded') failed.delete(tile);
    if (failed.size || !troubled || !streets) return;
    troubled = false;
    clearInterval(retry);
    patch();
  }

  /** Streets that don't arrive leave holes. Put the shore and the parks from our own file under them. */
  async function patch() {
    const file = troubled ? await options.land() : null;
    if (gone || !map.getLayer('land')) return;
    const colors = paletteFor(theme);
    const on = Boolean(troubled && file);
    map.setPaintProperty('land', 'background-color', on ? colors.water : colors.land);
    if (on && file && !source('patch')) {
      const shape = (kind: string) => (item: { rings: number[][] }) => ({
        type: 'Feature',
        properties: { kind },
        geometry: { type: 'Polygon', coordinates: item.rings.map(pairs) },
      });
      map.addSource('patch', {
        type: 'geojson',
        data: collection([...file.land.map(shape('land')), ...file.parks.map(shape('park'))]),
      });
      map.addLayer({ id: 'patch', type: 'fill', source: 'patch' }, 'green');
    }
    if (!map.getLayer('patch')) return;
    map.setLayoutProperty('patch', 'visibility', on ? 'visible' : 'none');
    map.setPaintProperty('patch', 'fill-color', ['match', ['get', 'kind'], 'park', colors.park, colors.land]);
  }

  map.on('error', (event) => {
    const { sourceId, tile } = event as { sourceId?: string; tile?: CityTile };
    if (sourceId !== SOURCES.city) return;
    if (tile) failed.add(tile);
    if (troubled) return;
    troubled = true;
    retry = setInterval(again, 12_000);
    patch();
  });
  map.on('sourcedata', (event) => {
    if (event.sourceId !== SOURCES.city || event.tile?.state !== 'loaded') return;
    streets = true;
    if (troubled) mend();
  });
  window.addEventListener('online', again);
  map.on('webglcontextlost', () => options.onContext(false));
  map.on('webglcontextrestored', () => map.once('idle', () => !gone && options.onContext(true)));
  map.on('idle', () => {
    if (ready || !streets || gone) return;
    ready = true;
    options.onReady();
  });

  return {
    follow(where) {
      const to = target(where);
      if (to) map.jumpTo(cameraAt(to), own);
    },
    whenDrawn(then) {
      map.once('idle', then);
      map.triggerRepaint();
    },
    setPins(next) {
      if (samePins(pins, next)) return;
      pins = next;
      byId = new Map(next.map((pin) => [pin.id, pin]));
      whenSeen(() => {
        drawPins();
        drawChosen();
        drawHint();
      });
    },
    setSelected(id) {
      if (id === selected) return;
      selected = id;
      whenSeen(() => {
        drawPins();
        drawChosen();
        drawHint();
      });
    },
    setUser(at) {
      const moved = !at || !user || metersBetween(at, user) > 1 || at.accuracy !== user.accuracy;
      const turned =
        at?.heading !== user?.heading &&
        (at?.heading === undefined ||
          user?.heading === undefined ||
          Math.abs(((at.heading - user.heading + 540) % 360) - 180) >= 4);
      if (!moved && !turned) return;
      user = at;
      whenSeen(() => {
        drawUser();
        if (moved) drawHint();
      });
    },
    focus: (at, zoom) => go(zoom === undefined ? { type: 'focus', at } : { type: 'focus', at, zoom }),
    fit(points) {
      if (points.length) go({ type: 'fit', points });
    },
    setPadding(next) {
      if (samePadding(padding, next)) return;
      padding = { ...next };
      if (byUser && map.isMoving()) latePadding = true;
      else applyPadding();
    },
    setTheme(next) {
      if (next === theme) return;
      const before = buildStyle({ theme, detail: detailAt(level) });
      theme = next;
      const colors = paletteFor(theme);
      const after = buildStyle({ theme, detail: detailAt(level) });
      for (const id of drawn) {
        const made = picture(id, colors, spriteRatio());
        if (!made) continue;
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, made.image, { pixelRatio: made.ratio });
      }
      after.layers.forEach((layer, i) => {
        repaint(before.layers[i], layer);
      });
      map.setLight(light(colors));
      if (troubled) patch();
    },
    setQuality(next) {
      if (next === quality) return;
      quality = next;
      level = next === 'auto' ? savedLevel() : next === 'flat' ? 3 : 0;
      leaning = 1;
      applyLevel();
    },
    setPicking(on) {
      picking = on;
      cursor(on ? 'crosshair' : '');
    },
    zoomBy(steps) {
      zoomGoal = clamp((zoomGoal ?? map.getZoom()) + steps, ZOOM.min, ZOOM.max);
      const target = zoomGoal;
      if (instant()) map.jumpTo({ zoom: target }, own);
      else map.easeTo({ zoom: target, duration: FLIGHT.zoom, easing: easeOut, essential: true }, own);
      zoomGoal = target;
    },
    resetBearing() {
      if (instant()) map.jumpTo({ bearing: 0 }, own);
      else map.easeTo({ bearing: 0, duration: FLIGHT.near, easing: easeOut, essential: true }, own);
    },
    getView: view,
    destroy() {
      gone = true;
      clearTimeout(bareTap);
      clearInterval(retry);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', again);
      map.remove();
    },
  };

  /** Change only the colors that differ, and keep the sources, so nothing is downloaded or laid out twice. */
  function repaint(before: LayerSpecification | undefined, after: LayerSpecification) {
    const old = (before?.paint ?? {}) as Record<string, unknown>;
    for (const [name, value] of Object.entries(after.paint ?? {})) {
      if (JSON.stringify(old[name]) !== JSON.stringify(value)) {
        map.setPaintProperty(after.id, name as never, value as never, { validate: false });
      }
    }
  }
}
