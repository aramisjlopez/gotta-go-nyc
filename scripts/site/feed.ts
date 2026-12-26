/**
 * The open data, in the formats other people's tools read.
 *
 *   node scripts/site/feed.ts [folder]    writes the data feed that GitHub Pages serves (default: feed/)
 *
 * Phones that have the app look here for a newer list. So a fix that was merged a minute ago reaches people even when the
 * site itself has not been deployed again.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Place, PlacesFile } from '../../src/lib/types.ts';
import { checkPlaces } from '../../src/lib/validate.ts';
import { html } from './html.ts';
import * as words from './words.ts';

export function geojson(file: PlacesFile): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    generated: file.generated,
    license: 'https://opendatacommons.org/licenses/odbl/1-0/',
    features: file.places.map(({ lat, lon, ...properties }) => ({
      type: 'Feature',
      id: properties.id,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties,
    })),
  });
}

const COLUMNS: Record<string, (place: Place) => string | number | undefined> = {
  id: ({ id }) => id,
  name: ({ name }) => name,
  kind: ({ kind }) => kind,
  lat: ({ lat }) => lat,
  lon: ({ lon }) => lon,
  borough: ({ borough }) => borough,
  neighborhood: ({ hood }) => hood,
  address: ({ address }) => address,
  find: ({ find }) => find,
  access: ({ access }) => access,
  access_note: ({ accessNote }) => accessNote,
  status: ({ status }) => status,
  status_note: ({ statusNote }) => statusNote,
  hours: ({ hours }) =>
    hours
      ? words
          .week(hours.week)
          .map(({ days, text }) => `${days}: ${text}`)
          .join('; ')
      : undefined,
  step_free: ({ stepFree }) => stepFree ?? undefined,
  changing_table: ({ changing }) => changing ?? undefined,
  gender: ({ gender }) => gender ?? undefined,
  trust: ({ trust }) => trust,
  sources: ({ sources }) => sources.map(({ id }) => id).join(' '),
  checked: ({ sources }) =>
    sources
      .map(({ checked }) => checked)
      .sort()
      .at(-1),
  updated: ({ updated }) => updated,
};

/** Spreadsheets run a cell that starts with one of these as a formula. A place name never gets to do that. */
function cell(value: string | number | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csv(file: PlacesFile): string {
  const rows = file.places.map((place) => Object.values(COLUMNS).map((read) => cell(read(place))));
  return `${[Object.keys(COLUMNS), ...rows].map((row) => row.join(',')).join('\r\n')}\r\n`;
}

function landing(file: PlacesFile): string {
  const size = (text: string) => `${Math.round(Buffer.byteLength(text) / 1024)} KB`;
  const count = file.places.filter(({ status }) => status !== 'gone').length;
  const files = [
    { name: 'places.json', what: 'Everything we know, in the shape the app uses', size: size(JSON.stringify(file)) },
    { name: 'places.geojson', what: 'The same, for maps', size: size(geojson(file)) },
    { name: 'places.csv', what: 'The main facts, for spreadsheets', size: size(csv(file)) },
    { name: 'version.json', what: 'When the list was made. Look here first, it is tiny', size: '1 KB' },
  ];
  return `<!doctype html>\n${html`<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Free bathrooms in New York City: open data</title>
<meta name="description" content="${count} free public bathrooms in New York City as open data, checked every day." />
<meta name="color-scheme" content="light dark" />
<style>
body { max-width: 40rem; margin: 0 auto; padding: 2rem 1rem 4rem; font: 400 1.0625rem/1.55 system-ui, sans-serif; }
h1 { font-size: 1.75rem; line-height: 1.2; text-wrap: balance; }
a { color: inherit; text-underline-offset: 0.2em; }
.go { display: inline-block; padding: 0.75rem 1.25rem; border-radius: 0.75rem; background: #17181c; color: #fff; font-weight: 600; text-decoration: none; }
li { margin: 0.75rem 0; }
code { font-size: 0.95em; }
@media (prefers-color-scheme: dark) { .go { background: #fccc0a; color: #17181c; } }
</style>
</head>
<body>
<h1>Free bathrooms in New York City, as open data</h1>
<p>${count} places. This list was made on ${words.date(file.generated)}.</p>
<p><a class="go" href="https://gottagonyc.pages.dev/">Find the nearest one</a></p>
<h2>Files</h2>
<ul>${files.map(({ name, what, size: kb }) => html`<li><a href="${name}"><code>${name}</code></a>, ${kb}<br />${what}.</li>`)}</ul>
<p>Any page may load them. Please keep a copy instead of asking on every visit: the list changes once a day at most.</p>
<h2>License</h2>
<p><a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License 1.0</a>. Say where it comes from: "Gotta Go NYC, with data from NYC Open Data, the MTA, the city's libraries and OpenStreetMap contributors". <a href="https://github.com/aramisjlopez/gotta-go-nyc/blob/main/data/LICENSE.md">The terms of each source</a>.</p>
<p><a href="https://github.com/aramisjlopez/gotta-go-nyc">Code, documentation and how to add a place</a></p>
</body>
</html>`}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8');
  const file = checkPlaces(JSON.parse(source));
  if (!file) {
    console.error('public/data/places.json is not a valid list of places. Run "npm run data:check" to see why.');
    process.exit(1);
  }
  const folder = resolve(process.argv[2] ?? 'feed');
  mkdirSync(folder, { recursive: true });
  const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
  write('places.json', source);
  write('places.geojson', geojson(file));
  write('places.csv', csv(file));
  write('version.json', JSON.stringify({ generated: file.generated, places: file.places.length }));
  write('index.html', landing(file));
  write('.nojekyll', '');
  console.log(`${file.places.length} places in ${folder}`);
}
