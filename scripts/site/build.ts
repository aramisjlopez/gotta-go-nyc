/**
 * The second half of `npm run build`. Vite has just written the app to `dist/`. This adds everything around it:
 *
 * - a page for every place, neighborhood and borough, the 404 page, the sitemap,
 * - `/app/`, the bare page the offline worker keeps, and the worker itself,
 * - `/data/version.json` and `/data/ids.json`, two short answers about the list,
 * - the hash of the one inline script in the security headers.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setStreets } from '../../src/lib/streets.ts';
import { checkPlaces } from '../../src/lib/validate.ts';
import { base } from './base.ts';
import { esc, fillApp, html, squeeze, withHead, withoutApp } from './html.ts';
import { home, pages, SITE } from './pages.ts';
import { buildWorker } from './worker.ts';

const started = performance.now();
const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = join(root, 'dist');

const read = (path: string) => readFileSync(join(dist, path), 'utf8');
function write(path: string, text: string): void {
  const file = join(dist, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html is missing. Run "npm run build", which starts with Vite.');
  process.exit(1);
}

const file = checkPlaces(JSON.parse(read('data/places.json')));
if (!file) {
  console.error('public/data/places.json is not a valid list of places. Run "npm run data:check" to see why.');
  process.exit(1);
}

// ---- the page everything is poured into --------------------------------------------------------------------------------

const template = squeeze(read('index.html'));
const css = readFileSync(join(root, 'scripts/site/pages.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/ ?([{};,>]) ?/g, '$1');
const cssName = `assets/pages-${createHash('sha256').update(css).digest('base64url').slice(0, 8)}.css`;
write(cssName, css);
const stylesheet = html`<link rel="stylesheet" href="${base}${cssName}" />`;

// The bare app page. The worker serves it for every address, so nothing that changes with the list may be in it.
write(
  'app/index.html',
  template.replace('</head>', () => '<meta name="robots" content="noindex" /></head>'),
);

// ---- pages -------------------------------------------------------------------------------------------------------------

// With the streets, "about 7 minutes on foot" is measured along real sidewalks and not guessed from the distance.
if (existsSync(join(dist, 'data/streets.json'))) setStreets(JSON.parse(read('data/streets.json')));

const list = pages(file, base);
const canonical = (path: string) => `${SITE}/${path}/`;
for (const page of list) {
  const head = withHead(page.plain ? withoutApp(template) : template, {
    title: page.title,
    description: page.description,
    canonical: canonical(page.path),
    extra: html`${stylesheet}${page.extra}`,
    hidden: page.hidden,
  });
  write(page.path === '404' ? '404.html' : `${page.path}/index.html`, squeeze(fillApp(head, page.body)));
}

const { noscript, extra } = home(file, base);
write(
  'index.html',
  template.replace('</head>', () => `${stylesheet}${extra}</head>`).replace('</body>', () => `${noscript}</body>`),
);

const sitemap = [{ path: '', updated: file.generated.slice(0, 10) }, ...list.filter((page) => !page.hidden)]
  .map(({ path, updated }) => {
    const loc = esc(path ? canonical(path) : `${SITE}/`);
    return `<url><loc>${loc}</loc>${updated ? `<lastmod>${updated}</lastmod>` : ''}</url>`;
  })
  .join('\n');
write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap}\n</urlset>\n`,
);

// ---- data --------------------------------------------------------------------------------------------------------------

// A few bytes that say whether there is anything new, so phones don't download the list to find out.
write('data/version.json', JSON.stringify({ generated: file.generated, places: file.places.length }));
// The reports API takes reports for these and nothing else.
write('data/ids.json', JSON.stringify(file.places.filter(({ status }) => status !== 'gone').map(({ id }) => id)));

// ---- headers -----------------------------------------------------------------------------------------------------------

const scripts = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] as string);
if (scripts.length !== 1) {
  console.error(`index.html should have one inline script, the theme. It has ${scripts.length}.`);
  process.exit(1);
}
const hash = `'sha256-${createHash('sha256')
  .update(scripts[0] as string)
  .digest('base64')}'`;
const headers = read('_headers');
if (!headers.includes('INLINE_SCRIPT_HASH;')) {
  console.error('public/_headers has no INLINE_SCRIPT_HASH to fill in.');
  process.exit(1);
}
write('_headers', headers.replace('INLINE_SCRIPT_HASH;', `${hash};`));

// ---- offline worker, last, because it names every file above -----------------------------------------------------------

const app = await buildWorker(dist, base);
console.log(
  `${list.length + 1} pages, ${app.core.length + app.extra.length} files for offline use, version ${app.version}, ${Math.round(performance.now() - started)} ms`,
);
