/**
 * `npm run preview`: the built site on your machine, the way Cloudflare Pages serves it. Same security headers, same clean
 * addresses, same 404 page, and a reports API that forgets everything when you stop.
 *
 *   node scripts/site/serve.ts [--port 4173] [--host 127.0.0.1] [--dir dist]
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { answer } from './api.ts';

const base = process.env.BASE_PATH ?? '/';
const flag = (name: string, fallback: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return (at > 0 && process.argv[at + 1]) || fallback;
};
const port = Number(flag('port', process.env.PORT ?? '4173'));
const host = flag('host', '127.0.0.1');
const dist = resolve(flag('dir', fileURLToPath(new URL('../../dist', import.meta.url))));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pbf': 'application/x-protobuf',
};
const SMALLER = /^(text|application)\/(html|javascript|css|json|geo\+json|manifest\+json|csv|xml|plain)|svg/;

/** The rules in `_headers`: an address pattern, then indented `Name: value` lines. */
export function readHeaders(text: string): { pattern: RegExp; headers: [string, string][] }[] {
  const rules: { pattern: RegExp; headers: [string, string][] }[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (/^\s/.test(line)) {
      const [, name, value] = line.match(/^\s+([^:]+):\s*(.*?)\s*$/) ?? [];
      if (name && value !== undefined) rules.at(-1)?.headers.push([name, value]);
    } else {
      const pattern = line
        .trim()
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replaceAll('*', '.*');
      rules.push({ pattern: new RegExp(`^${pattern}$`), headers: [] });
    }
  }
  return rules;
}

if (!existsSync(join(dist, '_headers'))) {
  console.error('There is no site to show yet. Run "npm run build" first.');
  process.exit(1);
}
const rules = readHeaders(readFileSync(join(dist, '_headers'), 'utf8'));

createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? host}`);
  if (url.pathname.startsWith(`${base}api/`)) {
    answer(request, response, base).catch((error: unknown) => {
      console.error(error);
      response.writeHead(500).end();
    });
    return;
  }
  if (!url.pathname.startsWith(base)) {
    response.writeHead(302, { location: base }).end();
    return;
  }

  const path = decodeURIComponent(`/${url.pathname.slice(base.length)}`);
  for (const { pattern, headers } of rules) {
    if (pattern.test(path)) for (const [name, value] of headers) response.setHeader(name, value);
  }
  if (!response.hasHeader('cache-control')) response.setHeader('cache-control', 'public, max-age=0, must-revalidate');

  let file = normalize(join(dist, path));
  if (!file.startsWith(dist + sep) && file !== dist && file !== dist + sep) file = join(dist, '404.html');
  let status = 200;
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith('/')) {
      response.writeHead(308, { location: `${url.pathname}/${url.search}` }).end();
      return;
    }
    file = join(file, 'index.html');
  }
  if (!existsSync(file) || path === '/_headers' || path === '/_routes.json') {
    status = 404;
    file = join(dist, '404.html');
  }

  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  response.statusCode = status;
  response.setHeader('content-type', type);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  const stream = createReadStream(file);
  if (SMALLER.test(type) && request.headers['accept-encoding']?.includes('gzip')) {
    response.setHeader('content-encoding', 'gzip');
    stream.pipe(createGzip({ level: 5 })).pipe(response);
  } else {
    stream.pipe(response);
  }
}).listen(port, host, () => {
  console.log(`http://${host}:${port}${base}`);
});
