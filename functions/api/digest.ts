/**
 * GET  /api/digest   what a maintainer should look at
 * POST /api/digest   the same back, once it has reached them, so it is not sent twice
 *
 * For the daily workflow (.github/workflows/digest.yml) and nobody else: it needs the secret DIGEST_TOKEN.
 */
import type { Digest } from '../../workers/reports/src/store.ts';
import { type Env, type Handler, json, problem, storage } from '../_lib/api.ts';

/** Compares hashes, so that the time it takes says nothing about how much of the token was right. */
async function allowed(request: Request, env: Env): Promise<boolean> {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!env.DIGEST_TOKEN || env.DIGEST_TOKEN.length < 24 || !token) return false;
  const digest = async (text: string) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [ours, theirs] = await Promise.all([digest(env.DIGEST_TOKEN), digest(token)]);
  return ours.every((byte, i) => byte === theirs[i]);
}

export const onRequestGet: Handler = async ({ request, env }) => {
  if (!(await allowed(request, env))) return problem(401, 'Not for you.');
  const store = storage(env);
  if (!store) return problem(501, 'This copy of the site has no reports.');
  try {
    return json(await store.digest());
  } catch {
    return problem(503, 'Reports are resting.');
  }
};

export const onRequestPost: Handler = async ({ request, env }) => {
  if (!(await allowed(request, env))) return problem(401, 'Not for you.');
  const store = storage(env);
  if (!store) return problem(501, 'This copy of the site has no reports.');
  const body = (await request.json().catch(() => null)) as Partial<Digest> | null;
  if (!Array.isArray(body?.suggestions) || !Array.isArray(body.places)) return problem(400, 'Send the digest back.');
  try {
    await store.settle({ suggestions: body.suggestions.map(({ id }) => Number(id)), places: body.places });
    return json({ ok: true });
  } catch {
    return problem(503, 'Reports are resting.');
  }
};
