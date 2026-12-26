import { describe, expect, it } from 'vitest';
import { mercatorX, mercatorY } from '../../../src/map/camera.ts';
import { GROUP } from '../../../src/map/config.ts';
import { samePins } from '../../../src/map/engine.ts';
import { type MapPin, modeFrom } from '../../../src/map/index.ts';
import { groupPins, middleOf, toGround, toScreen, wrap } from '../../../src/map/lite.ts';

const pin = (id: string, lat: number, lon: number, state: MapPin['state'] = 'open'): MapPin => ({
  id,
  lat,
  lon,
  state,
  kind: 'park',
  label: id,
});

describe('the simple map', () => {
  const view = { x: mercatorX(-73.98), y: mercatorY(40.75), zoom: 14.3 };
  const middle = middleOf(390, 844, { top: 72, right: 0, bottom: 388, left: 0 });

  it('puts the view in the middle of the uncovered part', () => {
    expect(middle).toEqual({ x: 195, y: 264 });
    const at = toScreen({ lat: 40.75, lon: -73.98 }, view, middle);
    expect(at.x).toBeCloseTo(195, 6);
    expect(at.y).toBeCloseTo(264, 6);
  });

  it('keeps north up and east right', () => {
    const at = toScreen({ lat: 40.76, lon: -73.97 }, view, middle);
    expect(at.x).toBeGreaterThan(195);
    expect(at.y).toBeLessThan(264);
  });

  it('turns a spot on the screen into a place and back', () => {
    const ground = toGround(20, 700, view, middle);
    const at = toScreen(ground, view, middle);
    expect(at.x).toBeCloseTo(20, 5);
    expect(at.y).toBeCloseTo(700, 5);
  });

  it('copes with a sheet that covers everything', () => {
    const covered = middleOf(390, 844, { top: 72, right: 0, bottom: 844, left: 0 });
    expect(covered.y).toBe(72);
  });
});

describe('groups', () => {
  // A row of places 100 meters apart, and one far away.
  const row = Array.from({ length: 6 }, (_, i) => pin(`p${i}`, 40.75, -73.98 + i * 0.0012));
  const far = pin('far', 40.6, -74.1);

  it('puts neighbors together far out and leaves a place on its own alone', () => {
    const groups = groupPins([...row, far], 11);
    expect(groups.map((group) => group.pins.length).sort()).toEqual([1, 6]);
  });

  it('loses nobody at any zoom', () => {
    for (let zoom = 8; zoom < 19; zoom++) {
      const ids = groupPins([...row, far], zoom).flatMap((group) => group.pins.map(({ id }) => id));
      expect(ids.sort()).toEqual(['far', 'p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    }
  });

  it('shows every place by itself close in', () => {
    expect(groupPins([...row, far], GROUP.until + 1)).toHaveLength(7);
  });

  it('does not change while you drag or zoom less than a step', () => {
    expect(groupPins(row, 12.1)).toEqual(groupPins(row, 12.9));
  });
});

describe('small parts', () => {
  const measure = (text: string) => text.length * 10;

  it('breaks long names into lines', () => {
    expect(wrap('Coleman Playground', 120, measure)).toEqual(['Coleman', 'Playground']);
    expect(wrap('Bryant Park', 120, measure)).toEqual(['Bryant Park']);
    expect(wrap('Antidisestablishmentarianism', 50, measure)).toEqual(['Antidisestablishmentarianism']);
    expect(wrap('', 50, measure)).toEqual([]);
  });

  it('makes the lines about the same length', () => {
    expect(wrap('Bryant Park at 40th St', 180, measure)).toEqual(['Bryant Park', 'at 40th St']);
    expect(wrap('Jackson Heights Library, QPL', 180, measure)).toEqual(['Jackson Heights', 'Library, QPL']);
  });

  it('notices when pins did not change', () => {
    const pins = [pin('a', 40.7, -74), pin('b', 40.8, -73.9, 'closed')];
    expect(samePins(pins, structuredClone(pins))).toBe(true);
    expect(samePins(pins, [pins[0] as MapPin, pin('b', 40.8, -73.9, 'open')])).toBe(false);
    expect(samePins(pins, [pins[0] as MapPin])).toBe(false);
  });

  it('lets the address choose the map only when the app has no wish of its own', () => {
    expect(modeFrom('auto', '?map=lite')).toBe('lite');
    expect(modeFrom('auto', '?near=1&map=off')).toBe('off');
    expect(modeFrom('auto', '?map=nonsense')).toBe('auto');
    expect(modeFrom('auto', '')).toBe('auto');
    expect(modeFrom('flat', '?map=3d')).toBe('flat');
  });
});
