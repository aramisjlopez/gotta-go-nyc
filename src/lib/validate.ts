/**
 * Is this really a list of places?
 *
 * The list can come from our own site, from the copy kept on the phone, or from the open data feed. A wrong or broken file
 * would send people to locked doors, so every copy goes through here before the app believes it.
 */
import type { Access, Borough, Day, Hours, Place, PlaceKind, PlacesFile, Span, Status } from './types.ts';

const KINDS: PlaceKind[] = ['park', 'library', 'plaza', 'transit', 'civic', 'store', 'kiosk'];
const ACCESS: Access[] = ['walk-in', 'ask', 'phone', 'bag-check', 'fare'];
const STATUS: Status[] = ['open', 'closed', 'winter', 'gone'];
const BOROUGHS: Borough[] = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];

/** The five boroughs with a little room around them. */
const BOX = { west: -74.27, south: 40.48, east: -73.69, north: 40.93 };

/** More broken rows than this and the file is not to be trusted at all. */
const MOST_BROKEN = 0.05;

type Unknown = Record<string, unknown>;

const isObject = (value: unknown): value is Unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const oneOf = <T>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);

const isSpan = (value: unknown): value is Span =>
  Array.isArray(value) && value.length === 2 && value.every((end) => typeof end === 'number' && Number.isFinite(end));
const isDay = (value: unknown): value is Day => value === null || (Array.isArray(value) && value.every(isSpan));
const isWeek = (value: unknown): boolean => Array.isArray(value) && value.length === 7 && value.every(isDay);

function isHours(value: unknown): value is Hours {
  if (!isObject(value) || !isWeek(value.week)) return false;
  if (value.seasons !== undefined) {
    if (!Array.isArray(value.seasons)) return false;
    if (!value.seasons.every((s) => isObject(s) && isText(s.from) && isText(s.to) && isWeek(s.week))) return false;
  }
  if (value.dates !== undefined) {
    if (!isObject(value.dates)) return false;
    if (!Object.values(value.dates).every((day) => Array.isArray(day) && day.every(isSpan))) return false;
  }
  return true;
}

/** A link that opens a web page and nothing else. */
export function safeUrl(value: unknown): string | undefined {
  return isText(value) && /^https?:\/\//i.test(value) ? value : undefined;
}

/** The place with anything unusable taken out, or `null` when it can't be shown at all. */
export function checkPlace(value: unknown): Place | null {
  if (!isObject(value)) return null;
  const { id, name, kind, lat, lon, borough, access, status, hours } = value;
  if (!isText(id) || !/^[a-z0-9][a-z0-9-]*$/.test(id) || !isText(name)) return null;
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (!(lat > BOX.south && lat < BOX.north && lon > BOX.west && lon < BOX.east)) return null;
  if (!oneOf(KINDS, kind) || !oneOf(ACCESS, access) || !oneOf(STATUS, status) || !oneOf(BOROUGHS, borough)) return null;
  if (hours !== null && hours !== undefined && !isHours(hours)) return null;

  const place = { ...value } as unknown as Place;
  place.hours = (hours as Hours | null | undefined) ?? null;
  place.hood = isText(value.hood) ? value.hood : borough;
  place.stepFree ??= null;
  place.changing ??= null;
  place.gender ??= null;
  place.period ??= null;
  place.updated = isText(value.updated) ? value.updated : '';
  place.sources = Array.isArray(value.sources)
    ? value.sources
        .filter((source) => isObject(source) && isText(source.id))
        .map((source) => ({ ...source, url: safeUrl(source.url) }))
    : [];
  if (place.url !== undefined && !safeUrl(place.url)) delete place.url;
  if (place.subway !== undefined) {
    const good = Array.isArray(place.subway) && place.subway.every((s) => isText(s?.name) && Array.isArray(s.lines));
    if (!good) delete place.subway;
  }
  return place;
}

/**
 * The file, cleaned, or `null` when it should be ignored. `known` is how many places the list we already have holds: a new
 * one with less than half of that was cut off on the way.
 */
export function checkPlaces(value: unknown, known = 0, now = Date.now()): PlacesFile | null {
  if (!isObject(value) || value.version !== 1 || !isText(value.generated) || !Array.isArray(value.places)) return null;
  const made = Date.parse(value.generated);
  // A date in the future would make every later list look old, so nothing could ever replace this one.
  if (!Number.isFinite(made) || made > now + 26 * 3_600_000) return null;

  const seen = new Set<string>();
  const places: Place[] = [];
  for (const row of value.places) {
    const place = checkPlace(row);
    if (!place || seen.has(place.id)) continue;
    seen.add(place.id);
    places.push(place);
  }
  if (!places.length || places.length < value.places.length * (1 - MOST_BROKEN) || places.length < known / 2)
    return null;
  return {
    version: 1,
    generated: value.generated,
    sources: Array.isArray(value.sources) ? (value.sources as PlacesFile['sources']) : [],
    places,
  };
}
