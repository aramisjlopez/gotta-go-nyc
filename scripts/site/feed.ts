/**
 * The open data feed that GitHub Pages serves: the files the data build wrote, a tiny `version.json`, and a page that says
 * what they are.
 *
 *   node scripts/site/feed.ts [folder]    default: feed/
 *
 * Phones that have the app look here for a newer list. So a fix that was merged a minute ago reaches people even when the
 * site itself has not been deployed again.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PlacesFile } from '../../src/lib/types.ts';
import { checkPlaces } from '../../src/lib/validate.ts';
import { html } from './html.ts';
import * as words from './words.ts';

/** In the order the page shows them. */
const FILES = [
  { name: 'places.json', what: 'Everything we know, in the shape the app uses' },
  { name: 'places.geojson', what: 'The same, for maps' },
  { name: 'places.csv', what: 'The same, for spreadsheets' },
];

export function landing(file: PlacesFile, sizes: Record<string, number>): string {
  const count = file.places.filter(({ status }) => status !== 'gone').length;
  const files = [
    ...FILES.filter(({ name }) => sizes[name]).map(({ name, what }) => ({
      name,
      what,
      size: `${Math.round((sizes[name] ?? 0) / 1024).toLocaleString('en-US')} KB`,
    })),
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
  const sizes: Record<string, number> = {};
  for (const { name } of FILES) {
    const from = fileURLToPath(new URL(`../../public/data/${name}`, import.meta.url));
    if (!existsSync(from)) continue;
    copyFileSync(from, join(folder, name));
    sizes[name] = statSync(from).size;
  }
  writeFileSync(
    join(folder, 'version.json'),
    JSON.stringify({ generated: file.generated, places: file.places.length }),
  );
  writeFileSync(join(folder, 'index.html'), landing(file, sizes));
  console.log(`${file.places.length} places in ${folder}`);
}
