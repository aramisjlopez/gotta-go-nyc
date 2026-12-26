import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Env, forget as forgetShared, type ReportsStub } from '../../../functions/_lib/api.ts';
import { inCity } from '../../../functions/_lib/city.ts';
import { forget as forgetReports } from '../../../functions/api/reports.ts';
import { localStub, route } from '../../../scripts/site/api.ts';
import { ORIGIN } from './fakes.ts';

const TOKEN = 'a-long-secret-for-the-daily-digest';

let stub: ReportsStub;
let env: Env;
let asked: number;

beforeEach(() => {
  forgetShared();
  forgetReports();
  asked = 0;
  const real = localStub();
  const counted = <T extends (...args: never[]) => unknown>(work: T) =>
    ((...args: never[]) => {
      asked += 1;
      return work(...args);
    }) as unknown as T;
  stub = {
    report: counted(real.report),
    suggest: counted(real.suggest),
    summary: counted(real.summary),
    digest: counted(real.digest),
    settle: counted(real.settle),
  };
  env = {
    REPORTS: { idFromName: () => 'nyc', get: () => stub },
    ASSETS: { fetch: async () => Response.json(['bryant-park', 'a', 'b', 'c', 'd', 'e', 'f']) },
    DIGEST_TOKEN: TOKEN,
  };
});

const get = (path: string, headers: Record<string, string> = {}, using = env) =>
  route(new Request(`${ORIGIN}${path}`, { headers }), '/', using);

const post = (path: string, body: unknown, headers: Record<string, string> = {}, using = env) =>
  route(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.1', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    '/',
    using,
  );

describe('POST /api/reports', () => {
  it('takes a report, and the next person sees it', async () => {
    expect((await get('/api/reports')).status).toBe(200);
    const response = await post('/api/reports', { id: 'bryant-park', kind: 'closed' });
    expect(response.status).toBe(201);
    const summary = (await (await get('/api/reports')).json()) as Record<string, { closed: number }>;
    expect(summary['bryant-park']?.closed).toBe(1);
  });

  it('says thank you, not no, to the second tap', async () => {
    await post('/api/reports', { id: 'a', kind: 'closed' });
    const again = await post('/api/reports', { id: 'a', kind: 'closed' });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ok: true, again: true });
  });

  it.each([
    ['a place we do not know', { id: 'nowhere', kind: 'closed' }, {}, 404],
    ['a kind we do not know', { id: 'a', kind: 'exploded' }, {}, 400],
    ['no place', { kind: 'closed' }, {}, 400],
    ['a very long place', { id: 'a'.repeat(300), kind: 'closed' }, {}, 400],
    ['a tap from last week', { id: 'a', kind: 'closed', ago: 10_000 }, {}, 400],
    ['a tap from the future', { id: 'a', kind: 'closed', ago: -5 }, {}, 400],
    ['not a number of minutes', { id: 'a', kind: 'closed', ago: '1; DROP TABLE reports' }, {}, 400],
    ['a list', '[]', {}, 400],
    ['broken JSON', '{"id":', {}, 400],
    ['too much', { id: 'a', kind: 'closed', more: 'x'.repeat(5000) }, {}, 413],
    ['another site', { id: 'a', kind: 'closed' }, { origin: 'https://example.com' }, 403],
    ['no origin at all', { id: 'a', kind: 'closed' }, { origin: '' }, 403],
    ['a plain form', 'id=a&kind=closed', { 'content-type': 'application/x-www-form-urlencoded' }, 415],
  ])('turns away %s before it reaches the storage', async (_what, body, headers, status) => {
    const response = await post('/api/reports', body, headers as unknown as Record<string, string>);
    expect(response.status).toBe(status);
    expect(asked).toBe(0);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('stops a script before it can use up the storage', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      statuses.push((await post('/api/reports', { id: 'bryant-park', kind: i % 2 ? 'open' : 'closed' })).status);
    }
    expect(asked).toBeLessThanOrEqual(10);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('GET /api/reports', () => {
  it('asks the storage once and answers the rest from memory', async () => {
    for (let i = 0; i < 50; i += 1) expect((await get('/api/reports')).status).toBe(200);
    expect(asked).toBe(1);
    expect((await get('/api/reports')).headers.get('cache-control')).toBe('public, max-age=60');
  });

  it('fails quietly, and leaves a storage that fails alone', async () => {
    stub.summary = vi.fn(async () => {
      throw new Error('Exceeded allowed rows read in Durable Objects free tier.');
    });
    for (let i = 0; i < 5; i += 1) {
      const response = await get('/api/reports');
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain('free tier');
    }
    expect(stub.summary).toHaveBeenCalledTimes(1);
  });

  it('says so when this copy of the site has no storage', async () => {
    const { REPORTS, ...without } = env;
    expect(REPORTS).toBeDefined();
    expect((await get('/api/reports', {}, without)).status).toBe(501);
    expect((await post('/api/reports', { id: 'a', kind: 'closed' }, {}, without)).status).toBe(501);
    expect((await post('/api/suggestions', { name: 'x' }, {}, without)).status).toBe(501);
  });
});

describe('POST /api/suggestions', () => {
  const good = { name: 'Pier 99 restroom', how: 'By the gate, walk in', lat: 40.7712, lon: -73.9949 };

  it('keeps a suggestion and shows it to nobody but the digest', async () => {
    expect((await post('/api/suggestions', good)).status).toBe(201);
    expect(await (await get('/api/reports')).text()).not.toContain('Pier 99');
    const digest = await get('/api/digest', { authorization: `Bearer ${TOKEN}` });
    expect(await digest.json()).toMatchObject({ suggestions: [{ name: 'Pier 99 restroom', lat: 40.7712 }] });
  });

  it('lets a program believe that it worked', async () => {
    const response = await post('/api/suggestions', { ...good, website: 'https://buy.example' });
    expect(response.status).toBe(201);
    expect(asked).toBe(0);
  });

  it.each([
    ['New Jersey', { ...good, lat: 40.7163, lon: -74.0329 }],
    ['nowhere', { ...good, lat: Number.NaN, lon: null }],
    ['no name', { ...good, name: '  ' }],
    ['no way in', { ...good, how: '' }],
  ])('turns away %s', async (_what, body) => {
    expect((await post('/api/suggestions', body)).status).toBe(400);
    expect(asked).toBe(0);
  });

  it('keeps one plain line: no control or invisible characters', async () => {
    await post('/api/suggestions', { ...good, name: 'Pier\n\n# 99\u202e\u0000 gate', how: `a\tb${'x'.repeat(900)}` });
    const digest = (await (await get('/api/digest', { authorization: `Bearer ${TOKEN}` })).json()) as {
      suggestions: { name: string; how: string }[];
    };
    expect(digest.suggestions[0]?.name).toBe('Pier # 99 gate');
    expect(digest.suggestions[0]?.how.length).toBe(600);
  });
});

describe('/api/digest', () => {
  it('needs the secret, and is closed when there is none', async () => {
    expect((await get('/api/digest')).status).toBe(401);
    expect((await get('/api/digest', { authorization: 'Bearer wrong' })).status).toBe(401);
    expect((await get('/api/digest', { authorization: 'Bearer ' }, { ...env, DIGEST_TOKEN: '' })).status).toBe(401);
    expect(
      (await get('/api/digest', { authorization: 'Bearer short' }, { ...env, DIGEST_TOKEN: 'short' })).status,
    ).toBe(401);
    expect(asked).toBe(0);
  });

  it('is sent once', async () => {
    const auth = { authorization: `Bearer ${TOKEN}` };
    await post('/api/suggestions', { name: 'Pier 99', how: 'By the gate', lat: 40.7712, lon: -73.9949 });
    const digest = await (await get('/api/digest', auth)).json();
    expect((await post('/api/digest', digest, auth)).status).toBe(200);
    expect(await (await get('/api/digest', auth)).json()).toEqual({ suggestions: [], places: [] });
  });
});

describe('the outline of the city', () => {
  it.each([
    ['Tottenville', 40.5056, -74.2434],
    ['St. George', 40.6437, -74.0736],
    ['Liberty Island', 40.6897, -74.0452],
    ['Battery Park', 40.703, -74.017],
    ['Inwood', 40.8696, -73.9203],
    ['Riverdale', 40.9041, -73.9102],
    ['Wakefield', 40.9031, -73.8506],
    ['City Island', 40.8468, -73.7864],
    ['Little Neck', 40.7685, -73.7381],
    ['Far Rockaway', 40.603, -73.7515],
    ['Coney Island', 40.5733, -73.9871],
    ['Breezy Point', 40.5567, -73.9269],
  ])('has %s in it', (_name, lat, lon) => expect(inCity(lat, lon)).toBe(true));

  it.each([
    ['Hoboken', 40.735, -74.0275],
    ['Jersey City', 40.7163, -74.0329],
    ['Bayonne', 40.6687, -74.1143],
    ['Elizabeth', 40.664, -74.2107],
    ['Fort Lee', 40.8509, -73.9701],
    ['Yonkers', 40.9355, -73.9021],
    ['Mount Vernon', 40.9125, -73.8371],
    ['Great Neck', 40.7872, -73.7254],
    ['Valley Stream', 40.6643, -73.7085],
    ['Buenos Aires', -34.6, -58.38],
  ])('does not have %s in it', (_name, lat, lon) => expect(inCity(lat, lon)).toBe(false));
});
