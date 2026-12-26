import { openNow } from './hours.ts';
import { type Reach, reachFrom } from './streets.ts';
import type { Filters, LatLon, OpenNow, Place, Ranked, Walk } from './types.ts';

/**
 * Which bathroom is really the nearest. The rule, in one sentence: the shortest walk to a door that will be open when
 * you get there, and a door that might be shut has to be ten minutes closer to come first.
 */

/**
 * Meters a minute. The city measured 78 on its sidewalks (Pedestrian Level of Service Study, 2006); someone in a hurry
 * walks faster and still waits at the corners.
 */
const PACE = 80;
/** Minutes. What not knowing whether a door is open is worth. */
const DOUBT = 10;
/** Minutes. Enough to get in and out before they lock up. */
const NEEDED = 5;
/** Minutes. Nobody walks longer than this, so there is no telling what is open at the end of it. */
const WALKABLE = 120;
/** Meters. This close, the way there is not along a street. */
const HERE = 80;
/** How much longer a walk is than the straight line, as a rule of thumb: the middle of 3,700 walks measured. */
const DETOUR = 1.3;

const M_LAT = 111_050;
const M_LON = 84_400;

/** Search the streets this far out, and farther only when that leaves too little. */
const NEAR = 2_000;
const FARTHER = [3_500, 6_000];
/** Good places on the list that should have a real distance, not a guess. */
const PLENTY = 8;

function walk(from: LatLon, to: LatLon, reach: Reach | null, limit: number): Walk {
  const north = (to.lat - from.lat) * M_LAT;
  const east = (to.lon - from.lon) * M_LON;
  const straight = Math.hypot(north, east);
  let meters = straight * DETOUR;
  let acrossWater = false;
  if (reach && straight > HERE) {
    if (reach.limit < limit) reach.look(limit);
    const way = reach.to(to);
    if (way) {
      meters = Math.max(straight, way.meters);
      acrossWater = way.water && meters > straight * 1.8 && meters > straight + 500;
    } else if (meters < reach.limit) {
      // Close by, and still not reached: an island, or a very long way around.
      meters = reach.limit;
      acrossWater = true;
    }
  }
  return {
    meters,
    minutes: Math.max(1, Math.round(meters / PACE)),
    bearing: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360,
    acrossWater,
  };
}

/** The walk between two spots, along the real streets once `loadStreets` has them. */
export function walkBetween(from: LatLon, to: LatLon): Walk {
  const reach = reachFrom(from);
  const straight = Math.hypot((to.lat - from.lat) * M_LAT, (to.lon - from.lon) * M_LON);
  let result = walk(from, to, reach, Math.max(NEAR, straight * 1.6));
  for (const limit of FARTHER) {
    if (reach && result.meters >= reach.limit && reach.limit < limit) result = walk(from, to, reach, limit);
  }
  return result;
}

/** Working out opening hours takes longer than everything else here, and the answer holds for a minute. */
let known = new WeakMap<Place, OpenNow>();
let knownFor = Number.NaN;

function open(place: Place, at: Date): OpenNow {
  const minute = Math.floor(at.getTime() / 60_000);
  if (minute !== knownFor) {
    known = new WeakMap();
    knownFor = minute;
  }
  let state = known.get(place);
  if (!state) {
    state = openNow(place, at);
    known.set(place, state);
  }
  return state;
}

export function matches(place: Place, filters: Filters, at: Date = new Date()): boolean {
  if (place.status === 'gone') return false;
  if (place.access === 'fare' && !filters.insideFare) return false;
  if (filters.kinds && !filters.kinds.includes(place.kind)) return false;
  if (filters.stepFree && place.stepFree !== 'yes') return false;
  if (filters.changing && (place.changing === null || place.changing === 'no')) return false;
  if (filters.allGender && place.gender !== 'all-gender' && place.gender !== 'both') return false;
  if (filters.period && !place.period) return false;
  if (filters.openNow) {
    const { state } = open(place, at);
    if (state !== 'open' && state !== 'closing' && state !== 'maybe') return false;
  }
  return true;
}

/** Will the door be open when they get there? 0: yes. 1: perhaps. 2: no. */
function doubt(place: Place, now: OpenNow, meters: number, at: Date): 0 | 1 | 2 {
  const arrive = at.getTime() + Math.min(meters / PACE, WALKABLE) * 60_000;
  let { state, closesAt } = now;
  // Something changes on the way: look again for the moment they arrive.
  if ((closesAt !== undefined && closesAt <= arrive) || (now.opensAt !== undefined && now.opensAt <= arrive)) {
    ({ state, closesAt } = openNow(place, new Date(arrive)));
  }
  if (state === 'closed') return 2;
  if (state === 'unknown' || state === 'maybe') return 1;
  return closesAt !== undefined && closesAt - arrive < NEEDED * 60_000 ? 1 : 0;
}

/** Best first. */
export function rank(places: Place[], from: LatLon, filters: Filters, at: Date = new Date()): Ranked[] {
  const reach = reachFrom(from);
  const rows: { result: Ranked; doubt: 0 | 1 | 2; cost: number }[] = [];
  for (const place of places) {
    if (matches(place, filters, at)) {
      rows.push({ result: { place, open: open(place, at), walk: walk(from, place, reach, NEAR) }, doubt: 0, cost: 0 });
    }
  }
  const judge = () => {
    let good = 0;
    for (const row of rows) {
      const { place, open: now, walk: way } = row.result;
      row.doubt = doubt(place, now, way.meters, at);
      row.cost = way.meters / PACE + row.doubt * DOUBT;
      if (row.doubt === 0 && reach && way.meters < reach.limit) good++;
    }
    return good;
  };
  let good = judge();
  for (const limit of FARTHER) {
    if (!reach || good >= PLENTY) break;
    for (const row of rows) row.result.walk = walk(from, row.result.place, reach, limit);
    good = judge();
  }
  return rows
    .sort(
      (a, b) =>
        Number(a.doubt === 2) - Number(b.doubt === 2) ||
        a.cost - b.cost ||
        (a.result.place.id < b.result.place.id ? -1 : 1),
    )
    .map(({ result }) => result);
}

export { loadStreets } from './streets.ts';
