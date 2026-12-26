/** Builds `src/sw/sw.ts` to `/sw.js` and tells it which files make up this version of the app. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/** Origins the map loads from. Keep in step with `connect-src` in `public/_headers`. */
export const MAP_ORIGINS = ['https://tiles.openfreemap.org'];

export interface AppFiles {
  version: string;
  base: string;
  shell: string;
  core: string[];
  extra: string[];
  mapOrigins: string[];
}

function walk(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** The files in `/data/` that are part of the app and not the list: they change when we release, not every day. */
export function geography(dist: string): string[] {
  const list = new Set(['places.json', 'version.json', 'ids.json']);
  const folder = join(dist, 'data');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json') && !list.has(name))
    .sort();
}

/** What people miss most without a signal comes first: finding a street, seeing where they are, exact walking times. */
const ORDER = ['search.json', 'land.json', 'streets.json'];
const place = (name: string) => (ORDER.includes(name) ? ORDER.indexOf(name) : ORDER.length);

/**
 * What the app needs with no signal.
 *
 * Core is what the page itself loads first. Extra is fetched later, in this order: small pieces of the app such as the
 * search box, the geography, the map, letters and pictures.
 * `places.json` is in neither: it changes every day, and it must not make people download a "new version" every day. The
 * worker keeps it on its own.
 */
export function appFiles(dist: string, base: string): AppFiles {
  const shellFile = join(dist, 'app', 'index.html');
  const shellHtml = readFileSync(shellFile, 'utf8');
  const url = (file: string) => base + relative(dist, file).replaceAll('\\', '/');
  const onPage = new Set([...shellHtml.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map((match) => match[1]));

  const core: string[] = [];
  const extra: string[] = [];
  const hash = createHash('sha256').update(shellHtml);
  const take = (list: string[], file: string) => {
    list.push(url(file));
    hash.update(url(file)).update(readFileSync(file));
  };

  // Styles of the pages that are written at build time are not needed: without a signal, the app stands in for them.
  const assets = walk(join(dist, 'assets'))
    .filter((file) => !/[\\/]pages-[^\\/]+\.css$/.test(file))
    .sort();
  const isFirst = (file: string) => onPage.has(url(file));
  const isMap = (file: string) => /[\\/](maplibre|map|gl)[^\\/]*$/.test(file);
  const isCode = (file: string) => /\.m?js$/.test(file);
  const data = geography(dist)
    .sort((a, b) => place(a) - place(b))
    .map((name) => join(dist, 'data', name));

  for (const file of assets.filter(isFirst)) take(core, file);
  const later = assets.filter((file) => !isFirst(file));
  for (const file of later.filter((file) => isCode(file) && !isMap(file))) take(extra, file);
  for (const file of data) take(extra, file);
  for (const file of later.filter(isMap)) take(extra, file);
  for (const file of later.filter((file) => !isCode(file) && !isMap(file))) take(extra, file);
  for (const folder of ['map', 'brand']) for (const file of walk(join(dist, folder)).sort()) take(extra, file);

  return {
    version: hash.digest('hex').slice(0, 12),
    base,
    shell: `${base}app/`,
    core,
    extra,
    mapOrigins: MAP_ORIGINS,
  };
}

export async function buildWorker(dist: string, base: string): Promise<AppFiles> {
  const app = appFiles(dist, base);
  await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    define: { __APP__: JSON.stringify(app) },
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: 'es2022',
      rolldownOptions: {
        input: fileURLToPath(new URL('../../src/sw/sw.ts', import.meta.url)),
        output: { format: 'iife', entryFileNames: 'sw.js' },
      },
    },
  });
  return app;
}
