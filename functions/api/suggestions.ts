/**
 * POST /api/suggestions   { "name": "...", "how": "...", "lat": 40.7, "lon": -74.0 }
 *
 * A bathroom we don't have yet. It waits for the daily digest, which a person reads. It is never shown as it is.
 */
import { addressOf, answered, type Handler, json, ownJson, problem, storage } from '../_lib/api.ts';
import { inCity } from '../_lib/city.ts';

/** One line, no control characters, no invisible ones that turn text around. */
export const tidy = (value: unknown, most: number): string =>
  typeof value === 'string'
    ? value
        .normalize('NFC')
        .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, most)
    : '';

export const onRequestPost: Handler = async ({ request, env }) => {
  const store = storage(env);
  if (!store) return problem(501, 'This copy of the site has no inbox.');
  const body = await ownJson(request, 4096);
  if (body instanceof Response) return body;

  // A field that people never see. Only a program fills it in, and it may believe that it worked.
  if (body.website) return json({ ok: true }, 201);

  const name = tidy(body.name, 100);
  const how = tidy(body.how, 600);
  const { lat, lon } = body;
  if (name.length < 3) return problem(400, 'What is the place called?');
  if (how.length < 3) return problem(400, 'How do you find it and get in?');
  if (typeof lat !== 'number' || typeof lon !== 'number' || !inCity(lat, lon)) {
    return problem(400, 'That spot is not in the five boroughs.');
  }
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  try {
    return answered(await store.suggest({ name, how, lat: round(lat), lon: round(lon), address: addressOf(request) }));
  } catch {
    return problem(503, 'Could not keep that just now. Try again later.', { 'retry-after': '300' });
  }
};
