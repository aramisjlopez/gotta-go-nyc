/**
 * OpenStreetMap: public toilets drawn on the map by volunteers. Used two ways: to check our pins against somebody who
 * stood there, and to find free ones no official list has. The map has no names for most of them, so each one we add
 * was read by a person and is a file in `data/spots/`.
 *
 * The data is under the Open Database License: credit "OpenStreetMap contributors".
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Audit, Draft } from '../lib/draft.ts';
import { meters, type Point } from '../lib/geo.ts';

export const OSM_URL = 'https://www.openstreetmap.org/copyright';
export const OSM_SNAPSHOT = 'data/snapshots/osm-toilets.json';

export interface Mapped extends Point {
  /** `node/123` or `way/123`: its address on openstreetmap.org. */
  id: string;
  /** The last day somebody looked at it or edited it. */
  seen: string;
  tags: Record<string, string>;
}

export interface Osm {
  checked: string;
  toilets: Mapped[];
}

export const loadOsm = (): Osm =>
  existsSync(OSM_SNAPSHOT)
    ? (JSON.parse(readFileSync(OSM_SNAPSHOT, 'utf8')) as Osm)
    : { checked: new Date(0).toISOString().slice(0, 10), toilets: [] };

/** Free for anyone, as far as the map says: not for customers, not paid, and not past airport security. */
export const isFree = ({ tags }: Mapped) =>
  ['yes', 'permissive', 'public'].includes(tags.access ?? '') && tags.fee !== 'yes' && tags.airside !== 'yes';

/** How our pins compare with the map, for the audit. */
export function crossCheck(osm: Osm, drafts: (Draft & Point)[], audit: Audit): void {
  if (osm.toilets.length === 0) return;
  for (const draft of drafts) {
    const away = osm.toilets.reduce((min, t) => Math.min(min, meters(draft, t)), Number.POSITIVE_INFINITY);
    if (away <= 30) audit.note('map: a mapped toilet within 30 m of our pin', draft.name);
    else if (away <= 75) audit.note('map: a mapped toilet within 75 m of our pin', draft.name);
  }
  for (const toilet of osm.toilets.filter(isFree)) {
    const away = drafts.reduce((min, d) => Math.min(min, meters(d, toilet)), Number.POSITIVE_INFINITY);
    if (away > 90) audit.note('map: free toilets we do not list', `${toilet.id} at ${toilet.lat}, ${toilet.lon}`);
  }
}
