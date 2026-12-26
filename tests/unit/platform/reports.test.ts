import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeCaches, ORIGIN } from './fakes.ts';

let answer: () => Response | Promise<Response>;
let sent: { url: string; body: Record<string, unknown> }[];

const dead = () => Promise.reject(new TypeError('Failed to fetch'));
const noServer = () => new Response('<!doctype html>', { status: 405, headers: { 'content-type': 'text/html' } });
const json = (body: unknown, status = 200, headers = {}) => Response.json(body, { status, headers });

beforeEach(() => {
  vi.resetModules();
  sent = [];
  answer = () => json({ ok: true }, 201);
  vi.stubGlobal('caches', fakeCaches());
  vi.stubGlobal('location', new URL(`${ORIGIN}/`));
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
    return answer();
  });
});

const load = () => import('../../../src/lib/reports.ts');
const box = async () => (await import('../../../src/lib/outbox.ts')).readBox();

describe('sendReport', () => {
  it('sends', async () => {
    const { sendReport } = await load();
    expect(await sendReport('bryant-park', 'closed')).toBe('sent');
    expect(sent.at(-1)).toEqual({ url: '/api/reports', body: { id: 'bryant-park', kind: 'closed' } });
    expect(await box()).toEqual([]);
  });

  it('waits underground, then goes out with the minutes since the tap', async () => {
    const { sendReport } = await load();
    const { sendWaiting } = await import('../../../src/lib/outbox.ts');
    answer = dead;
    expect(await sendReport('bryant-park', 'closed')).toBe('queued');
    expect((await box()).length).toBe(1);

    const later = Date.now() + 25 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    answer = () => json({ ok: true }, 201);
    expect(await sendWaiting('/')).toBe(0);
    expect(sent.at(-1)?.body).toEqual({ id: 'bryant-park', kind: 'closed', ago: 25 });
    expect(await box()).toEqual([]);
    vi.restoreAllMocks();
  });

  it('does not send yesterday as news', async () => {
    const { sendReport } = await load();
    answer = dead;
    await sendReport('bryant-park', 'closed');
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 13 * 3_600_000);
    expect(await box()).toEqual([]);
    vi.restoreAllMocks();
  });

  it('waits when the server is busy or its day is used up', async () => {
    const { sendReport } = await load();
    answer = () => json({ error: 'resting' }, 503);
    expect(await sendReport('a', 'closed')).toBe('queued');
    answer = () => json({ error: 'too many at once' }, 429, { 'retry-after': '60' });
    expect(await sendReport('b', 'closed')).toBe('queued');
    answer = () => new Response('error code: 1027', { status: 429 });
    expect(await sendReport('c', 'closed')).toBe('queued');
  });

  it('says no when the server said no', async () => {
    const { sendReport } = await load();
    answer = () => json({ error: 'unknown place' }, 404);
    expect(await sendReport('a', 'closed')).toBe('failed');
    answer = () => json({ error: 'enough for today' }, 429);
    expect(await sendReport('a', 'closed')).toBe('failed');
    expect(await box()).toEqual([]);
  });

  it('notices that this copy of the site has no server, and stops asking', async () => {
    const { loadReports, sendReport } = await load();
    answer = noServer;
    expect(await sendReport('a', 'closed')).toBe('failed');
    const before = sent.length;
    expect(await sendReport('a', 'closed')).toBe('failed');
    expect(await loadReports()).toEqual({});
    expect(sent.length).toBe(before);
  });
});

describe('loadReports', () => {
  it('asks once, however often it is called', async () => {
    const { loadReports } = await load();
    const last = new Date().toISOString();
    answer = () => json({ a: { open: 0, closed: 2, dirty: 0, wrong: 0, last } });
    const [one, two] = await Promise.all([loadReports(), loadReports()]);
    expect(one).toEqual({ a: { open: 0, closed: 2, dirty: 0, wrong: 0, last } });
    expect(two).toEqual(one);
    await loadReports();
    expect(sent.filter(({ url }) => url === '/api/reports').length).toBe(1);
  });

  it('is empty, not broken, when the server is not there or makes no sense', async () => {
    const { loadReports } = await load();
    answer = dead;
    expect(await loadReports()).toEqual({});
    vi.resetModules();
    answer = () => json({ a: { closed: 'many', last: 'yesterday' }, b: null, c: { closed: 1, last: '2020-01-01' } });
    expect(await (await load()).loadReports()).toEqual({});
  });
});

describe('the GitHub forms', () => {
  it('are filled in with what the person already told us', async () => {
    const { bugLink, reportLink, suggestionLink } = await load();
    const at = new Date('2026-12-25T21:10:00Z');
    const report = new URL(reportLink({ id: 'bryant-park', name: 'Bryant Park' }, 'closed', at));
    expect(report.origin + report.pathname).toBe('https://github.com/aramisjlopez/gotta-go-nyc/issues/new');
    expect(Object.fromEntries(report.searchParams)).toEqual({
      template: '2-closed-or-wrong.yml',
      title: 'Fix: Bryant Park',
      place: 'Bryant Park',
      place_id: 'bryant-park',
      details: expect.stringMatching(/^It was closed on Friday, December 25, 2026(,| at) 4:10.PM\.$/),
    });
    const add = new URL(suggestionLink({ name: 'Pier 99', how: 'By the gate', lat: 40.77121, lon: -73.9949 }));
    expect(Object.fromEntries(add.searchParams)).toEqual({
      template: '1-add-a-bathroom.yml',
      title: 'Add: Pier 99',
      name: 'Pier 99',
      how: 'By the gate',
      pin: '40.77121, -73.99490',
    });
    expect(bugLink('2.0.0')).toContain('template=3-bug.yml&version=2.0.0');
  });
});
