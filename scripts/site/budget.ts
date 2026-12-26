/**
 * The size budget. Runs at the end of `npm run build` and fails when the site has become too heavy for one bar of signal.
 *
 * Numbers are KB after gzip, which is what travels. If your change needs more, make something else smaller first. If that
 * is not possible, raise the number here in the same pull request and say why.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { geography } from './worker.ts';

const dist = fileURLToPath(new URL('../../dist', import.meta.url));

export interface Line {
  what: string;
  why: string;
  limit: number;
  files: string[];
}

/** What the browser has to have before it can answer "where is the nearest one": code and styles named on the page. */
function onPage(html: string, ending: string): string[] {
  const names = [...html.matchAll(/(?:src|href)="[^"]*\/(assets\/[^"]+)"/g)].map((match) => match[1] as string);
  return [...new Set(names.filter((name) => name.endsWith(ending)))];
}

export function budget(folder: string): Line[] {
  const html = readFileSync(join(folder, 'app/index.html'), 'utf8');
  const assets = readdirSync(join(folder, 'assets')).map((name) => `assets/${name}`);
  const first = onPage(html, '.js');
  const isMap = (name: string) => /\/(maplibre|map|gl)[^/]*\.m?js$/.test(name);
  const code = (name: string) => /\.m?js$/.test(name);
  return [
    { what: 'First load, code', why: 'the page is blank until it has run', limit: 75, files: first },
    { what: 'First load, styles', why: 'nothing is drawn without them', limit: 16, files: onPage(html, '.css') },
    {
      what: 'The list of places',
      why: 'the answer itself: every row is downloaded by everyone',
      limit: 190,
      files: ['data/places.json'],
    },
    {
      what: 'Search and geography',
      why: 'kept on the phone for searching with no signal',
      limit: 110,
      files: geography(folder)
        .filter((name) => name !== 'streets.json')
        .map((name) => `data/${name}`),
    },
    {
      what: 'The streets',
      why: 'for exact walking times: loaded in the background, once',
      limit: 210,
      files: ['data/streets.json'],
    },
    {
      what: 'The map, code',
      why: 'loaded after the answer is on screen, and kept',
      // MapLibre and its worker are 394 of these.
      limit: 430,
      files: assets.filter((name) => code(name) && isMap(name) && !first.includes(name)),
    },
    {
      what: 'Everything else, code',
      why: 'parts that load when they are opened',
      limit: 60,
      files: assets.filter((name) => code(name) && !isMap(name) && !first.includes(name)),
    },
    { what: 'Offline worker', why: 'checked on every visit', limit: 8, files: ['sw.js'] },
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const kb = (name: string) => gzipSync(readFileSync(join(dist, name)), { level: 9 }).length / 1024;
  const over: string[] = [];
  for (const { what, why, limit, files } of budget(dist)) {
    const there = files.filter((name) => existsSync(join(dist, name)));
    const size = there.reduce((sum, name) => sum + kb(name), 0);
    const ok = size <= limit;
    console.log(`${ok ? '  ' : '! '}${what.padEnd(24)}${size.toFixed(1).padStart(7)} KB of ${limit}`);
    if (!ok) {
      const biggest = there
        .map((name) => ({ name, size: kb(name) }))
        .sort((a, b) => b.size - a.size)
        .slice(0, 5)
        .map(({ name, size: part }) => `    ${part.toFixed(1)} KB  ${name}`);
      over.push(`${what} is ${(size - limit).toFixed(1)} KB over its limit (${why}):\n${biggest.join('\n')}`);
    }
  }
  if (over.length) {
    console.error(`\nToo big.\n\n${over.join('\n\n')}\n\nThe limits and what to do are in scripts/site/budget.ts.`);
    process.exit(1);
  }
}
