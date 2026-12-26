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

/**
 * What the app needs with no signal.
 *
 * Core is what the page itself loads, and the geography that search and the simple map can't do without. Extra is the full
 * map, the streets for exact walking times, and the rest.
 * `places.json` is in neither: it changes every day, and it must not make people download a "new version" every day.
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

  for (const file of walk(join(dist, 'assets')).sort()) {
    // Latin letters are on the page already. The other alphabets come when a name needs them.
    const needed = onPage.has(url(file)) || /[\\/]pages-[^\\/]+\.css$/.test(file);
    take(needed ? core : extra, file);
  }
  for (const name of geography(dist)) {
    take(name === 'search.json' || name === 'land.json' ? core : extra, join(dist, 'data', name));
  }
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
