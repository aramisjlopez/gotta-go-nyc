/**
 * Builds `public/data/places.*` from every source. Run it with `npm run data`.
 *
 *   npm run data                  build, fetching only what is not in `.cache/` yet
 *   npm run data -- --refresh     fetch everything again first
 *   npm run data -- --dry-run     build and compare, write nothing
 *   npm run data -- --accept      write even if a lot changed (after you looked at why)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Place, PlacesFile } from '../../src/lib/types.ts';
import { writeAudit } from './audit.ts';
import { applyFix, fixChanges, readCommunity, spotDraft } from './lib/community.ts';
import { Audit, type Draft, groupBy } from './lib/draft.ts';
import { SourceError, settings } from './lib/fetch.ts';
import { meters } from './lib/geo.ts';
import { inOrder, placesCsv, placesGeoJson, placesJson } from './lib/output.ts';
import { assignIds, REGISTRY, readRegistry, registryText } from './lib/registry.ts';
import { daysBetween, latest, slug, tidyAddress, tidyName, todayInNewYork } from './lib/text.ts';
import { FIND, NAMES } from './names.ts';
import { CITY_URL, cityDrafts, loadCity } from './sources/city.ts';
import { loadHoods } from './sources/hoods.ts';
import {
  ANNOUNCED,
  applyLibrary,
  BRANCHES,
  type BrooklynAnswer,
  loadLibraries,
  SNAPSHOT,
  snapshotIsOld,
} from './sources/libraries.ts';
import { crossCheck, loadOsm, OSM_URL } from './sources/osm.ts';
import { applyPark, buildingAt, loadParks, PARKS_URL } from './sources/parks.ts';
import { loadStations, MTA_URL, stationDrafts } from './sources/transit.ts';

const OUT = 'public/data';
const COUNTS = 'data/snapshots/source-counts.json';

type Located = Draft & Pick<Place, 'borough' | 'hood'>;

/** What a place is called, from the city's name and the building its pin is on. */
export function nameOf(raw: string, building = '', lat = 0): string {
  const [split] = Object.keys(NAMES)
    .filter((key) => {
      const [name, start] = key.split('|');
      return name === raw && start !== undefined && building.startsWith(start);
    })
    .sort((a, b) => b.length - a.length);
  // "34th Avenue and 64th Street Modular" is a Throne, a small modern unit on the sidewalk.
  const corner = / Modular$/.test(raw) && tidyAddress(raw.replace(/ Modular$/, ''));
  if (corner) return `Throne at ${corner}`;
  return NAMES[split ?? `${raw}@${lat.toFixed(3)}`] ?? NAMES[raw] ?? tidyName(raw);
}

/** The same door listed twice becomes one place, keeping whatever either row knows. */
function mergeTwins(drafts: Located[], audit: Audit): Located[] {
  const out: Located[] = [];
  for (const draft of drafts) {
    const twin = out.find((d) => d.kind === draft.kind && d.name === draft.name && meters(d, draft) < 60);
    if (!twin) {
      out.push(draft);
      continue;
    }
    audit.note('listed twice, merged', draft.name);
    const [keep, other] = twin.status !== 'open' && draft.status === 'open' ? [draft, twin] : [twin, draft];
    if (keep === draft) out[out.indexOf(twin)] = draft;
    keep.keys = [...new Set([...keep.keys, ...other.keys])];
    keep.hours ??= other.hours;
    keep.stepFree ??= other.stepFree;
    keep.changing ??= other.changing;
    keep.gender ??= other.gender;
    keep.period ??= other.period;
  }
  return out;
}

/** Two parks in different neighborhoods share a name: say which is which. */
function tellApart(drafts: Located[], audit: Audit): void {
  const groups = groupBy(drafts, (d) => slug(d.name));
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const hoods = new Set(group.map((d) => d.hood));
    audit.note('names: same name in different places, told apart', `${group[0]?.name} (${group.length})`);
    for (const [i, draft] of group.entries()) {
      // A hood that is already in the name, or shared by both, would not help.
      draft.name =
        hoods.size === group.length ? `${draft.name}, ${draft.hood}` : `${draft.name} ${i + 1}, ${draft.hood}`;
    }
  }
}

export interface Built {
  file: PlacesFile;
  registry: string;
  audit: Audit;
  warnings: string[];
  counts: Record<string, number>;
  /** To keep for a day when the library's site doesn't answer. */
  brooklyn: BrooklynAnswer;
  today: string;
}

export async function build(now = new Date()): Promise<Built> {
  const today = todayInNewYork(now);
  const audit = new Audit();
  const warnings: string[] = [];

  const community = readCommunity('.', today);
  const broken = community.problems.filter((p) => !p.warning);
  if (broken.length > 0) {
    throw new SourceError(
      `Some hand-written files need a fix first. Run \`npm run data:check\` to see them all.\n${broken
        .map((p) => `  ${p.file}: ${p.message}`)
        .join('\n')}`,
    );
  }

  const [city, parks, libraries, hoods, stations, subway] = await Promise.all([
    loadCity(),
    loadParks(today),
    loadLibraries(today),
    loadHoods(),
    loadStations(),
    stationDrafts(),
  ]);
  const osm = loadOsm();
  if (snapshotIsOld(libraries.brooklynHours, today)) {
    warnings.push(`${SNAPSHOT} is more than two months old. Refresh it with \`node scripts/data/snapshots.ts bpl\`.`);
  }
  if (libraries.refused) {
    warnings.push(
      `Brooklyn library closings are from ${libraries.checked}: ${libraries.refused} Run \`npm run data -- --refresh\` on your own computer to update them.`,
    );
  }

  const locate = (draft: Draft): Located | null => {
    const where = hoods.at(draft);
    if (!where) {
      warnings.push(`${draft.name}: the pin ${draft.lat}, ${draft.lon} is not in the city. Left out.`);
      return null;
    }
    return Object.assign(draft, where);
  };

  let drafts = cityDrafts(city.rows, city.updated, today, audit).flatMap((draft) => locate(draft) ?? []);
  for (const draft of drafts) {
    const raw = draft.raw ?? draft.name;
    const building = draft.kind === 'park' ? buildingAt(draft, raw, parks) : undefined;
    draft.name = nameOf(raw, building?.building.description, draft.lat);
    if (draft.name !== raw) audit.note('names: rewritten', `${raw} → ${draft.name}`);
    if (FIND[raw]) draft.find = FIND[raw];
    if (draft.kind === 'park') applyPark(draft, building, draft.borough, parks, today, audit);
    if (draft.kind === 'library') applyLibrary(draft, libraries, audit);
  }
  drafts = mergeTwins(drafts, audit);

  drafts.push(...subway.drafts.flatMap((draft) => locate(draft) ?? []));
  const spots = community.spots.flatMap(({ id, spot }) => locate(spotDraft(id, spot)) ?? []);
  for (const spot of spots) {
    const twin = drafts.find((d) => d.access !== 'fare' && meters(d, spot) < 45);
    if (twin)
      warnings.push(
        `data/spots/${spot.id}.json is ${Math.round(meters(twin, spot))} m from "${twin.name}". Is it the same bathroom?`,
      );
  }
  drafts.push(...spots);
  crossCheck(osm, drafts, audit);
  tellApart(drafts, audit);

  const registry = readRegistry();
  const byId = assignIds(drafts, registry, today);
  for (const { id, file, fix } of community.fixes) {
    const draft = byId.get(id);
    if (!draft) {
      const near = [...byId.keys()].filter((k) => k.includes(id) || id.includes(k)).slice(0, 3);
      warnings.push(`${file}: no place has the id "${id}".${near.length ? ` Did you mean ${near.join(', ')}?` : ''}`);
      continue;
    }
    if (fix.until && fix.until < today) {
      warnings.push(`${file} ended on ${fix.until}, so it is no longer used. Delete it, or give it a new date.`);
      continue;
    }
    if (Object.keys(fixChanges(draft, fix)).length === 0) {
      warnings.push(`${file} is no longer needed: the sources now say the same. Delete it.`);
      continue;
    }
    if (daysBetween(fix.source.checked, today) > 180) {
      warnings.push(`${file} was last checked on ${fix.source.checked}. Is it still true?`);
    }
    audit.note('fixes: corrected by hand', `${draft.name}: ${fix.reason}`);
    applyFix(draft, fix);
  }

  const before = readPlaces();
  const old = new Map(before?.places.map((p) => [p.id, p]));
  const places = [...byId].map(([id, draft]) => finish(id, draft, stations.near(draft), old.get(id), today));
  // A place no source lists any more stays a while as "gone", so a saved link says what happened.
  for (const place of old.values()) {
    const entry = registry[place.id];
    if (byId.has(place.id) || !entry?.gone || daysBetween(entry.gone, today) > 90) continue;
    places.push({ ...place, status: 'gone', statusNote: 'No longer on the city list', updated: entry.gone });
  }
  places.sort((a, b) => (a.id < b.id ? -1 : 1));

  const used = new Set(places.flatMap((place) => place.sources.map(({ id }) => id)));
  const all: PlacesFile['sources'] = [
    {
      id: 'nyc-restrooms',
      name: 'Public Restrooms, NYC Open Data',
      url: CITY_URL,
      updated: city.updated,
      license: 'Free to use, NYC Open Data terms',
    },
    {
      id: 'nyc-parks',
      name: 'Parks restrooms, inspections and buildings, NYC Open Data',
      url: PARKS_URL,
      updated: parks.updated,
      license: 'Free to use, NYC Open Data terms',
    },
    {
      id: 'bpl',
      name: 'Brooklyn Public Library locations and hours',
      url: 'https://www.bklynlibrary.org/locations',
      updated: libraries.checked,
      license: 'Facts only, linked to each branch page',
    },
    ...Object.values(ANNOUNCED).map(({ id, name, url, checked }) => ({
      id,
      name,
      url,
      updated: checked,
      license: 'Facts only',
    })),
    {
      id: 'mta',
      name: 'MTA station amenities, data.ny.gov',
      url: MTA_URL,
      updated: subway.updated,
      license: 'Free to use, data.ny.gov terms',
    },
    {
      id: 'osm',
      name: 'OpenStreetMap contributors',
      url: OSM_URL,
      updated: osm.checked,
      license: 'Open Database License (ODbL)',
    },
    {
      id: 'venue',
      name: "The venue's own website",
      url: 'https://github.com/aramisjlopez/gotta-go-nyc/tree/main/data/spots',
      updated: latest(
        community.spots.filter((s) => s.spot.source.type === 'website').map((s) => s.spot.source.checked),
        today,
      ),
      license: 'Facts only, linked to each page',
    },
    {
      id: 'community',
      name: 'People who went and looked',
      url: 'https://github.com/aramisjlopez/gotta-go-nyc/tree/main/data',
      updated: latest(
        [...community.spots.map((s) => s.spot.source), ...community.fixes.map((f) => f.fix.source)]
          .filter((s) => s.type !== 'website')
          .map((s) => s.checked),
        today,
      ),
      license: 'Open Database License (ODbL)',
    },
  ];
  // OpenStreetMap is where we check the pins, also when no place comes from there.
  const sources = all.filter(({ id }) => used.has(id) || id === 'osm');
  const same =
    before &&
    JSON.stringify(before.places.map(inOrder)) === JSON.stringify(places.map(inOrder)) &&
    JSON.stringify(before.sources) === JSON.stringify(sources);
  const generated = same ? before.generated : `${now.toISOString().slice(0, 16)}:00Z`;
  return {
    file: { version: 1, generated, sources, places },
    registry: registryText(registry),
    audit,
    warnings,
    counts: {
      city: city.rows.length,
      parks: parks.restrooms.size,
      buildings: parks.buildings.length,
      stations: subway.rows,
    },
    brooklyn: libraries.brooklynAnswer,
    today,
  };
}

function finish(id: string, draft: Located, near: Place['subway'], old: Place | undefined, today: string): Place {
  const { keys: _k, prop: _p, raw: _r, seasonal: _s, id: _i, ...rest } = draft;
  const place = inOrder({ ...rest, id, ...(near?.length && { subway: near }), updated: today });
  // "Updated" is the day something about the place changed, not the day a source was read again.
  const facts = (p: Place) =>
    JSON.stringify({ ...inOrder(p), updated: '', sources: p.sources.map((s) => [s.id, s.url]) });
  return old && facts(old) === facts(place) ? { ...place, updated: old.updated } : place;
}

function readPlaces(): PlacesFile | null {
  const file = `${OUT}/places.json`;
  if (!existsSync(file)) return null;
  // The registry is written together with the places, so without it this is not a file this script made.
  return existsSync(REGISTRY) ? (JSON.parse(readFileSync(file, 'utf8')) as PlacesFile) : null;
}

/** Reasons not to publish: a source that broke looks just like a city that closed half its bathrooms. */
export function gate(before: PlacesFile | null, built: Built, lastCounts: Record<string, number> | null): string[] {
  const reasons: string[] = [];
  for (const [source, count] of Object.entries(built.counts)) {
    const last = lastCounts?.[source];
    if (last && count < last * 0.9) reasons.push(`The "${source}" source shrank from ${last} to ${count} rows.`);
  }
  if (!before) return reasons;
  const alive = (file: PlacesFile) => file.places.filter((p) => p.status !== 'gone');
  const now = new Set(alive(built.file).map((p) => p.id));
  const lost = alive(before).filter((p) => !now.has(p.id));
  if (lost.length > Math.max(10, before.places.length * 0.03)) {
    reasons.push(
      `${lost.length} of ${before.places.length} places would disappear, such as ${lost
        .slice(0, 3)
        .map((p) => p.name)
        .join(', ')}.`,
    );
  }
  const share = (file: PlacesFile, test: (p: Place) => boolean) => file.places.filter(test).length / file.places.length;
  for (const [what, test] of [
    ['be open', (p: Place) => p.status === 'open'],
    ['have hours', (p: Place) => p.hours !== null],
    ['say whether they are step-free', (p: Place) => p.stepFree !== null],
  ] as const) {
    const [was, is] = [share(before, test), share(built.file, test)];
    if (is < was - 0.2)
      reasons.push(`Only ${Math.round(is * 100)}% of places would ${what}. It was ${Math.round(was * 100)}%.`);
  }
  return reasons;
}

function summary(before: PlacesFile | null, built: Built): string {
  const { places } = built.file;
  const old = new Map(before?.places.map((p) => [p.id, p]));
  const now = new Map(places.map((p) => [p.id, p]));
  const added = places.filter((p) => !old.has(p.id));
  const removed = [...old.values()].filter((p) => !now.has(p.id));
  const facts = (p: Place) => JSON.stringify({ ...inOrder(p), updated: '', sources: [] });
  const changed = places.filter((p) => old.has(p.id) && facts(old.get(p.id) as Place) !== facts(p));
  const tally = (read: (p: Place) => string) =>
    [...groupBy(places, read)]
      .sort(([, a], [, b]) => b.length - a.length)
      .map(([key, list]) => `${key} ${list.length}`)
      .join(', ');
  const lines = [
    `${places.length} places`,
    `  borough: ${tally((p) => p.borough)}`,
    `  kind:    ${tally((p) => p.kind)}`,
    `  status:  ${tally((p) => p.status)}`,
    `  trust:   ${tally((p) => p.trust)}`,
    `${added.length} added, ${removed.length} removed, ${changed.length} changed`,
  ];
  const names = (list: Place[], sign: string) => {
    for (const p of list.slice(0, 40)) lines.push(`  ${sign} ${p.name} (${p.id})`);
    if (list.length > 40) lines.push(`  ${sign} and ${list.length - 40} more`);
  };
  if (before) {
    names(added, '+');
    names(removed, '-');
    names(changed, '~');
  }
  return lines.join('\n');
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const unknown = [...args].find((a) => !['--refresh', '--dry-run', '--accept'].includes(a));
  if (unknown) throw new SourceError(`Unknown option ${unknown}. Use --refresh, --dry-run or --accept.`);
  settings.refresh = args.has('--refresh');

  const before = readPlaces();
  const built = await build();
  console.log(summary(before, built));
  for (const warning of built.warnings) console.log(`Look at this: ${warning}`);

  const lastCounts = existsSync(COUNTS) ? (JSON.parse(readFileSync(COUNTS, 'utf8')) as Record<string, number>) : null;
  const reasons = gate(before, built, lastCounts);
  if (reasons.length > 0 && !args.has('--accept')) {
    throw new SourceError(
      `Nothing was written, because this does not look right:\n${reasons
        .map((r) => `  ${r}`)
        .join('\n')}\nIf you looked into it and it is real, run it again with --accept.`,
    );
  }
  if (args.has('--dry-run')) {
    console.log('Dry run: nothing was written.');
    return;
  }
  mkdirSync(OUT, { recursive: true });
  mkdirSync('data/snapshots', { recursive: true });
  writeFileSync(`${OUT}/places.json`, placesJson(built.file));
  writeFileSync(`${OUT}/places.geojson`, placesGeoJson(built.file));
  writeFileSync(`${OUT}/places.csv`, placesCsv(built.file));
  writeFileSync(REGISTRY, built.registry);
  writeFileSync(COUNTS, `${JSON.stringify(built.counts, null, 2)}\n`);
  writeFileSync(BRANCHES, `${JSON.stringify(built.brooklyn, null, 2)}\n`);
  writeAudit(built);
  console.log(`Wrote ${OUT}/places.json, places.geojson, places.csv and ${REGISTRY}`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  }
}
