/** Subway stations: the ones near each place, and the ones with a restroom inside. */
import type { Hours, Place } from '../../../src/lib/types.ts';
import type { Draft } from '../lib/draft.ts';
import { dataset } from '../lib/fetch.ts';
import { meters, type Point, round5 } from '../lib/geo.ts';
import { slug } from '../lib/text.ts';

export const MTA_URL = 'https://data.ny.gov/d/6yjv-fk7g';

type SubwayStop = NonNullable<Place['subway']>[number];

interface StationRow {
  complex_id: string;
  stop_name: string;
  daytime_routes: string;
  gtfs_latitude: string;
  gtfs_longitude: string;
}

interface AmenityRow {
  station_mrn: string;
  station_name: string;
  lines: string;
  latitude: string;
  longitude: string;
}

interface Stop extends Point {
  name: string;
  complex: string;
}

export interface Stations {
  near(point: Point): SubwayStop[];
}

const LINE_ORDER = '1234567ABCDEFGJZLMNQRWS';

/** "S" for the shuttles, "SIR" for the Staten Island Railway, each line once, in the order the map lists them. */
function tidyLines(routes: Iterable<string>): string[] {
  const lines = new Set([...routes].flatMap((r) => r.split(/[ ,]+/)).filter(Boolean));
  return [...lines].sort((a, b) => LINE_ORDER.indexOf(a) - LINE_ORDER.indexOf(b));
}

const tidyStation = (name: string) => name.replace(/\s+/g, ' ').trim();

/**
 * Walking is longer than a straight line. On a street grid the detour averages about 4/π, or 1.27 times, so that is
 * the factor. It is an estimate, which is why the app only ever shows it rounded.
 */
const DETOUR = 1.27;
const FAR = 2600;

export async function loadStations(): Promise<Stations> {
  const { rows } = await dataset<StationRow>('data.ny.gov', '39hk-dx4f', {
    $select: 'complex_id,stop_name,daytime_routes,gtfs_latitude,gtfs_longitude',
  });
  const lines = new Map<string, string[]>();
  for (const row of rows) lines.set(row.complex_id, [...(lines.get(row.complex_id) ?? []), row.daytime_routes]);
  const stops: Stop[] = rows.map((r) => ({
    name: tidyStation(r.stop_name),
    complex: r.complex_id,
    lat: Number(r.gtfs_latitude),
    lon: Number(r.gtfs_longitude),
  }));
  return {
    near(point) {
      const walks = stops
        .map((stop) => ({ stop, walk: Math.round((meters(point, stop) * DETOUR) / 10) * 10 }))
        .sort((a, b) => a.walk - b.walk || (a.stop.name < b.stop.name ? -1 : 1));
      const first = walks[0];
      if (!first || first.walk > FAR) return [];
      const second = walks.find((w) => w.stop.complex !== first.stop.complex);
      const chosen =
        second && second.walk <= Math.max(700, first.walk * 1.5) && second.walk <= 1600 ? [first, second] : [first];
      return chosen.map(({ stop, walk }) => ({
        name: stop.name,
        lines: tidyLines(lines.get(stop.complex) ?? []),
        walk: Math.max(walk, 10),
      }));
    },
  };
}

/** The MTA's posted hours for every restroom inside a station, with an hour for cleaning. */
export const STATION_HOURS: Hours = {
  week: Array.from({ length: 7 }, () => [
    [420, 720],
    [780, 1140],
  ]) as unknown as Hours['week'],
};

/** Names on the MTA's list are run together with slashes. These are what the signs say. */
const STATION_NAMES: Record<string, string> = {
  '027': 'Atlantic Av-Barclays Ctr',
  '073': 'New Utrecht Av/62 St',
  '164': '34 St-Penn Station',
  '170': 'Chambers St-World Trade Center',
  '226': '42 St-Bryant Park',
  '233': 'Delancey St-Essex St',
  '267': 'Jackson Hts-Roosevelt Av',
  '278': 'Jamaica Center-Parsons/Archer',
  '317': 'Times Sq-42 St',
  '342': 'Franklin Av-Medgar Evers College',
  '411': 'Brooklyn Bridge-City Hall',
};

export async function stationDrafts(): Promise<{ drafts: Draft[]; updated: string; rows: number }> {
  const { rows, updated } = await dataset<AmenityRow>('data.ny.gov', '6yjv-fk7g', {
    $where: "amenity_type='PUBLIC_RESTROOM'",
  });
  const stations = new Map<string, AmenityRow>();
  for (const row of rows) if (!stations.has(row.station_mrn)) stations.set(row.station_mrn, row);
  const drafts = [...stations.values()].map((row): Draft => {
    const lines = tidyLines([row.lines]);
    const name = tidyStation(STATION_NAMES[row.station_mrn] ?? row.station_name);
    return {
      keys: [`mta:${row.station_mrn}`],
      id: `subway-${slug(name)}-${lines.join('').toLowerCase()}`,
      raw: row.station_name,
      name: `${name} station (${lines.join(' ')})`,
      kind: 'transit',
      lat: round5(Number(row.latitude)),
      lon: round5(Number(row.longitude)),
      access: 'fare',
      accessNote: 'Inside the turnstiles, so only if you are already in the subway or pay the fare.',
      status: 'open',
      hours: structuredClone(STATION_HOURS),
      stepFree: null,
      changing: null,
      gender: null,
      period: null,
      operator: 'MTA New York City Transit',
      trust: 'official',
      sources: [{ id: 'mta', url: MTA_URL, checked: updated }],
    };
  });
  return { drafts, updated, rows: rows.length };
}
