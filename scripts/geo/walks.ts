/**
 * Measures real walks, so `src/lib/rank.ts` can be checked against them. Not part of the build and rarely needed.
 *
 *   node scripts/geo/walks.ts [--cached]
 *
 * Picks spots all over the city (subway stations, random addresses, and places where a river, a rail yard or a park is
 * in the way), then asks OpenStreetMap's public walking router for the distance to the bathrooms around each one. The
 * router allows one request a second: this asks about 140 times, slower than that, and keeps every answer in
 * `.cache/geo`. With `--cached` it asks for nothing and uses what is there. The result is the test fixture `tests/unit/ways/walks.json`.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { walkBetween } from '../../src/lib/rank.ts';
import { type StreetsFile, setStreets } from '../../src/lib/streets.ts';
import type { PlacesFile } from '../../src/lib/types.ts';
import { download, downloadJson } from './fetch.ts';
import { inside, M_LAT, M_LON, type Point, type Ring } from './shapes.ts';

const root = join(import.meta.dirname, '../..');
const ROUTER = 'https://routing.openstreetmap.de/routed-foot/table/v1/foot';
const PLACES_EACH = 28;
const FARTHEST = 4_000;

/** Spots where a straight line is most wrong. */
const HARD: [name: string, lat: number, lon: number][] = [
  ['Roosevelt Island, Main St', 40.7614, -73.9501],
  ['Roosevelt Island, tram', 40.7573, -73.9541],
  ['Long Island City waterfront', 40.7465, -73.9577],
  ['Hudson Yards', 40.7539, -74.0021],
  ['Chelsea Piers', 40.7466, -74.0083],
  ['Red Hook, Van Brunt St', 40.6757, -74.0165],
  ['Governors Island, Soissons Landing', 40.6926, -74.0148],
  ['Brooklyn Bridge Park, Pier 6', 40.6925, -74.0005],
  ['Dumbo', 40.7033, -73.9881],
  ['Williamsburg waterfront', 40.7207, -73.9628],
  ['Greenpoint, Manhattan Ave at the creek', 40.7378, -73.9551],
  ['Lower East Side, East River Park', 40.7172, -73.9757],
  ['Battery Park City', 40.7137, -74.0157],
  ['Central Park West at 86th', 40.7853, -73.9698],
  ['Fifth Ave at 79th', 40.7763, -73.9634],
  ['Central Park, Great Lawn', 40.7812, -73.9665],
  ['Prospect Park, Long Meadow', 40.6652, -73.9707],
  ['Greenwood Heights, 5th Ave', 40.6558, -73.9966],
  ['Harlem River at 145th', 40.8199, -73.9345],
  ['Mott Haven, 138th St', 40.8105, -73.9262],
  ['Randalls Island, Icahn Stadium', 40.7936, -73.9236],
  ['Wards Island footbridge', 40.7869, -73.9385],
  ['Yankee Stadium', 40.8296, -73.9262],
  ['Inwood, 207th St', 40.8653, -73.9189],
  ['Marble Hill', 40.8745, -73.9098],
  ['Washington Heights, 181st St', 40.8497, -73.9369],
  ['City Island Ave', 40.8473, -73.7866],
  ['Broad Channel', 40.6085, -73.8159],
  ['Rockaway Beach, Beach 90th St', 40.5882, -73.8138],
  ['Sunnyside Yards, Queens Blvd', 40.7459, -73.9372],
  ['Flushing Meadows, Unisphere', 40.7464, -73.8446],
  ['Coney Island', 40.5749, -73.9812],
  ['Sheepshead Bay', 40.5838, -73.9447],
  ['Gowanus, 9th St', 40.6709, -73.9945],
  ['Hunts Point', 40.8166, -73.8883],
  ['Co-op City', 40.8742, -73.8291],
  ['Throgs Neck', 40.8222, -73.8206],
  ['St. George Ferry Terminal', 40.6437, -74.0733],
  ['Snug Harbor', 40.6431, -74.1021],
  ['JFK, Howard Beach', 40.6612, -73.8301],
];

/** The same "random" spots on every run. */
function dice(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}
const random = dice(20_261_225);

interface Station {
  stop_name: string;
  borough: string;
  gtfs_latitude: string;
  gtfs_longitude: string;
}
const stations = await downloadJson<Station[]>(
  'stations.json',
  'https://data.ny.gov/resource/39hk-dx4f.json?$limit=1000',
);
const land = JSON.parse(await readFile(join(root, 'public/data/land.json'), 'utf8')) as {
  land: { id: string; rings: number[][] }[];
};
const { places } = JSON.parse(await readFile(join(root, 'public/data/places.json'), 'utf8')) as PlacesFile;

const spots: { name: string; lat: number; lon: number }[] = HARD.map(([name, lat, lon]) => ({ name, lat, lon }));
for (const [borough, count] of [
  ['M', 26],
  ['Bk', 18],
  ['Q', 13],
  ['Bx', 10],
  ['SI', 4],
] as const) {
  const here = stations.filter((s) => s.borough === borough);
  for (let i = 0; i < count; i++) {
    const [s] = here.splice(Math.floor(random() * here.length), 1);
    if (s) spots.push({ name: s.stop_name, lat: Number(s.gtfs_latitude), lon: Number(s.gtfs_longitude) });
  }
}
for (const [id, count] of [
  ['manhattan', 6],
  ['long-island', 18],
  ['bronx', 6],
  ['staten-island', 5],
] as const) {
  const flat = land.land.find((l) => l.id === id)?.rings[0] ?? [];
  const ring: Ring = [];
  for (let i = 0; i < flat.length; i += 2) ring.push([flat[i], flat[i + 1]] as Point);
  ring.push(ring[0] as Point);
  const [west, east] = [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[0]))];
  const [south, north] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))];
  for (let i = 0; i < count; ) {
    const at: Point = [west + random() * (east - west), south + random() * (north - south)];
    if (!inside(ring, at)) continue;
    spots.push({ name: `${id} ${++i}`, lat: at[1], lon: at[0] });
  }
}

const straight = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * M_LAT, (a.lon - b.lon) * M_LON);
const round = (n: number) => Number(n.toFixed(5));

interface Table {
  code: string;
  distances: (number | null)[][];
  sources: { distance: number }[];
  destinations: { distance: number }[];
}
const walks: { name: string; from: [number, number]; to: [lat: number, lon: number, meters: number][] }[] = [];
for (const [i, spot] of spots.entries()) {
  const near = places
    .map((place) => ({ place, d: straight(spot, place) }))
    .filter(({ d }) => d > 60 && d < FARTHEST)
    .sort((a, b) => a.d - b.d)
    .slice(0, PLACES_EACH)
    .map(({ place }) => place);
  if (!near.length) continue;
  const path = [spot, ...near].map(({ lat, lon }) => `${round(lon)},${round(lat)}`).join(';');
  const file = `walks/${String(i).padStart(3, '0')}.json`;
  if (process.argv.includes('--cached') && !existsSync(join(root, '.cache/geo', file))) continue;
  const started = Date.now();
  const text = await download(file, `${ROUTER}/${path}?sources=0&annotations=distance`);
  if (Date.now() - started > 60) await new Promise((r) => setTimeout(r, 1_300));
  const table = JSON.parse(text) as Table;
  // The router starts on the nearest mapped path. A long way off it is a different question, so those are left out.
  const start = table.sources[0]?.distance ?? 999;
  if (table.code !== 'Ok' || start > 80) continue;
  walks.push({
    name: spot.name,
    from: [round(spot.lat), round(spot.lon)],
    to: near.flatMap((place, n) => {
      const routed = table.distances[0]?.[n + 1];
      const end = table.destinations[n + 1]?.distance ?? 999;
      if (routed === null || routed === undefined || end > 80) return [];
      return [[round(place.lat), round(place.lon), Math.round(start + routed + end)] as [number, number, number]];
    }),
  });
}

// The router also takes ferries. Those are not walks, so wherever our own streets say it is a much longer way, ask it how
// it went and leave out the ones with a boat in them.
setStreets(JSON.parse(await readFile(join(root, 'public/data/streets.json'), 'utf8')) as StreetsFile);
let boats = 0;
for (const walk of walks) {
  const from = { lat: walk.from[0], lon: walk.from[1] };
  const dry: typeof walk.to = [];
  for (const to of walk.to) {
    const [lat, lon, meters] = to;
    if (walkBetween(from, { lat, lon }).meters > meters * 1.25 + 60) {
      const pair = `${from.lon},${from.lat};${lon},${lat}`;
      const file = `ways/${pair.replaceAll(/[;,]/g, '_')}.json`;
      if (process.argv.includes('--cached') && !existsSync(join(root, '.cache/geo', file))) continue;
      const started = Date.now();
      const text = await download(file, `${ROUTER.replace('table', 'route')}/${pair}?steps=true&overview=false`);
      if (Date.now() - started > 60) await new Promise((r) => setTimeout(r, 1_300));
      if (text.includes('"mode":"ferry"')) {
        boats++;
        continue;
      }
    }
    dry.push(to);
  }
  walk.to = dry;
}

await mkdir(join(root, 'tests/unit/ways'), { recursive: true });
await writeFile(
  join(root, 'tests/unit/ways/walks.json'),
  `[\n${walks.map((w) => `  ${JSON.stringify(w)}`).join(',\n')}\n]\n`,
);
console.log(
  `${walks.length} spots, ${walks.reduce((n, w) => n + w.to.length, 0)} walks, ${boats} ferry rides left out`,
);
