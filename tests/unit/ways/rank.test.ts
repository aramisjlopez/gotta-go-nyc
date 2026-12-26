import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matches, rank, walkBetween } from '../../../src/lib/rank.ts';
import { type StreetsFile, setStreets } from '../../../src/lib/streets.ts';
import { type Day, type LatLon, NO_FILTERS, type Place } from '../../../src/lib/types.ts';

const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
const streets = read<StreetsFile>('public/data/streets.json');

/** Distances from OpenStreetMap's walking router, measured once by `scripts/geo/walks.ts`. */
const walks =
  read<{ name: string; from: [number, number]; to: [lat: number, lon: number, meters: number][] }[]>(
    'tests/unit/ways/walks.json',
  );

const spot = (lat: number, lon: number): LatLon => ({ lat, lon });
const every = (day: Day) => [day, day, day, day, day, day, day] as NonNullable<Place['hours']>['week'];
let made = 0;
const place = (at: LatLon, more: Partial<Place> = {}): Place => ({
  id: `p${String(++made).padStart(3, '0')}`,
  name: 'A bathroom',
  kind: 'park',
  borough: 'Manhattan',
  hood: 'Chelsea',
  access: 'walk-in',
  status: 'open',
  hours: { week: every([[0, 1440]]) },
  stepFree: 'yes',
  changing: null,
  gender: null,
  period: null,
  trust: 'official',
  sources: [],
  updated: '2026-12-25',
  ...at,
  ...more,
});

/** 2 PM on a Tuesday in July. */
const afternoon = new Date('2026-07-14T18:00:00Z');

beforeAll(() => setStreets(streets));
afterAll(() => setStreets(null));

describe('how far', () => {
  const errors = (estimate: (from: LatLon, to: LatLon) => number) => {
    const off = walks
      .flatMap(({ from, to }) =>
        to.map(([lat, lon, meters]) => Math.abs(estimate(spot(...from), spot(lat, lon)) / meters - 1)),
      )
      .sort((a, b) => a - b);
    return { median: off[Math.floor(off.length / 2)] as number, p90: off[Math.floor(off.length * 0.9)] as number };
  };

  it('is close to what a walking router says, all over the city', () => {
    const { median, p90 } = errors((from, to) => walkBetween(from, to).meters);
    // A straight line times 1.3 is off by 8.4% in the middle and 24.4% at the 90th percentile. This: 3.2% and 13.5%.
    expect(median).toBeLessThan(0.035);
    expect(p90).toBeLessThan(0.15);
  });

  it('falls back to a rule of thumb until the streets are here', () => {
    setStreets(null);
    const { median } = errors((from, to) => walkBetween(from, to).meters);
    setStreets(streets);
    expect(median).toBeLessThan(0.1);
  });

  it.each([
    ['Williamsburg to East River Park', 40.7207, -73.9628, 40.7225, -73.9727],
    ['Roosevelt Island to the Upper East Side', 40.7614, -73.9501, 40.7643, -73.9563],
    ['Roosevelt Island to Queens', 40.7614, -73.9501, 40.7602, -73.9425],
    ['Long Island City to the United Nations', 40.7465, -73.9577, 40.7497, -73.9672],
    ['Governors Island to the Battery', 40.6926, -74.0148, 40.7019, -74.0148],
    ['Red Hook to Governors Island', 40.6795, -74.0171, 40.6878, -74.0185],
    ['City Island to Orchard Beach', 40.8536, -73.7893, 40.8665, -73.7938],
    ['Bay Ridge to Staten Island', 40.6146, -74.0346, 40.6068, -74.0563],
  ])('%s: water in the way', (_, lat, lon, toLat, toLon) => {
    const walk = walkBetween(spot(lat, lon), spot(toLat, toLon));
    expect(walk.acrossWater).toBe(true);
    expect(walk.minutes).toBeGreaterThanOrEqual(15);
  });

  it.each([
    ['Yankee Stadium to 155th St, over the bridge', 40.8296, -73.9289, 40.8307, -73.9382, 25],
    ['Marble Hill to Inwood', 40.8745, -73.9098, 40.8681, -73.9181, 15],
    ['Over the footbridge to Wards Island', 40.7871, -73.9421, 40.7852, -73.9351, 14],
    ['Greenpoint to Long Island City, over the Pulaski', 40.7362, -73.9525, 40.7426, -73.9522, 18],
    ['Dumbo to the Brooklyn Heights promenade', 40.7033, -73.9881, 40.6963, -73.9975, 22],
  ])('%s: a short walk', (_, lat, lon, toLat, toLon, minutes) => {
    const walk = walkBetween(spot(lat, lon), spot(toLat, toLon));
    expect(walk.acrossWater).toBe(false);
    expect(walk.minutes).toBeLessThanOrEqual(minutes);
  });

  it('is near nothing when they are standing at the door', () => {
    const door = spot(40.7539, -73.9837);
    expect(walkBetween(door, door).meters).toBe(0);
    expect(walkBetween(spot(40.75395, -73.98375), door).meters).toBeLessThan(15);
  });

  it('points the arrow straight at the place', () => {
    const from = spot(40.75, -73.99);
    expect(walkBetween(from, spot(40.76, -73.99)).bearing).toBeCloseTo(0, 1);
    expect(walkBetween(from, spot(40.75, -73.98)).bearing).toBeCloseTo(90, 1);
    expect(walkBetween(from, spot(40.74, -73.99)).bearing).toBeCloseTo(180, 1);
    expect(walkBetween(from, spot(40.75, -74.0)).bearing).toBeCloseTo(270, 1);
  });
});

describe('which one first', () => {
  // On 7th Ave at W 23rd St; places up the avenue, a block is about 80 m.
  const here = spot(40.7443, -73.9957);
  const up = (minutes: number) => spot(here.lat + (minutes * 71.5) / 111_050, here.lon + (minutes * 39.5) / 84_400);
  const order = (places: Place[], at = afternoon) =>
    rank(places, here, NO_FILTERS, at).map((row) => places.indexOf(row.place));

  it('is the shortest walk among open ones', () => {
    expect(order([place(up(9)), place(up(3)), place(up(6))])).toEqual([1, 2, 0]);
  });

  it('is never a closed one while another is open', () => {
    const closed = [
      place(up(1), { hours: { week: every([]) } }),
      place(up(2), { status: 'closed' }),
      place(up(3), { status: 'winter' }),
    ];
    // January: a place marked as shut for the winter counts as closed only while it is cold.
    expect(order([...closed, place(up(20))], new Date('2027-01-12T15:00:00-05:00'))[0]).toBe(3);
  });

  it('skips a place that shuts before they get there, or just after', () => {
    // It is 14:00 (840). Six minutes away and shut at 14:05; three minutes away and shut at 14:06.
    const early = place(up(6), { hours: { week: every([[480, 845]]) } });
    const tight = place(up(3), { hours: { week: every([[480, 846]]) } });
    const fine = place(up(9), { hours: { week: every([[480, 1200]]) } });
    expect(order([early, tight, fine])).toEqual([2, 1, 0]);
  });

  it('counts a place that opens while they walk', () => {
    const opening = place(up(5), { hours: { week: every([[843, 1200]]) } });
    expect(order([place(up(8)), opening])).toEqual([1, 0]);
  });

  it('puts a sure thing ahead of a maybe that is only a little closer', () => {
    const unknown = (minutes: number) => place(up(minutes), { hours: null });
    expect(order([unknown(3), place(up(9))])).toEqual([1, 0]);
    expect(order([unknown(3), place(up(17))])).toEqual([0, 1]);
  });

  it('sinks the other side of the river below everything on this side', () => {
    const waterfront = spot(40.7207, -73.9628);
    const across = place(spot(40.7225, -73.9727));
    const inland = place(spot(40.7098, -73.9505));
    const [first, second] = rank([across, inland], waterfront, NO_FILTERS, afternoon);
    expect(first?.place).toBe(inland);
    expect(second?.walk.acrossWater).toBe(true);
  });

  it('keeps the same order for the same question', () => {
    const twins = [place(up(4)), place(up(4)), place(up(4))];
    expect(order(twins)).toEqual(order(twins));
    expect(order(twins)).toEqual([0, 1, 2]);
  });
});

describe('matches', () => {
  const at = spot(40.7443, -73.9957);
  it('leaves out what is gone, and what is behind the turnstiles unless asked for', () => {
    expect(matches(place(at, { status: 'gone' }), NO_FILTERS)).toBe(false);
    expect(matches(place(at, { access: 'fare' }), NO_FILTERS)).toBe(false);
    expect(matches(place(at, { access: 'fare' }), { ...NO_FILTERS, insideFare: true })).toBe(true);
  });
  it('only says yes to what is known', () => {
    expect(matches(place(at, { stepFree: null }), { ...NO_FILTERS, stepFree: true })).toBe(false);
    expect(matches(place(at, { stepFree: 'partly' }), { ...NO_FILTERS, stepFree: true })).toBe(false);
    expect(matches(place(at, { changing: 'womens' }), { ...NO_FILTERS, changing: true })).toBe(true);
    expect(matches(place(at, { gender: 'both' }), { ...NO_FILTERS, allGender: true })).toBe(true);
    expect(matches(place(at, { period: null }), { ...NO_FILTERS, period: true })).toBe(false);
    expect(matches(place(at, { kind: 'store' }), { ...NO_FILTERS, kinds: ['library'] })).toBe(false);
  });
  it('open now means open now', () => {
    const open = { ...NO_FILTERS, openNow: true };
    expect(matches(place(at), open, afternoon)).toBe(true);
    expect(matches(place(at, { hours: null }), open, afternoon)).toBe(false);
    expect(matches(place(at, { hours: { week: every([[900, 1200]]) } }), open, afternoon)).toBe(false);
  });
});

it('ranks the whole city fast enough to do it on every step', () => {
  const all = read<{ places: Place[] }>('public/data/places.json').places;
  // Opening hours are someone else's clock; this times the walking.
  const places = all.map((one) => ({ ...one, hours: null, status: 'open' as const }));
  const spots = walks.slice(0, 60).map(({ from }) => spot(...from));
  for (const from of spots) rank(places, from, NO_FILTERS, afternoon);
  const times = spots
    .map(({ lat, lon }) => {
      const start = performance.now();
      rank(places, spot(lat + 1e-6, lon), NO_FILTERS, afternoon);
      return performance.now() - start;
    })
    .sort((a, b) => a - b);
  // About 1.5 ms on a laptop; a busy test machine gets some room.
  expect(times[30]).toBeLessThan(12);
});
