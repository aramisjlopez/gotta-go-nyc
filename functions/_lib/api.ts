/**
 * What the three API files share. Every check that can be done without the storage is done here first: the storage and the
 * number of requests a day are free, limited, and shared with other sites.
 */
import type { Answer, Digest, NewReport, NewSuggestion } from '../../workers/reports/src/store.ts';

/** The methods of the Durable Object in `workers/reports`, as seen from here. */
export interface ReportsStub {
  report(report: NewReport): Promise<Answer>;
  suggest(suggestion: NewSuggestion): Promise<Answer>;
  summary(): Promise<string>;
  digest(): Promise<Digest>;
  settle(digest: { suggestions: number[]; places: Digest['places'] }): Promise<void>;
}

export interface Env {
  /** Missing on a copy of the site without the companion Worker. */
  REPORTS?: { idFromName(name: string): unknown; get(id: unknown, options?: { locationHint?: string }): ReportsStub };
  /** The static files of the site itself. */
  ASSETS: { fetch(request: Request | URL | string): Promise<Response> };
  /** Lets the daily digest in. Without it the digest is closed. */
  DIGEST_TOKEN?: string;
}

export interface Context {
  request: Request;
  env: Env;
  waitUntil(work: Promise<unknown>): void;
}

export type Handler = (context: Context) => Promise<Response> | Response;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

export const problem = (status: number, error: string, headers?: Record<string, string>) =>
  json({ error }, status, headers);

/** One object for the whole city, near the city. `null` when this copy of the site has none. */
export function storage(env: Env): ReportsStub | null {
  if (!env.REPORTS) return null;
  return env.REPORTS.get(env.REPORTS.idFromName('nyc'), { locationHint: 'enam' });
}

export const addressOf = (request: Request) => request.headers.get('cf-connecting-ip') ?? '0.0.0.0';

// ---- a first brake, in memory. The real limits are in the storage. ---------------------------------------------------

const taps = new Map<string, { count: number; since: number }>();

export function tooFast(address: string, now = Date.now(), perMinute = 10): boolean {
  if (taps.size > 5000) taps.clear();
  const seen = taps.get(address);
  if (!seen || now - seen.since > 60_000) {
    taps.set(address, { count: 1, since: now });
    return false;
  }
  seen.count += 1;
  return seen.count > perMinute;
}

/** The body of a request that came from our own page, or the answer to send instead. */
export async function ownJson(request: Request, most = 2048): Promise<Record<string, unknown> | Response> {
  // A browser always says where a POST comes from. Another site can't send reports through its visitors.
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) return problem(403, 'Only the app itself can send this.');
  if (!request.headers.get('content-type')?.startsWith('application/json')) return problem(415, 'Send JSON.');
  if (Number(request.headers.get('content-length') ?? 0) > most) return problem(413, 'Too long.');
  if (tooFast(addressOf(request))) return problem(429, 'Too many at once.', { 'retry-after': '60' });
  const text = await request.text();
  if (text.length > most) return problem(413, 'Too long.');
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // Falls through to the same answer.
  }
  return problem(400, 'That is not JSON we can read.');
}

/** What the storage said, as an answer to the phone. */
export function answered(answer: Answer): Response {
  if (answer === 'ok') return json({ ok: true }, 201);
  // Nothing new, nothing wrong. The phone can stop asking.
  if (answer === 'again') return json({ ok: true, again: true });
  if (answer === 'limit') return problem(429, 'That is all we can take from you today. Thank you.');
  return problem(503, 'That is all we can take today. Please use the form on GitHub.');
}

let known: { ids: Set<string>; at: number } | null = null;

/** Every place this version of the site knows. Read from our own files once in ten minutes. */
export async function isKnown(id: string, { env, request }: Context, now = Date.now()): Promise<boolean> {
  if (!known || now - known.at > 600_000) {
    const response = await env.ASSETS.fetch(new URL('/data/ids.json', request.url));
    if (!response.ok) throw new Error(`ids.json: ${response.status}`);
    known = { ids: new Set((await response.json()) as string[]), at: now };
  }
  return known.ids.has(id);
}

/** For tests, which start from nothing each time. */
export function forget(): void {
  known = null;
  taps.clear();
}
