/**
 * Checks the data without going online: the files people write by hand in `data/`, and the files the build wrote in
 * `public/data/`. Run it with `npm run data:check` before opening a pull request.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Day, Hours, Place, PlacesFile } from '../../src/lib/types.ts';
import { DAWN, DUSK } from '../../src/lib/types.ts';
import { CHOICES, type Community, type Problem, readCommunity, TEXTS } from './lib/community.ts';
import { meters } from './lib/geo.ts';
import { placesCsv, placesGeoJson, placesJson } from './lib/output.ts';
import { readRegistry } from './lib/registry.ts';
import { daysBetween, slug, todayInNewYork } from './lib/text.ts';

const PLACES = 'public/data/places.json';
const BOROUGHS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];
const TRUST = ['official', 'verified', 'community'];

/** Which hand-written files point at places that do not exist, or say the same as another. */
export function checkCommunity(community: Community, places: Place[], today = todayInNewYork()): Problem[] {
  const problems = [...community.problems];
  const ids = new Map(places.map((p) => [p.id, p]));
  for (const { id, file, fix } of community.fixes) {
    if (!ids.has(id)) {
      const words = id.split('-').filter((w) => w.length > 3);
      const near = places
        .map((p) => ({ id: p.id, hits: words.filter((w) => p.id.includes(w)).length }))
        .filter((p) => p.hits > 0)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 3);
      problems.push({
        file,
        message: `No place has the id "${id}". The file name must be the id at the end of the place's link.${
          near.length ? ` Close ones: ${near.map((p) => p.id).join(', ')}.` : ''
        }`,
      });
    }
    if (fix.until && fix.until < today) {
      problems.push({
        file,
        warning: true,
        message: `This fix ended on ${fix.until}. Delete the file, or give it a new date.`,
      });
    }
    if (daysBetween(fix.source.checked, today) > 180) {
      problems.push({ file, warning: true, message: `Last checked on ${fix.source.checked}. Is it still true?` });
    }
  }
  for (const { id, file, spot } of community.spots) {
    if (daysBetween(spot.source.checked, today) > 365) {
      problems.push({ file, warning: true, message: `Last checked on ${spot.source.checked}. Is it still there?` });
    }
    const twin = places.find((p) => p.id !== id && p.access !== 'fare' && meters(p, spot) < 25);
    if (twin) {
      problems.push({
        file,
        warning: true,
        message: `This is ${Math.round(meters(twin, spot))} m from "${twin.name}" (${twin.id}). If it is the same bathroom, write a fix for that one instead.`,
      });
    }
  }
  return problems;
}

const checkDay = (day: Day): boolean =>
  day === null ||
  day.every(
    ([open, close]) =>
      (open === DAWN || open === DUSK || (Number.isInteger(open) && open >= 0 && open < 1440)) &&
      (close === DUSK || close === DAWN || (Number.isInteger(close) && close > 0 && close <= 2880)) &&
      (open < 0 || close < 0 || close > open),
  );

function hoursProblems(hours: Hours): string[] {
  const weeks = [hours.week, ...(hours.seasons ?? []).map((s) => s.week)];
  const problems: string[] = [];
  if (weeks.some((week) => week.length !== 7)) problems.push('a week in "hours" does not have seven days');
  if (weeks.some((week) => !week.every(checkDay))) problems.push('"hours" has a time that cannot be right');
  if ((hours.seasons ?? []).some((s) => !/^\d\d-\d\d$/.test(s.from) || !/^\d\d-\d\d$/.test(s.to))) {
    problems.push('a season in "hours" needs dates like "04-01"');
  }
  if (Object.keys(hours.dates ?? {}).some((day) => !/^20\d\d-\d\d-\d\d$/.test(day)))
    problems.push('"hours.dates" has a bad date');
  return problems;
}

/** Everything the app relies on, for every place. */
export function checkPlace(place: Place): string[] {
  const problems: string[] = [];
  const oneOf = (field: keyof Place, choices: readonly unknown[]) => {
    if (!choices.includes(place[field])) problems.push(`"${field}" is ${JSON.stringify(place[field])}`);
  };
  if (place.id !== slug(place.id)) problems.push('"id" may only have lowercase letters, numbers and dashes');
  for (const [field, choices] of Object.entries(CHOICES)) oneOf(field as keyof Place, choices);
  oneOf('borough', BOROUGHS);
  oneOf('trust', TRUST);
  for (const [field, max] of Object.entries(TEXTS)) {
    const text = place[field as keyof Place];
    if (text === undefined && field !== 'name') continue;
    if (typeof text !== 'string' || !text.trim() || text.length > max)
      problems.push(`"${field}" is empty or over ${max} characters`);
  }
  if (!place.hood) problems.push('"hood" is empty');
  if (!(place.lat > 40.47 && place.lat < 40.93 && place.lon > -74.27 && place.lon < -73.68)) {
    problems.push('the pin is outside the city');
  }
  if (place.hours) problems.push(...hoursProblems(place.hours));
  if (place.status === 'closed' && !place.statusNote) problems.push('it is closed, but "statusNote" does not say why');
  if (place.sources.length === 0) problems.push('it has no source');
  if (place.sources.some((s) => !/^20\d\d-\d\d-\d\d$/.test(s.checked))) problems.push('a source has no date');
  return problems;
}

export function checkFile(file: PlacesFile): Problem[] {
  const problems: Problem[] = [];
  const say = (message: string) => problems.push({ file: PLACES, message });
  const seen = new Set<string>();
  const names = new Map<string, string>();
  for (const place of file.places) {
    for (const problem of checkPlace(place)) say(`${place.id}: ${problem}.`);
    if (seen.has(place.id)) say(`${place.id}: the id is used twice.`);
    seen.add(place.id);
    const twin = names.get(place.name.toLowerCase());
    if (twin && place.status !== 'gone')
      say(`${place.id} and ${twin} are both called "${place.name}". Tell them apart.`);
    names.set(place.name.toLowerCase(), place.id);
  }
  const known = new Set(file.sources.map((s) => s.id));
  for (const place of file.places) {
    const missing = place.sources.find((s) => !known.has(s.id));
    if (missing) say(`${place.id}: its source "${missing.id}" is not in the list of sources.`);
  }
  return problems;
}

function main() {
  const problems: Problem[] = [];
  const community = readCommunity();
  let places: Place[] = [];
  if (existsSync(PLACES)) {
    const text = readFileSync(PLACES, 'utf8');
    const file = JSON.parse(text) as PlacesFile;
    places = file.places;
    problems.push(...checkFile(file));
    const same = (name: string, wanted: string) => {
      const path = `public/data/${name}`;
      if (!existsSync(path) || readFileSync(path, 'utf8') !== wanted) {
        problems.push({
          file: path,
          message: 'It does not match the places. Run `npm run data` instead of editing it by hand.',
        });
      }
    };
    same('places.json', placesJson(file));
    same('places.geojson', placesGeoJson(file));
    same('places.csv', placesCsv(file));
    const registry = readRegistry();
    const lost = places.filter((p) => !registry[p.id]);
    if (lost.length > 0) {
      problems.push({
        file: 'data/ids.json',
        message: `Missing ${lost.length} ids, such as ${lost[0]?.id}. Run \`npm run data\`.`,
      });
    }
  } else {
    problems.push({ file: PLACES, message: 'It is missing. Run `npm run data`.' });
  }
  problems.push(...checkCommunity(community, places));

  const errors = problems.filter((p) => !p.warning);
  for (const { file, message, warning } of problems)
    console.log(`${warning ? 'Look at' : 'Fix'} ${file}\n    ${message}`);
  if (errors.length > 0) {
    console.log(
      `\n${errors.length} thing${errors.length === 1 ? '' : 's'} to fix. The format is explained in docs/DATA.md.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `All good: ${places.length} places, ${community.spots.length} added by hand, ${community.fixes.length} corrected by hand.`,
  );
}

if (import.meta.main) main();
