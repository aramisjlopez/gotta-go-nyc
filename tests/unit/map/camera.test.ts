import { describe, expect, it } from 'vitest';
import {
  keepInCity,
  latOf,
  lean,
  lonOf,
  mercatorX,
  mercatorY,
  metersBetween,
  pixelsPerMeter,
  pixelsPerWorld,
  shotFor,
  tiltAt,
  unlean,
} from '../../../src/map/camera.ts';
import { CITY, TILT, ZOOM } from '../../../src/map/config.ts';

const bryant = { lat: 40.7536, lon: -73.9832 };
const grandCentral = { lat: 40.7527, lon: -73.9772 };
const phone = { width: 390, height: 844, padding: { top: 72, right: 0, bottom: 388, left: 0 } };
const desktop = { width: 1280, height: 800, padding: { top: 0, right: 0, bottom: 0, left: 416 } };

describe('tilt', () => {
  it('is flat far out and leans over close in, without a jump', () => {
    expect(tiltAt(10)).toBe(0);
    expect(tiltAt(TILT.from)).toBe(0);
    expect(tiltAt(TILT.to)).toBe(TILT.degrees);
    expect(tiltAt(19)).toBe(TILT.degrees);
    for (let zoom = 9; zoom < 19; zoom += 0.05) {
      const step = tiltAt(zoom + 0.05) - tiltAt(zoom);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(2);
    }
  });
});

describe('projection', () => {
  it('goes there and back', () => {
    for (const at of [bryant, { lat: 40.5, lon: -74.25 }, { lat: 40.91, lon: -73.7 }]) {
      expect(latOf(mercatorY(at.lat))).toBeCloseTo(at.lat, 9);
      expect(lonOf(mercatorX(at.lon))).toBeCloseTo(at.lon, 9);
    }
  });

  it('agrees with real distances', () => {
    // Two avenues and a bit: about 516 meters.
    const meters = metersBetween(bryant, grandCentral);
    expect(meters).toBeGreaterThan(500);
    expect(meters).toBeLessThan(530);
    const size = pixelsPerWorld(16);
    const pixels = Math.hypot(
      (mercatorX(grandCentral.lon) - mercatorX(bryant.lon)) * size,
      (mercatorY(grandCentral.lat) - mercatorY(bryant.lat)) * size,
    );
    expect(pixels / pixelsPerMeter(bryant.lat, 16)).toBeCloseTo(meters, -1);
  });

  it('leans and straightens a point', () => {
    for (const [x, y] of [
      [0, 0],
      [120, -200],
      [-300, 160],
    ] as const) {
      const at = lean(x, y, 800, 50);
      const back = unlean(at.x, at.y, 800, 50);
      expect(back.x).toBeCloseTo(x, 6);
      expect(back.y).toBeCloseTo(y, 6);
    }
    // The far half of a leaning map is squeezed, the near half is stretched.
    expect(Math.abs(lean(0, -200, 800, 50).y)).toBeLessThan(lean(0, 200, 800, 50).y);
  });
});

describe('limits', () => {
  it('keeps the middle of the map in the city', () => {
    const boston = keepInCity({ lat: 42.36, lon: -71.06 }, 25);
    expect(boston).toEqual({ lat: CITY.north, lon: CITY.east, zoom: ZOOM.max });
    expect(keepInCity(bryant, 1).zoom).toBe(ZOOM.min);
    expect(keepInCity(bryant, 14)).toEqual({ ...bryant, zoom: 14 });
  });
});

describe('shotFor', () => {
  const placed = (points: (typeof bryant)[], frame: typeof phone, tilt: (zoom: number) => number, bearing = 0) => {
    const shot = shotFor(points, frame, tilt, bearing);
    if (!shot) throw new Error('no shot');
    const size = pixelsPerWorld(shot.zoom);
    const turn = (-bearing * Math.PI) / 180;
    const free = {
      x: (frame.padding.left + frame.width - frame.padding.right) / 2,
      y: (frame.padding.top + frame.height - frame.padding.bottom) / 2,
    };
    return points.map((at) => {
      const dx = (mercatorX(at.lon) - mercatorX(shot.lon)) * size;
      const dy = (mercatorY(at.lat) - mercatorY(shot.lat)) * size;
      const turned = { x: dx * Math.cos(turn) - dy * Math.sin(turn), y: dx * Math.sin(turn) + dy * Math.cos(turn) };
      const on = lean(turned.x, turned.y, frame.height, tilt(shot.zoom));
      return { x: free.x + on.x, y: free.y + on.y };
    });
  };

  const pairs = {
    'two blocks apart': [bryant, grandCentral],
    'across the river': [
      { lat: 40.7061, lon: -73.9969 },
      { lat: 40.7008, lon: -73.9901 },
    ],
    'the length of the city': [
      { lat: 40.5123, lon: -74.2512 },
      { lat: 40.9019, lon: -73.8501 },
    ],
  };
  it('leaves some city around two places, and goes closer only when their pins would touch', () => {
    const at = (meters: number) => shotFor([bryant, { ...bryant, lat: bryant.lat + meters / 111_200 }], phone, tiltAt);
    expect(at(200)?.zoom).toBe(ZOOM.fit);
    expect(at(40)?.zoom).toBeGreaterThan(ZOOM.fit + 0.5);
    expect(at(5)?.zoom).toBe(ZOOM.near);
    expect(at(0)?.zoom).toBe(ZOOM.fit);
    expect(shotFor([bryant], phone, tiltAt)?.zoom).toBe(ZOOM.fit);
  });

  for (const [name, points] of Object.entries(pairs)) {
    for (const [screen, frame] of Object.entries({ phone, desktop })) {
      for (const [kind, tilt] of Object.entries({ leaning: tiltAt, flat: () => 0 })) {
        it(`keeps places ${name} in the uncovered part of a ${screen}, ${kind}`, () => {
          for (const at of placed(points, frame, tilt)) {
            expect(at.x).toBeGreaterThan(frame.padding.left);
            expect(at.x).toBeLessThan(frame.width - frame.padding.right);
            expect(at.y).toBeGreaterThan(frame.padding.top);
            expect(at.y).toBeLessThan(frame.height - frame.padding.bottom);
          }
        });
      }
    }
  }

  it('still does when the map is turned', () => {
    for (const at of placed(pairs['across the river'], phone, tiltAt, 120)) {
      expect(at.x).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(390);
      expect(at.y).toBeGreaterThan(72);
      expect(at.y).toBeLessThan(844 - 388);
    }
  });

  it('never goes closer than the limit, and says nothing for no places', () => {
    expect(shotFor([bryant], phone, tiltAt)?.zoom).toBe(ZOOM.fit);
    expect(shotFor([bryant, bryant], desktop, tiltAt)?.zoom).toBe(ZOOM.fit);
    expect(shotFor([], phone, tiltAt)).toBeNull();
  });
});
