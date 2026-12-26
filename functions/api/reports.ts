/**
 * GET  /api/reports   what people said in the last two days, by place id
 * POST /api/reports   { "id": "bryant-park", "kind": "closed", "ago": 0 }
 *
 * docs/API.md describes both. When a "closed" counts is decided in workers/reports/src/store.ts.
 */
import type { ReportKind } from '../../src/lib/types.ts';
import {
  addressOf,
  answered,
  type Context,
  type Handler,
  isKnown,
  json,
  ownJson,
  problem,
  storage,
} from '../_lib/api.ts';

const KINDS: ReportKind[] = ['open', 'closed', 'dirty', 'wrong'];

/** Long enough to protect the storage, short enough for the next person at the door. */
const FRESH = 60_000;
/** After a failure, leave the storage alone for a while. */
const REST = 120_000;

/** A report that waited longer than this for a signal is history. */
const TOO_OLD = 12 * 60;

let memo: { body: string; at: number } | null = null;
let failed = 0;

/** Cloudflare's own cache, shared by everyone near the same data center. Not every address has it. */
const shared = () => (globalThis as { caches?: { default?: Cache } }).caches?.default;
const keyFor = (request: Request) => new Request(new URL('/api/reports', request.url).href);

const share = (body: string) => json(body, 200, { 'cache-control': 'public, max-age=60' });

export const onRequestGet: Handler = async ({ request, env, waitUntil }) => {
  const now = Date.now();
  if (memo && now - memo.at < FRESH) return share(memo.body);
  const store = storage(env);
  if (!store) return problem(501, 'This copy of the site has no reports.', { 'cache-control': 'public, max-age=3600' });
  if (now - failed < REST) return problem(503, 'Reports are resting.', { 'cache-control': 'public, max-age=60' });

  const cache = shared();
  const kept = await cache?.match(keyFor(request)).catch(() => undefined);
  if (kept) return kept;
  try {
    const body = await store.summary();
    memo = { body, at: now };
    if (cache) waitUntil(cache.put(keyFor(request), share(body)).catch(() => {}));
    return share(body);
  } catch {
    failed = now;
    return problem(503, 'Reports are resting.', { 'cache-control': 'public, max-age=60' });
  }
};

export const onRequestPost: Handler = async (context: Context) => {
  const { request, env, waitUntil } = context;
  const store = storage(env);
  if (!store) return problem(501, 'This copy of the site has no reports.');
  const body = await ownJson(request);
  if (body instanceof Response) return body;

  const { id, kind, ago = 0 } = body;
  if (typeof id !== 'string' || id.length > 120 || !KINDS.includes(kind as ReportKind)) {
    return problem(400, 'Say which place, and open, closed, dirty or wrong.');
  }
  if (typeof ago !== 'number' || !(ago >= 0) || ago > TOO_OLD) return problem(400, 'That was too long ago.');
  try {
    if (!(await isKnown(id, context))) return problem(404, 'We do not know that place.');
    const answer = await store.report({ place: id, kind: kind as ReportKind, address: addressOf(request), ago });
    if (answer === 'ok') {
      memo = null;
      const gone = shared()?.delete(keyFor(request));
      if (gone) waitUntil(gone.catch(() => {}));
    }
    return answered(answer);
  } catch {
    return problem(503, 'Could not keep that just now. Try again later.', { 'retry-after': '300' });
  }
};

/** For tests, which start from nothing each time. */
export function forget(): void {
  memo = null;
  failed = 0;
}
