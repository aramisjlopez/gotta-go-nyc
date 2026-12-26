import { openNow } from './hours.ts';
import type { Filters, LatLon, Place, Ranked, Walk } from './types.ts';

const EARTH = 6_371_000;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Stand-in: straight line times 1.3. The real one knows the street grid and the rivers. */
export function walkBetween(from: LatLon, to: LatLon): Walk {
  const dLat = rad(to.lat - from.lat);
  const dLon = rad(to.lon - from.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLon / 2) ** 2;
  const meters = 2 * EARTH * Math.asin(Math.sqrt(h)) * 1.3;
  const y = Math.sin(dLon) * Math.cos(rad(to.lat));
  const x =
    Math.cos(rad(from.lat)) * Math.sin(rad(to.lat)) - Math.sin(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.cos(dLon);
  return {
    meters,
    minutes: Math.max(1, Math.round(meters / 80)),
    bearing: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
    acrossWater: false,
  };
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
    const { state } = openNow(place, at);
    if (state !== 'open' && state !== 'closing' && state !== 'maybe') return false;
  }
  return true;
}

/** Best first. */
export function rank(places: Place[], from: LatLon, filters: Filters, at: Date = new Date()): Ranked[] {
  return places
    .filter((place) => matches(place, filters, at))
    .map((place) => ({ place, open: openNow(place, at), walk: walkBetween(from, place) }))
    .sort((a, b) => a.walk.meters - b.walk.meters);
}
