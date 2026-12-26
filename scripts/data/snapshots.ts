/**
 * Refreshes the two sources that are too slow, or too often down, for the daily build. The result is kept in the repo,
 * so the build never waits for them. Once a month is plenty.
 *
 *   node scripts/data/snapshots.ts osm     public toilets on OpenStreetMap (a minute)
 *   node scripts/data/snapshots.ts bpl     weekly hours of every Brooklyn library (over half an hour: the site asks
 *                                          robots to wait 30 seconds between pages, so this does)
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import type { Day, Week } from '../../src/lib/types.ts';
import { download, downloadJson, settings } from './lib/fetch.ts';
import { round5 } from './lib/geo.ts';
import { parseHours, weekText } from './lib/hours-text.ts';
import { todayInNewYork } from './lib/text.ts';
import { BPL_MAP, type BranchSnapshot, SNAPSHOT } from './sources/libraries.ts';
import { type Mapped, OSM_SNAPSHOT } from './sources/osm.ts';

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const CITY_AREA =
  '[out:json][timeout:90];area["wikidata"="Q60"]->.nyc;nwr["amenity"="toilets"](area.nyc);out meta center;';

const KEEP = [
  'name',
  'access',
  'fee',
  'opening_hours',
  'wheelchair',
  'changing_table',
  'male',
  'female',
  'unisex',
  'level',
  'indoor',
  'airside',
  'operator',
  'description',
  'seasonal',
  'toilets:disposal',
  'building',
];

interface Element {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  timestamp: string;
  tags: Record<string, string>;
}

export function toMapped(elements: Element[]): Mapped[] {
  return elements
    .filter((e) => e.tags?.amenity === 'toilets')
    .map((e) => {
      const seen = [e.timestamp.slice(0, 10), e.tags.check_date ?? ''].sort().at(-1) ?? '';
      return {
        id: `${e.type}/${e.id}`,
        lat: round5(e.lat ?? e.center?.lat ?? 0),
        lon: round5(e.lon ?? e.center?.lon ?? 0),
        seen,
        tags: Object.fromEntries(KEEP.flatMap((key) => (e.tags[key] ? [[key, e.tags[key]]] : []))),
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

async function osm() {
  const { data, day } = await downloadJson<{ elements: Element[] }>('osm-toilets.json', OVERPASS, {
    body: `data=${encodeURIComponent(CITY_AREA)}`,
    timeout: 120_000,
  });
  const toilets = toMapped(data.elements);
  if (toilets.length < 500)
    throw new Error(`Only ${toilets.length} toilets came back. Usually it is about 800. Try again later.`);
  save(OSM_SNAPSHOT, `{"checked":"${day}","toilets":[\n${toilets.map((t) => JSON.stringify(t)).join(',\n')}\n]}\n`);
  console.log(`${toilets.length} toilets, as of ${day}`);
}

/** The hours table of one branch page, as one line of text, or null when the page has none. */
export function branchHours(html: string): string | null {
  const table = /<table class="hours-table">([\s\S]*?)<\/table>/.exec(html)?.[1];
  if (!table) return null;
  const week: Day[] = Array.from({ length: 7 }, () => null);
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (const [, row] of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [day = '', hours = ''] = (row ?? '').split(/<\/td>/).map((cell) =>
      cell
        .replace(/<[^>]*>|&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase(),
    );
    const index = names.indexOf(day);
    if (index < 0) continue;
    if (/closed/.test(hours)) week[index] = [];
    else {
      const parsed = parseHours(hours);
      if (!parsed.ok) return null;
      week[index] = parsed.hours.week[index] ?? null;
    }
  }
  return week.some((d) => d === null) ? null : weekText(week as unknown as Week);
}

/** Rooms inside a branch that is already on the map list, and a research library that needs an appointment. */
const NOT_A_BRANCH = /Learning Center|Annex|Othmer/;

async function bpl() {
  const map = await downloadJson<{ title: string; branchid: string; path: string }[]>('bpl-map.json', BPL_MAP);
  const today = todayInNewYork();
  const snapshot: BranchSnapshot = { checked: today, branches: {} };
  for (const { title, branchid, path } of [...map.data].sort((a, b) => a.title.localeCompare(b.title))) {
    if (NOT_A_BRANCH.test(title)) continue;
    const name = `bpl/${branchid}.html`;
    const file = `.cache/data/${name}`;
    const fresh = !settings.refresh && existsSync(file) && Date.now() - statSync(file).mtimeMs < 7 * 86_400_000;
    if (!fresh) await wait(30_000);
    const html = fresh ? readFileSync(file, 'utf8') : (await download(name, path)).text;
    const hours = branchHours(html);
    if (hours) snapshot.branches[branchid] = { name: title, hours };
    else console.log(`${title}: no hours on the page`);
  }
  const rows = Object.entries(snapshot.branches).map(([id, b]) => `${JSON.stringify(id)}:${JSON.stringify(b)}`);
  save(SNAPSHOT, `{"checked":"${snapshot.checked}","branches":{\n${rows.join(',\n')}\n}}\n`);
  console.log(`${rows.length} branches, as of ${today}`);
}

function save(file: string, text: string) {
  mkdirSync('data/snapshots', { recursive: true });
  writeFileSync(file, text);
}

if (import.meta.main) {
  const [what, ...rest] = process.argv.slice(2);
  settings.refresh = rest.includes('--refresh');
  if (what === 'osm') await osm();
  else if (what === 'bpl') await bpl();
  else {
    console.error('Say which one: node scripts/data/snapshots.ts osm, or node scripts/data/snapshots.ts bpl');
    process.exitCode = 1;
  }
}
