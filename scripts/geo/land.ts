/**
 * Builds `public/data/land.json`: the shore and the larger parks, small enough to keep on the phone. The map uses it
 * when it has no connection.
 *
 *   node scripts/geo/land.ts [--fresh]
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { downloadJson } from './fetch.ts';
import {
  area,
  type Collection,
  dissolve,
  flat,
  inside,
  type Point,
  polygonsOf,
  type Ring,
  simplify,
} from './shapes.ts';

const OPEN_DATA = 'https://data.cityofnewyork.us/resource';

/** One point in each piece of land that people live on or visit, to give it its name. */
const NAMES: [id: string, name: string, at: Point][] = [
  ['manhattan', 'Manhattan', [-73.9712, 40.7831]],
  ['long-island', 'Brooklyn and Queens', [-73.8648, 40.6992]],
  ['bronx', 'The Bronx', [-73.8648, 40.8448]],
  ['staten-island', 'Staten Island', [-74.1502, 40.5795]],
  ['rockaway', 'The Rockaways', [-73.8162, 40.5862]],
  ['broad-channel', 'Broad Channel', [-73.8191, 40.6045]],
  ['roosevelt-island', 'Roosevelt Island', [-73.9508, 40.7614]],
  ['randalls-island', 'Randalls and Wards Islands', [-73.9237, 40.7932]],
  ['governors-island', 'Governors Island', [-74.0168, 40.6895]],
  ['city-island', 'City Island', [-73.7867, 40.8473]],
  ['liberty-island', 'Liberty Island', [-74.0452, 40.6896]],
  ['ellis-island', 'Ellis Island', [-74.0396, 40.6995]],
  ['rikers-island', 'Rikers Island', [-73.8823, 40.7916]],
  ['hart-island', 'Hart Island', [-73.7702, 40.8536]],
];

// Square meters. A corner that changes the outline by less than the detail is dropped; piers and coves stay.
const SMALLEST_ISLAND = 10_000;
const SHORE_DETAIL = 1_800;
const SMALLEST_PARK = 5; // acres
const SMALLEST_MARSH = 40; // acres; nobody finds their way by the small ones
/** A big park keeps its shape with fewer corners; a square the size of Union Square needs every one it has. */
const parkDetail = (ring: Ring) => Math.min(12_000, Math.max(2_200, Math.abs(area(ring)) / 60));

const boroughs = await downloadJson<Collection<{ boroname: string }>>(
  'boroughs.geojson',
  `${OPEN_DATA}/gthc-hcne.geojson?$limit=10`,
);
const parks = await downloadJson<Collection<{ signname: string; typecategory: string; acres: string }>>(
  'parks.geojson',
  `${OPEN_DATA}/enfh-gkve.geojson?$select=signname,typecategory,acres,multipolygon&$where=${encodeURIComponent(
    `acres >= ${SMALLEST_PARK}`,
  )}&$limit=5000`,
);

// Brooklyn and Queens are one island and Marble Hill is attached to the Bronx, so borders between boroughs go.
// Every outer ring has to run the same way round for the shared edges to cancel.
const turned = (ring: Ring, sign: number) => (area(ring) * sign < 0 ? ring.toReversed() : ring);
const pieces = dissolve(
  boroughs.features.flatMap((f) => polygonsOf(f).flatMap((rings) => rings.map((r, i) => turned(r, i ? -1 : 1)))),
);
const holes = pieces.filter((ring) => area(ring) < 0);
const shores = pieces.filter((ring) => area(ring) >= SMALLEST_ISLAND).sort((a, b) => area(b) - area(a));

const land: { id: string; name: string; rings: number[][] }[] = [];
const small: Ring[] = [];
for (const shore of shores) {
  const known = NAMES.find(([, , at]) => inside(shore, at));
  const ring = simplify(shore, SHORE_DETAIL);
  if (!known) {
    small.push(ring);
    continue;
  }
  const lakes = holes.filter((hole) => -area(hole) > SMALLEST_ISLAND && inside(shore, hole[0] as Point));
  land.push({ id: known[0], name: known[1], rings: [ring, ...lakes.map((l) => simplify(l, SHORE_DETAIL))].map(flat) });
}
const missing = NAMES.filter(([id]) => !land.some((l) => l.id === id));
if (missing.length) throw new Error(`No land found for ${missing.map(([id]) => id).join(', ')}`);
land.push({ id: 'small-islands', name: 'Small islands', rings: small.map(flat) });

const SKIP = new Set(['Parkway', 'Mall', 'Lot', 'Undeveloped']);
const green = parks.features
  .filter(({ properties: { typecategory, acres } }) => {
    return !SKIP.has(typecategory) && (typecategory !== 'Nature Area' || Number(acres) >= SMALLEST_MARSH);
  })
  .map((f) => {
    const outlines = polygonsOf(f).map((polygon) => polygon[0] as Ring);
    const biggest = Math.max(...outlines.map((ring) => Math.abs(area(ring))));
    return {
      name: f.properties.signname,
      acres: Number(f.properties.acres),
      // Roads cut parks into many slivers. The ones too small to see next to the rest are left out.
      rings: outlines
        .filter((ring) => Math.abs(area(ring)) >= Math.max(SMALLEST_ISLAND, biggest * 0.05))
        .map((ring) => flat(simplify(ring, parkDetail(ring)))),
    };
  })
  .filter((park) => park.rings.length)
  .sort((a, b) => b.acres - a.acres)
  .map(({ name, rings }) => ({ name, rings }));

const out = join(import.meta.dirname, '../../public/data/land.json');
const json = JSON.stringify({ land, parks: green });
await writeFile(out, `${json}\n`);
const corners = (list: { rings: number[][] }[]) => list.flatMap((l) => l.rings).reduce((n, r) => n + r.length / 2, 0);
console.log(
  `land.json: ${land.length} pieces of land (${corners(land)} corners), ${green.length} parks (${corners(green)} corners), ` +
    `${(gzipSync(json).length / 1024).toFixed(1)} KB gzip`,
);
