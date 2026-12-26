/**
 * Builds `public/data/search.json`: what the search box knows without a connection. Subway stations, neighborhoods,
 * well-known places and ZIP codes.
 *
 *   node scripts/geo/search.ts [--fresh] [--list]
 *
 * Stations: data.ny.gov. ZIP codes: NYC Open Data. Neighborhoods and landmarks: OpenStreetMap, with Wikidata filling
 * gaps and telling us which landmarks are well known. Nicknames: `names.ts`.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { downloadJson } from './fetch.ts';
import {
  HOOD_ADD,
  HOOD_NAMES,
  HOOD_RENAME,
  HOOD_SKIP,
  LANDMARK_KEEP,
  LANDMARK_NAMES,
  LANDMARK_RENAME,
  LANDMARK_SKIP,
} from './names.ts';
import { type Collection, inside, M_LAT, M_LON, type Point, polygonsOf, type Ring } from './shapes.ts';

const OPEN_DATA = 'https://data.cityofnewyork.us/resource';
const map = <T>(name: string, query: string) =>
  downloadJson<T>(name, 'https://overpass-api.de/api/interpreter', {
    data: `[out:json][timeout:120];area["wikidata"="Q60"]["boundary"="administrative"]->.nyc;${query}`,
  });
const wiki = <T>(name: string, query: string) =>
  downloadJson<T>(name, 'https://query.wikidata.org/sparql?format=json', { query: query.replace(/\s+/g, ' ') });

interface Element {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags: Record<string, string>;
}

const BOROUGHS = [
  ['Manhattan', 'M'],
  ['Brooklyn', 'Bk'],
  ['Queens', 'Q'],
  ['Bronx', 'Bx'],
  ['Staten Island', 'SI'],
] as const;
const shapes = await downloadJson<Collection<{ boroname: string }>>(
  'boroughs.geojson',
  `${OPEN_DATA}/gthc-hcne.geojson?$limit=10`,
);
const outlines = shapes.features.flatMap((f) =>
  polygonsOf(f).map((rings) => ({ name: f.properties.boroname, ring: rings[0] as Ring })),
);
function boroughOf(lat: number, lon: number): string | null {
  const at: Point = [lon, lat];
  let name = outlines.find(({ ring }) => inside(ring, at))?.name;
  if (!name) {
    // Piers, beaches and names written in the bay: the nearest shore within a kilometer.
    let best = 1_000;
    for (const outline of outlines) {
      for (const [x, y] of outline.ring) {
        const d = Math.hypot((x - lon) * M_LON, (y - lat) * M_LAT);
        if (d < best) [best, name] = [d, outline.name];
      }
    }
  }
  return BOROUGHS.find(([full]) => full === name)?.[1] ?? null;
}
const fullName = (code: string) => BOROUGHS.find(([, short]) => short === code)?.[0];
const place = (n: number) => Number(n.toFixed(5));
const meters = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * M_LAT, (a.lon - b.lon) * M_LON);
/** For comparing names: "St. Mary's Park" and "Saint Marys Park" are one place. */
const plain = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(saint|the)\b/g, (w) => (w === 'the' ? '' : 'st'))
    .replace(/\s+/g, ' ')
    .trim();
const nicknames = (list: Record<string, string>, name: string, borough: string) =>
  list[`${name}, ${fullName(borough)}`] ?? list[name] ?? '';

// Subway stations. A "complex" is one station to a rider even when it counts as several on paper.
interface Complex {
  complex_id: string;
  stop_name: string;
  constituent_station_names: string;
  daytime_routes: string;
  borough: string;
  latitude: string;
  longitude: string;
}
const complexes = await downloadJson<Complex[]>(
  'complexes.json',
  'https://data.ny.gov/resource/5f5g-n3cz.json?$limit=1000',
);
const stations = complexes
  .map((c) => {
    const others = c.constituent_station_names
      .split(';')
      .map((n) => n.trim())
      .filter((n) => n && !c.stop_name.includes(n));
    const lines = [...new Set(c.daytime_routes.split(/\s+/))].join(' ');
    return [
      c.complex_id,
      c.stop_name,
      lines,
      place(Number(c.latitude)),
      place(Number(c.longitude)),
      c.borough,
      [...new Set(others)].join('|'),
    ] as const;
  })
  .sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true }) || a[5].localeCompare(b[5]));

// Neighborhoods.
const hoodPoints = await map<{ elements: Element[] }>(
  'hoods-points.json',
  'node(area.nyc)["place"~"^(neighbourhood|suburb|quarter|hamlet)$"]["name"];out;',
);
const hoodAreas = await map<{ elements: Element[] }>(
  'hoods-areas.json',
  '(way(area.nyc)["place"~"^(neighbourhood|suburb|quarter|island)$"]["name"];' +
    'relation(area.nyc)["place"~"^(neighbourhood|suburb|quarter|island)$"]["name"];);out tags center;',
);
const extraHoods = await wiki<{
  results: { bindings: Record<'itemLabel' | 'coord' | 'links', { value: string }>[] };
}>(
  'hoods-wikidata.json',
  `SELECT DISTINCT ?item ?itemLabel ?coord ?links WHERE {
    { VALUES ?boro { wd:Q11299 wd:Q18419 wd:Q18424 wd:Q18426 wd:Q18432 wd:Q60 }
      VALUES ?cls { wd:Q123705 wd:Q2983893 wd:Q15715406 }
      ?item wdt:P131 ?boro; wdt:P31 ?cls. }
    UNION { VALUES ?item { ${HOOD_ADD.map((id) => `wd:${id}`).join(' ')} } }
    ?item wdt:P625 ?coord; wikibase:sitelinks ?links.
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  }`,
);
type Hood = { name: string; lat: number; lon: number; borough: string; weight: number };
const hoods: Hood[] = [];
function addHood(raw: string, lat: number, lon: number, weight: number) {
  if (HOOD_SKIP.has(raw) || /Historic District|\(historical\)|Hassock|Marsh$/.test(raw)) return;
  const name = HOOD_RENAME[raw] ?? raw;
  const borough = boroughOf(lat, lon);
  if (!borough) return;
  const twin = hoods.find((h) => h.borough === borough && plain(h.name) === plain(name));
  if (twin) twin.weight = Math.max(twin.weight, weight);
  else hoods.push({ name, lat: place(lat), lon: place(lon), borough, weight });
}
const middle = (e: Element) => e.center ?? { lat: e.lat as number, lon: e.lon as number };
for (const e of hoodPoints.elements) {
  const known = e.tags.wikidata || e.tags.wikipedia ? 2 : 1;
  const big = e.tags.place === 'quarter' || e.tags.place === 'suburb' ? 1 : 0;
  addHood(e.tags.name as string, middle(e).lat, middle(e).lon, known + big);
}
for (const e of hoodAreas.elements) {
  if (e.tags.place === 'island' && !/Roosevelt|City Island|Governors/.test(e.tags.name as string)) continue;
  addHood(e.tags.name as string, middle(e).lat, middle(e).lon, 2);
}
for (const b of extraHoods.results.bindings) {
  const [lon, lat] = (b.coord.value.match(/-?\d+\.\d+/g) ?? []).map(Number);
  if (lat && lon) addHood(b.itemLabel.value, lat, lon, Number(b.links.value) >= 5 ? 2 : 1);
}
// The ones everybody says get a nudge, so "chelsea" is Manhattan's first and Staten Island's second.
for (const h of hoods) if (nicknames(HOOD_NAMES, h.name, h.borough)) h.weight = Math.max(h.weight, 3);
hoods.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));

// Landmarks: anything on the map that Wikipedia covers in enough languages for its kind.
const KINDS = 'tourism|leisure|amenity|man_made|place|shop|natural|railway|aeroway|historic|landuse|building';
const landmarkFile = await map<{ elements: Element[] }>(
  'landmarks.json',
  `(${KINDS.split('|')
    .map((k) => `nwr(area.nyc)["wikidata"]["name"]["${k}"];`)
    .join('')}nwr(area.nyc)["name"~"^(${[...LANDMARK_KEEP].join('|')})$"][~"^(${KINDS})$"~"."];);out tags center;`,
);
const wikidata = (e: Element) => (e.tags.wikidata ?? '').split(';')[0]?.trim() ?? '';
const ids = [...new Set(landmarkFile.elements.map(wikidata))].filter((id) => /^Q\d+$/.test(id)).sort();
const fame = new Map<string, number>();
for (let i = 0; i < ids.length; i += 2_000) {
  const { results } = await wiki<{
    results: { bindings: { item: { value: string }; links: { value: string } }[] };
  }>(
    `fame-${i / 2_000}.json`,
    `SELECT ?item ?links WHERE { VALUES ?item { ${ids
      .slice(i, i + 2_000)
      .map((id) => `wd:${id}`)
      .join(' ')} } ?item wikibase:sitelinks ?links }`,
  );
  for (const b of results.bindings) fame.set(b.item.value.replace(/.*\//, ''), Number(b.links.value));
}
/** How well known something has to be, by what it is. The first rule that fits decides. */
const RULES: [key: string, value: RegExp, languages: number][] = [
  ['amenity', /^(hospital|ferry_terminal)$/, 0],
  ['amenity', /^(university|college|marketplace)$/, 1],
  ['amenity', /^(courthouse|townhall|bus_station)$/, 3],
  ['amenity', /^(theatre|arts_centre|concert_hall|cinema|events_venue|music_venue)$/, 5],
  ['amenity', /^place_of_worship$/, 9],
  ['amenity', /^library$/, 6],
  ['aeroway', /^aerodrome$/, 20],
  ['tourism', /^(museum|zoo|aquarium)$/, 1],
  ['tourism', /^(attraction|viewpoint)$/, 4],
  ['tourism', /^gallery$/, 7],
  ['tourism', /^artwork$/, 12],
  ['historic', /^(monument|memorial|castle)$/, 12],
  ['amenity', /^(restaurant|fountain)$/, 12],
  // Office towers would crowd out the station and the square they are named after.
  ['building', /./, 25],
  ['leisure', /^stadium$/, 1],
  ['leisure', /^(park|garden|nature_reserve|sports_centre)$/, 4],
  ['place', /^square$/, 1],
  ['place', /^(island|islet)$/, 20],
  ['shop', /^(mall|department_store)$/, 1],
  ['natural', /^beach$/, 1],
  ['landuse', /^cemetery$/, 5],
  ['man_made', /./, 99],
  ['railway', /./, 30],
  ['natural', /./, 99],
];
type Landmark = { name: string; lat: number; lon: number; borough: string; links: number };
const landmarks: Landmark[] = [];
const candidates = landmarkFile.elements
  .map((e) => ({ e, links: fame.get(wikidata(e)) ?? 0 }))
  .sort((a, b) => b.links - a.links);
for (const { e, links } of candidates) {
  const raw = (e.tags.name as string).replace(/[‘’]/g, "'").replace(/[–—]/g, '-');
  if (LANDMARK_SKIP.has(raw)) continue;
  const rule = RULES.find(([key, value]) => value.test(e.tags[key] ?? ''));
  // A name that starts with a number is an address, and there are better ways to look those up.
  const need = LANDMARK_KEEP.has(raw) ? 0 : /^\d/.test(raw) ? 999 : (rule?.[2] ?? 12);
  if (links < need) continue;
  const name = LANDMARK_RENAME[raw] ?? raw;
  const at = middle(e);
  const borough = boroughOf(at.lat, at.lon);
  if (!borough) continue;
  const taken =
    landmarks.some((l) => plain(l.name) === plain(name) && meters(l, at) < 3_000) ||
    hoods.some((h) => plain(h.name) === plain(name) && meters(h, at) < 1_500);
  if (!taken) landmarks.push({ name, lat: place(at.lat), lon: place(at.lon), borough, links });
}

// ZIP codes, at the point the Census puts inside each one.
const zips = (
  await downloadJson<{ zcta5: string; intptlat: string; intptlon: string }[]>(
    'zips.json',
    `${OPEN_DATA}/35j5-n34v.json?$select=zcta5,intptlat,intptlon&$limit=1000`,
  )
)
  .map((z) => ({ zip: z.zcta5, lat: place(Number(z.intptlat)), lon: place(Number(z.intptlon)) }))
  .flatMap(({ zip, lat, lon }) => {
    const borough = boroughOf(lat, lon);
    return borough ? [[zip, lat, lon, borough] as const] : [];
  })
  .sort((a, b) => a[0].localeCompare(b[0]));

const file = {
  version: 1,
  sources: 'MTA, NYC Open Data, © OpenStreetMap contributors (ODbL), Wikidata',
  stations,
  hoods: hoods.map((h) => [h.name, h.lat, h.lon, h.borough, h.weight, nicknames(HOOD_NAMES, h.name, h.borough)]),
  landmarks: landmarks.map((l) => [
    l.name,
    l.lat,
    l.lon,
    l.borough,
    Math.min(9, Math.round(Math.log2(l.links + 1) * 1.4)),
    nicknames(LANDMARK_NAMES, l.name, l.borough),
  ]),
  zips,
};
const json = JSON.stringify(file).replace(/\],\[/g, '],\n[');
await writeFile(join(import.meta.dirname, '../../public/data/search.json'), `${json}\n`);
console.log(
  `search.json: ${stations.length} stations, ${hoods.length} neighborhoods, ${landmarks.length} landmarks, ` +
    `${zips.length} ZIP codes, ${(gzipSync(json).length / 1024).toFixed(1)} KB gzip`,
);
for (const [list, name] of [
  [HOOD_NAMES, 'neighborhood'],
  [LANDMARK_NAMES, 'landmark'],
] as const) {
  const have = new Set([...hoods, ...landmarks].flatMap((x) => [x.name, `${x.name}, ${fullName(x.borough)}`]));
  const lost = Object.keys(list).filter((key) => !have.has(key));
  if (lost.length) console.log(`Nicknames for a ${name} that is not in the list: ${lost.join(' | ')}`);
}
if (process.argv.includes('--list')) {
  console.log(hoods.map((h) => `${h.name} ${h.borough}${h.weight}`).join(' | '));
  console.log(landmarks.map((l) => `${l.name} ${l.borough}${l.links}`).join(' | '));
}
