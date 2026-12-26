import type { LatLon } from '../lib/types.ts';
import { CITY, TILT, ZOOM } from './config.ts';
import type { Padding } from './index.ts';

const RAD = Math.PI / 180;
/** Width of the world in pixels at zoom 0. */
const WORLD = 512;
/** The camera hangs this many screen heights away from what it looks at. */
const CAMERA = 1.5;

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function smooth(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/** How far the map leans at a zoom: flat far out, leaning over the streets close in. */
export function tiltAt(zoom: number): number {
  return TILT.degrees * smooth(TILT.from, TILT.to, zoom);
}

/** Web Mercator, 0 to 1 across the world, y pointing south. */
export const mercatorX = (lon: number) => (lon + 180) / 360;
export const mercatorY = (lat: number) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2;
export const lonOf = (x: number) => x * 360 - 180;
export const latOf = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

export const pixelsPerWorld = (zoom: number) => WORLD * 2 ** zoom;

/** Pixels per meter on the ground, at a latitude. */
export const pixelsPerMeter = (lat: number, zoom: number) =>
  pixelsPerWorld(zoom) / (40_075_016.7 * Math.cos(lat * RAD));

/** Keep the middle of the map in the city and the zoom in range. */
export function keepInCity(at: LatLon, zoom: number, minZoom = ZOOM.min): LatLon & { zoom: number } {
  return {
    lat: clamp(at.lat, CITY.south, CITY.north),
    lon: clamp(at.lon, CITY.west, CITY.east),
    zoom: clamp(zoom, minZoom, ZOOM.max),
  };
}

export function metersBetween(a: LatLon, b: LatLon): number {
  const x = (b.lon - a.lon) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD);
  const y = (b.lat - a.lat) * RAD;
  return Math.hypot(x, y) * 6_371_000;
}

export interface Frame {
  width: number;
  height: number;
  /** What the panel, the sheet and the search bar cover. */
  padding: Padding;
}

export interface Shot extends LatLon {
  zoom: number;
}

/**
 * Where a point on the ground lands on the screen, in pixels from the middle of the uncovered part.
 * `x` and `y` are pixels on the ground from the point the camera looks at, already turned by the bearing.
 */
export function lean(x: number, y: number, height: number, tilt: number): { x: number; y: number } {
  const away = height * CAMERA;
  const depth = Math.max(away * 0.05, away - y * Math.sin(tilt * RAD));
  return { x: (x * away) / depth, y: (y * Math.cos(tilt * RAD) * away) / depth };
}

/** The other way round: from the screen to the ground. */
export function unlean(x: number, y: number, height: number, tilt: number): { x: number; y: number } {
  const away = height * CAMERA;
  const ground = (y * away) / (away * Math.cos(tilt * RAD) + y * Math.sin(tilt * RAD));
  const depth = away - ground * Math.sin(tilt * RAD);
  return { x: (x * depth) / away, y: ground };
}

/** Pixels between two pins before they stop getting in each other's way. */
const APART = 120;

/**
 * The closest view that still shows every point inside the uncovered part of the screen, tilt included, and no closer
 * than it takes to tell them apart.
 * A pin stands up from its point and has a name beside it, so the top and the sides get more room than the bottom.
 */
export function shotFor(points: LatLon[], frame: Frame, tilt: (zoom: number) => number, bearing = 0): Shot | null {
  const first = points[0];
  if (!first) return null;
  const { width, height, padding } = frame;
  const free = {
    x: Math.max(40, width - padding.left - padding.right),
    y: Math.max(40, height - padding.top - padding.bottom),
  };
  const edge = {
    side: Math.min(48, free.x * 0.14),
    top: Math.min(72, free.y * 0.24),
    bottom: Math.min(36, free.y * 0.12),
  };
  const box = {
    left: -free.x / 2 + edge.side,
    right: free.x / 2 - edge.side,
    top: -free.y / 2 + edge.top,
    bottom: free.y / 2 - edge.bottom,
  };
  const turn = { cos: Math.cos(-bearing * RAD), sin: Math.sin(-bearing * RAD) };
  const world = points.map((p) => ({ x: mercatorX(p.lon), y: mercatorY(p.lat) }));

  const settle = (zoom: number) => {
    const size = pixelsPerWorld(zoom);
    const angle = tilt(zoom);
    let cx = world.reduce((sum, p) => sum + p.x, 0) / world.length;
    let cy = world.reduce((sum, p) => sum + p.y, 0) / world.length;
    let fits = false;
    for (let round = 0; round < 8; round++) {
      let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const p of world) {
        const dx = (p.x - cx) * size;
        const dy = (p.y - cy) * size;
        const at = lean(dx * turn.cos - dy * turn.sin, dx * turn.sin + dy * turn.cos, height, angle);
        left = Math.min(left, at.x);
        right = Math.max(right, at.x);
        top = Math.min(top, at.y);
        bottom = Math.max(bottom, at.y);
      }
      fits = right - left <= box.right - box.left + 0.5 && bottom - top <= box.bottom - box.top + 0.5;
      const offX = (left + right - box.left - box.right) / 2;
      const offY = (top + bottom - box.top - box.bottom) / 2;
      if (Math.abs(offX) < 0.5 && Math.abs(offY) < 0.5) break;
      const move = unlean(offX, clamp(offY, -height * 0.6, height * 0.6), height, angle);
      cx += (move.x * turn.cos + move.y * turn.sin) / size;
      cy += (-move.x * turn.sin + move.y * turn.cos) / size;
    }
    return { lat: latOf(cy), lon: lonOf(cx), zoom, fits };
  };

  const spread = Math.max(...world.map((p) => Math.hypot(p.x - (world[0]?.x ?? 0), p.y - (world[0]?.y ?? 0))));
  const apart = spread * pixelsPerWorld(ZOOM.fit);
  let low: number = ZOOM.min;
  let high: number = apart > 0.5 ? clamp(ZOOM.fit + Math.log2(APART / apart), ZOOM.fit, ZOOM.near) : ZOOM.fit;
  let best = settle(high);
  if (!best.fits) {
    best = settle(low);
    for (let step = 0; step < 14; step++) {
      const middle = (low + high) / 2;
      const attempt = settle(middle);
      if (attempt.fits) {
        low = middle;
        best = attempt;
      } else high = middle;
    }
  }
  return { lat: best.lat, lon: best.lon, zoom: best.zoom };
}
