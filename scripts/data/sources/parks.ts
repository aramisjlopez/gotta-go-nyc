/**
 * What the Parks Department knows about its own restrooms, from six of its open datasets:
 *
 * - the inspection program's restroom list, updated monthly: which ones are closed for the long term and why, and which
 *   have no heat and shut when it freezes;
 * - building outlines, which say what each building is called and where exactly it stands;
 * - park names and cross streets;
 * - inspections, two or three a year for each park;
 * - supervisors' visits, several a month for each park. They are the freshest sign of a locked door there is.
 */
import type { Borough } from '../../../src/lib/types.ts';
import type { Audit, Draft } from '../lib/draft.ts';
import { dataset } from '../lib/fetch.ts';
import { centroid, type MultiPolygon, meters, type Point, round5 } from '../lib/geo.ts';
import { addDays, bare, daysBetween, latest, longDate, slug, tidyAddress, tidyName } from '../lib/text.ts';

export const PARKS_URL = 'https://data.cityofnewyork.us/d/9byw-znpj';

interface RestroomRow {
  prop_id: string;
  cs_id: string;
  long_term_closure?: string;
  reason_closed?: string;
  winterized?: string;
  reason_winterized?: string;
}

interface StructureRow {
  description?: string;
  location?: string;
  omppropid?: string;
  system?: string;
  borough?: string;
  featurestatus?: string;
  multipolygon?: MultiPolygon;
}

interface SiteRow {
  prop_id: string;
  site_name?: string;
  prop_name?: string;
  site_location?: string;
}

export interface Building extends Point {
  description: string;
  location?: string;
  /** Property numbers it may be filed under. */
  props: string[];
  /** Its longer side, in meters. */
  size: number;
  removed: boolean;
}

export interface Visit {
  day: string;
  state: 'open' | 'shut' | 'mixed';
}

export interface ParkRestroom {
  prop: string;
  name: string;
  crossStreets?: string;
  closed?: string;
  winterized?: string;
  visits: Visit[];
  inspection?: { date: string; pass: boolean };
}

export interface Parks {
  restrooms: Map<string, ParkRestroom>;
  buildings: Building[];
  /** Cross streets by property number, for parks whose restroom has no inspection record. */
  crossStreets: Map<string, string>;
  updated: string;
  /** The day of the newest supervisor visit in the data. */
  visitsUntil: string;
}

/** How far back a supervisor's visit still says something about today. */
const VISIT_WINDOW = 120;

export async function loadParks(today: string): Promise<Parks> {
  const since = addDays(today, -VISIT_WINDOW);
  const twoYears = addDays(today, -730);
  const [restrooms, structures, sites, inspections, visits] = await Promise.all([
    dataset<RestroomRow>('data.cityofnewyork.us', '9byw-znpj'),
    dataset<StructureRow>('data.cityofnewyork.us', 'n8q6-i44s', { $where: 'public_restroom=true' }),
    dataset<SiteRow>('data.cityofnewyork.us', 'buk3-3qpr', { $select: 'prop_id,site_name,prop_name,site_location' }),
    dataset<{ inspection_id: string; prop_id: string; date: string }>('data.cityofnewyork.us', 'yg3y-7juh', {
      $select: 'inspection_id,prop_id,date',
      $where: `date >= '${twoYears}'`,
    }),
    dataset<{ inspection_id: string; omppropid: string; inspection_date: string }>(
      'data.cityofnewyork.us',
      'uwim-9338',
      {
        $select: 'inspection_id,omppropid,inspection_date',
        $where: `inspection_date >= '${since}'`,
      },
    ),
  ]);
  const smallest = (ids: { inspection_id: string }[]) =>
    ids.reduce((min, r) => Math.min(min, Number(r.inspection_id)), 1e12);
  const [conditions, findings] = await Promise.all([
    dataset<{ inspectionid: string; cs_overall_condition?: string }>('data.cityofnewyork.us', 'mp8v-wjtf', {
      $select: 'inspectionid,cs_overall_condition',
      $where: `inspectionid >= '${smallest(inspections.rows)}'`,
    }),
    dataset<{ inspection_id: string; results?: string; findings?: string; n: string }>(
      'data.cityofnewyork.us',
      'wag2-kf63',
      {
        $select: 'inspection_id,results,findings,count(*) as n',
        $where: `feature_category='Comfort Station' AND inspection_id >= ${smallest(visits.rows)}`,
        $group: 'inspection_id,results,findings',
      },
    ),
  ]);

  const site = new Map(sites.rows.map((s) => [s.prop_id, s]));
  const inspected = lastInspections(inspections.rows, conditions.rows);
  const seen = readVisits(visits.rows, findings.rows);
  const out = new Map<string, ParkRestroom>();
  for (const row of restrooms.rows) {
    const about = site.get(row.prop_id);
    const inspection = inspected.get(row.prop_id);
    const crossStreets = about?.site_location;
    const winterized = row.winterized && (row.reason_winterized ?? 'Seasonal');
    // A few parks have two restrooms under one number. The records cannot tell them apart, so they share one entry,
    // closed only when both are.
    const twin = out.get(row.prop_id);
    if (twin) {
      if (!row.long_term_closure) delete twin.closed;
      continue;
    }
    out.set(row.prop_id, {
      prop: row.prop_id,
      name: tidyName(about?.site_name ?? about?.prop_name ?? row.prop_id),
      ...(crossStreets && { crossStreets }),
      ...(row.long_term_closure && { closed: row.reason_closed ?? 'Other' }),
      ...(winterized && { winterized }),
      visits: seen.get(row.prop_id) ?? [],
      ...(inspection && { inspection }),
    });
  }
  return {
    restrooms: out,
    buildings: structures.rows.flatMap(toBuilding),
    crossStreets: new Map(sites.rows.flatMap((s) => (s.site_location ? [[s.prop_id, s.site_location]] : []))),
    updated: restrooms.updated,
    visitsUntil: latest(visits.rows.map((r) => r.inspection_date)).slice(0, 10),
  };
}

function toBuilding(row: StructureRow): Building[] {
  if (!row.multipolygon) return [];
  const system = row.system?.split('-BLG')[0];
  return [
    {
      ...centroid(row.multipolygon),
      description: row.description ?? '',
      ...(row.location && { location: row.location }),
      props: [row.omppropid, system].filter((p): p is string => !!p),
      size: longSide(row.multipolygon),
      removed: row.featurestatus === 'Removed' || row.featurestatus === 'Archived',
    },
  ];
}

function longSide(shape: MultiPolygon): number {
  const points = shape.coordinates.flatMap(([outer]) => outer ?? []);
  const lons = points.map(([lon]) => lon);
  const lats = points.map(([, lat]) => lat);
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  return Math.max(
    meters({ lat: south, lon: west }, { lat: north, lon: west }),
    meters({ lat: south, lon: west }, { lat: south, lon: east }),
  );
}

function lastInspections(
  inspections: { inspection_id: string; prop_id: string; date: string }[],
  conditions: { inspectionid: string; cs_overall_condition?: string }[],
): Map<string, { date: string; pass: boolean }> {
  const grades = new Map<string, Set<string>>();
  for (const { inspectionid, cs_overall_condition: grade } of conditions) {
    // "A" is acceptable, "U" is not. "N" means the inspector could not rate it.
    if (grade === 'A' || grade === 'U') grades.set(inspectionid, (grades.get(inspectionid) ?? new Set()).add(grade));
  }
  const latest = new Map<string, { date: string; pass: boolean }>();
  for (const { inspection_id, prop_id, date } of inspections) {
    const grade = grades.get(inspection_id);
    const day = date.slice(0, 10);
    // Two restrooms with different grades: nobody can say which is which.
    if (grade?.size !== 1 || (latest.get(prop_id)?.date ?? '') >= day) continue;
    latest.set(prop_id, { date: day, pass: grade.has('A') });
  }
  return latest;
}

/** A visit where nothing in the restroom could be rated is a visit to a locked door. */
export function readVisits(
  visits: { inspection_id: string; omppropid: string; inspection_date: string }[],
  findings: { inspection_id: string; results?: string; findings?: string; n: string }[],
): Map<string, Visit[]> {
  const tally = new Map<string, { rated: number; shut: number }>();
  for (const row of findings) {
    const t = tally.get(row.inspection_id) ?? { rated: 0, shut: 0 };
    const shut = row.results === 'N' || row.results === 'N/A' || /Not Available|N\/A/i.test(row.findings ?? '');
    t[shut ? 'shut' : 'rated'] += Number(row.n);
    tally.set(row.inspection_id, t);
  }
  const byPark = new Map<string, Visit[]>();
  for (const visit of visits) {
    const t = tally.get(visit.inspection_id);
    if (!t) continue;
    const list = byPark.get(visit.omppropid) ?? [];
    list.push({
      day: visit.inspection_date.slice(0, 10),
      state: t.rated === 0 ? 'shut' : t.shut === 0 ? 'open' : 'mixed',
    });
    byPark.set(visit.omppropid, list);
  }
  for (const list of byPark.values()) list.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return byPark;
}

const CLOSED_FOR: Record<string, string> = {
  Capital: 'Closed for construction',
  Construction: 'Closed for construction',
  Repairs: 'Closed for repairs',
  'No Power': 'Closed: no power',
  'DEP/Sewer': 'Closed for sewer work',
};

/** Rinks and tennis bubbles work the other way around: they open for the winter. */
const OPENS_FOR_WINTER = /\b(Ice|Rinks?|Indoor Tennis)\b/i;

/** The months when a restroom without heat can freeze. */
export const isCold = (day: string) => day.slice(5) >= '11-01' || day.slice(5) <= '04-15';

export interface Verdict {
  status: Draft['status'];
  statusNote?: string;
  /** For the audit: which rule decided. */
  because: string;
}

/**
 * Whether a park restroom is open, from four records that do not always agree.
 *
 * The rules lean one way on purpose: sending someone in a hurry to a locked door is worse than not mentioning a door
 * that turns out to be open. When a listed closure is contradicted by a recent visit, the place stays closed and the
 * note says what the visit found.
 */
export function parkVerdict(input: {
  city: { open: boolean; note?: string; seasonal: boolean };
  park?: Pick<ParkRestroom, 'closed' | 'winterized' | 'visits'>;
  today: string;
}): Verdict {
  const { city, park, today } = input;
  const visits = (park?.visits ?? []).filter((v) => daysBetween(v.day, today) <= 60);
  const last = visits.at(-1);
  const recently = last && daysBetween(last.day, today) <= 45;
  const contradicted =
    recently && last.state !== 'shut'
      ? `. A park supervisor could use it on ${longDate(last.day)}, so it may be back`
      : '';

  if (park?.closed === 'Permanently Closed') {
    if (city.open && contradicted) {
      return {
        status: 'closed',
        statusNote: `Listed as closed for good${contradicted}`,
        because: 'closed for good, but seen open',
      };
    }
    return { status: 'gone', statusNote: 'Closed for good', because: 'closed for good' };
  }
  if (park?.closed) {
    return {
      status: 'closed',
      statusNote: (CLOSED_FOR[park.closed] ?? 'Closed for the long term') + contradicted,
      because: city.open ? 'closed long term, city list says open' : 'closed long term',
    };
  }
  if (!city.open) {
    return { status: 'closed', statusNote: (city.note ?? 'Closed') + contradicted, because: 'city list says closed' };
  }

  // How many visits in a row, up to the latest, found the door locked.
  let locked = 0;
  while (locked < visits.length && visits.at(-1 - locked)?.state === 'shut') locked++;

  if (isCold(today) && (park?.winterized || city.seasonal)) {
    if (last && last.state !== 'shut') {
      return {
        status: 'open',
        statusNote: `Shuts when it gets too cold. A park supervisor found it open on ${longDate(last.day)}`,
        because: 'can shut in winter, seen open',
      };
    }
    if (last) {
      return {
        status: 'winter',
        statusNote: `Probably shut for the winter. A park supervisor found it locked on ${longDate(last.day)}`,
        because: 'shut for the winter, seen locked',
      };
    }
    const why = /heat|gas/i.test(park?.winterized ?? '') ? '. It has no heat' : '. The city lists it as seasonal';
    return {
      status: 'winter',
      statusNote: `Probably shut for the winter${why}`,
      because: 'shut for the winter, no recent visit',
    };
  }
  if (last && recently && locked >= 2) {
    return {
      status: 'closed',
      statusNote: `Listed as open, but park supervisors found it locked ${locked} times in a row, last on ${longDate(last.day)}`,
      because: 'listed as open, found locked again and again',
    };
  }
  if (last && locked === 1 && daysBetween(last.day, today) <= 30) {
    return {
      status: 'open',
      statusNote: `A park supervisor found it locked on ${longDate(last.day)}`,
      because: 'listed as open, found locked once',
    };
  }
  return { status: 'open', because: 'open' };
}

/** Building descriptions that end in "Public Restroom" are named after the park; the others name the building. */
export function buildingName(description: string): string {
  return description
    .replace(/^FMCP-/, '')
    .replace(/[ -]*\b(Seasonal )?(Public )?Restrooms?\b( Trailer)?/gi, '')
    .replace(/-Building$/i, '')
    .replace(/[ -]+$/, '')
    .trim();
}

export const sameName = (a: string, b: string) => {
  const x = bare(a);
  const y = bare(b);
  return x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x));
};

const LETTER: Record<Borough, string> = {
  Manhattan: 'M',
  Brooklyn: 'B',
  Queens: 'Q',
  Bronx: 'X',
  'Staten Island': 'R',
};

/** The building a pin is on, or next to. */
export function buildingAt(point: Point, raw: string, parks: Parks): { building: Building; away: number } | undefined {
  const near = parks.buildings
    .filter((b) => !b.removed)
    .map((building) => ({ building, away: meters(point, building) }))
    .filter((b) => b.away <= Math.max(60, b.building.size / 2))
    .sort((a, b) => a.away - b.away);
  // Side by side, the one with the right name wins, unless the other is much closer.
  return near.find((b) => sameName(b.building.description, raw) && b.away <= (near[0]?.away ?? 0) + 40) ?? near[0];
}

/** "Silent Spring Playground" and "Silent Springs Playground" are one place. */
const plain = (name: string) => slug(tidyName(name)).replace(/s(?=-playground$)/, '');

/** Corrects one park row in place: its pin, its address, its last inspection, and whether it is open. */
export function applyPark(
  draft: Draft,
  building: { building: Building; away: number } | undefined,
  borough: Borough,
  parks: Parks,
  today: string,
  audit: Audit,
): void {
  const raw = draft.raw ?? draft.name;
  if (building) {
    const { building: b, away } = building;
    // In a large building the middle is not the door, so the city's pin stays.
    if (b.size <= 60 && away > 3) {
      if (away > 25) audit.note('pins: moved to the building', `${draft.name} (${Math.round(away)} m)`);
      draft.lat = round5(b.lat);
      draft.lon = round5(b.lon);
    }
  }
  const prop =
    building?.building.props.find((p) => parks.restrooms.has(p)) ??
    [...parks.restrooms.values()].find((r) => r.prop.startsWith(LETTER[borough]) && plain(r.name) === plain(raw))?.prop;
  const park = prop ? parks.restrooms.get(prop) : undefined;
  if (prop) draft.prop = prop;
  else audit.note('parks: no inspection record found', draft.name);

  const streets = tidyAddress(
    park?.crossStreets ?? building?.building.props.map((p) => parks.crossStreets.get(p)).find(Boolean),
  );
  if (streets && streets.length <= 75) draft.address = streets;

  if (park?.inspection) draft.inspection = park.inspection;
  if (park) draft.sources.push({ id: 'nyc-parks', url: PARKS_URL, checked: parks.updated });

  const forWinter = !!draft.seasonal && OPENS_FOR_WINTER.test(raw);
  // Hours given for every month mean it is only the hours that change with the season.
  const seasonal = !!draft.seasonal && !forWinter && !draft.hours?.seasons;
  const verdict: Verdict = forWinter
    ? isCold(today)
      ? { status: 'open', statusNote: 'Open in the cold months only', because: 'open for the winter only' }
      : { status: 'closed', statusNote: 'Opens again when it gets cold', because: 'open for the winter only' }
    : parkVerdict({
        city: { open: draft.status === 'open', seasonal, ...(draft.statusNote && { note: draft.statusNote }) },
        ...(park && { park }),
        today,
      });
  audit.note(`parks: ${verdict.because}`, draft.name);
  draft.status = verdict.status;
  if (verdict.statusNote) draft.statusNote = verdict.statusNote;
  else delete draft.statusNote;
}
