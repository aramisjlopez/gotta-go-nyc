/**
 * The reports API on your own machine: the same files that run on Cloudflare, over an in-memory SQLite. `npm run dev` and
 * `npm run preview` use it. Nothing is kept after you stop.
 */
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import type { Env, Handler, ReportsStub } from '../../functions/_lib/api.ts';
import { type Sql, Store } from '../../workers/reports/src/store.ts';

/** The one method of `ctx.storage.sql` that the store uses, over Node's own SQLite. */
export function memorySql(): Sql {
  const db = new DatabaseSync(':memory:');
  return {
    exec(query, ...bindings) {
      if (!bindings.length && /;\s*\S/.test(query)) {
        db.exec(query);
        return { toArray: () => [] };
      }
      const rows = db.prepare(query).all(...bindings) as Record<string, unknown>[];
      return { toArray: () => rows };
    },
  };
}

/** The Durable Object, without the Durable Object. */
export function localStub(store = new Store(memorySql()), now = () => Date.now()): ReportsStub {
  return {
    report: async (report) => store.report(report, now()),
    suggest: async (suggestion) => store.suggest(suggestion, now()),
    summary: async () => JSON.stringify(store.summary(now())),
    digest: async () => store.digest(now()),
    settle: async (digest) => store.settle(digest),
  };
}

export function localEnv(stub: ReportsStub = localStub()): Env {
  return {
    REPORTS: { idFromName: () => 'nyc', get: () => stub },
    ASSETS: {
      async fetch() {
        const file = new URL('../../public/data/places.json', import.meta.url);
        const { places } = JSON.parse(readFileSync(file, 'utf8')) as { places: { id: string }[] };
        return Response.json(places.map(({ id }) => id));
      },
    },
    ...(process.env.DIGEST_TOKEN && { DIGEST_TOKEN: process.env.DIGEST_TOKEN }),
  };
}

type Methods = Partial<Record<`onRequest${'Get' | 'Post'}`, Handler>>;
const ROUTES: Record<string, () => Promise<Methods>> = {
  'api/reports': () => import('../../functions/api/reports.ts'),
  'api/suggestions': () => import('../../functions/api/suggestions.ts'),
  'api/digest': () => import('../../functions/api/digest.ts'),
};

let ours: Env | null = null;

export async function route(request: Request, base = '/', env?: Env): Promise<Response> {
  const path = new URL(request.url).pathname.slice(base.length).replace(/\/$/, '');
  const methods = await ROUTES[path]?.();
  const handler = request.method === 'POST' ? methods?.onRequestPost : methods?.onRequestGet;
  if (!handler) return new Response('Not found', { status: 404 });
  if (!env) {
    ours ??= localEnv();
    env = ours;
  }
  return handler({ request, env, waitUntil: () => {} });
}

/** Node's request in, Node's response out. */
export async function answer(request: IncomingMessage, response: ServerResponse, base = '/'): Promise<void> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of request) chunks.push(chunk as Uint8Array);
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) if (typeof value === 'string') headers.set(name, value);
  headers.set('cf-connecting-ip', request.socket.remoteAddress ?? '127.0.0.1');
  const method = request.method ?? 'GET';
  const url = `http://${request.headers.host ?? 'localhost'}${request.url ?? '/'}`;
  const body = method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks);
  const result = await route(new Request(url, { method, headers, body }), base);
  response.statusCode = result.status;
  result.headers.forEach((value, name) => {
    response.setHeader(name, value);
  });
  response.end(Buffer.from(await result.arrayBuffer()));
}
