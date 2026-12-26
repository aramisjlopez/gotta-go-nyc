import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlacesFile } from '../../../src/lib/types.ts';
import { checkPlace, checkPlaces } from '../../../src/lib/validate.ts';
import { fakeCaches, ORIGIN, place, placesFile } from './fakes.ts';

const FEED = 'https://aramisjlopez.github.io/gotta-go-nyc/';
const OLD = placesFile('2026-12-24T10:00:00Z', [place('a'), place('b'), place('c')]);
const NEW = placesFile('2026-12-25T10:00:00Z', [place('a'), place('b'), place('c'), place('d')]);
const NEWEST = placesFile('2026-12-25T18:00:00Z', [place('a'), place('b'), place('e')]);

let files: Record<string, unknown>;
let requests: string[];
let caches: ReturnType<typeof fakeCaches>;

/** `files` by address. `undefined` is a dead connection, a string is a page of HTML, anything else is JSON. */
async function fakeFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  requests.push(`${url}${init?.cache ? ` (${init.cache})` : ''}`);
  const body = files[url];
  if (body === undefined) throw new TypeError('Failed to fetch');
  if (typeof body === 'string') return new Response(body, { headers: { 'content-type': 'text/html' } });
  return Response.json(body);
}

const versionOf = ({ generated, places }: PlacesFile) => ({ generated, places: places.length });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: Date.parse('2026-12-25T20:00:00Z'), toFake: ['Date'] });
  requests = [];
  caches = fakeCaches();
  files = {
    '/data/places.json': OLD,
    '/data/version.json': versionOf(OLD),
    [`${FEED}version.json`]: versionOf(OLD),
  };
  vi.stubGlobal('fetch', fakeFetch);
  vi.stubGlobal('caches', caches);
  vi.stubGlobal('location', new URL(`${ORIGIN}/`));
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function load(): Promise<{ first: PlacesFile; newer: PlacesFile | null }> {
  const { loadPlaces, refreshPlaces } = await import('../../../src/lib/data.ts');
  let newer: PlacesFile | null = null;
  const first = await loadPlaces((file) => {
    newer = file;
  });
  await refreshPlaces();
  await new Promise((resolve) => setImmediate(resolve));
  return { first, newer };
}

describe('loadPlaces', () => {
  it('shows what it has and downloads nothing more when that is the newest', async () => {
    const { first, newer } = await load();
    expect(first.places.length).toBe(3);
    expect(newer).toBeNull();
    expect(requests).toEqual(['/data/places.json', '/data/version.json (no-cache)', `${FEED}version.json (no-cache)`]);
  });

  it('brings a newer list from the open data feed, and keeps it for next time', async () => {
    files[`${FEED}version.json`] = versionOf(NEW);
    files[`${FEED}places.json`] = NEW;
    const { first, newer } = await load();
    expect(first.generated).toBe(OLD.generated);
    expect(newer?.places.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
    const kept = await caches.stores.get('gotta-go-places')?.match(`${ORIGIN}/data/places.json`);
    expect(await kept?.json()).toMatchObject({ generated: NEW.generated });
  });

  it('prefers the newest of the two, and never the older one', async () => {
    files['/data/version.json'] = versionOf(NEW);
    files[`${FEED}version.json`] = versionOf(NEWEST);
    files[`${FEED}places.json`] = NEWEST;
    let calls = 0;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      // The copy on the phone first, then what the site has now.
      if (input === '/data/places.json') return Response.json(calls++ ? NEW : OLD);
      return fakeFetch(input, init);
    });
    expect((await load()).newer?.generated).toBe(NEWEST.generated);
  });

  it.each([
    ['cut off on the way', placesFile(NEW.generated, [place('a')])],
    ['full of holes', { ...NEW, places: [place('a'), { id: 'x' }, { id: 'y' }, place('b')] }],
    ['from another format', { ...NEW, version: 2 }],
    ['older than it says', { ...OLD }],
    ['a page of HTML', '<!doctype html>'],
  ])('ignores a feed that is %s', async (_what, broken) => {
    files[`${FEED}version.json`] = versionOf(NEW);
    files[`${FEED}places.json`] = broken;
    expect((await load()).newer).toBeNull();
    expect(caches.stores.get('gotta-go-places')).toBeUndefined();
  });

  it('works underground with the copy on the phone', async () => {
    delete files['/data/version.json'];
    delete files[`${FEED}version.json`];
    const { first, newer } = await load();
    expect(first.places.length).toBe(3);
    expect(newer).toBeNull();
  });

  it('asks past a damaged copy', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (input === '/data/places.json') return Response.json(calls++ ? OLD : { version: 1, places: 'oops' });
      return fakeFetch(input, init);
    });
    expect((await load()).first.places.length).toBe(3);
  });

  it('says so when there is nothing at all', async () => {
    files = {};
    const { loadPlaces } = await import('../../../src/lib/data.ts');
    await expect(loadPlaces()).rejects.toThrow('no connection');
  });
});

describe('checkPlaces', () => {
  it('accepts the list we ship', async () => {
    const { readFileSync } = await import('node:fs');
    const file = JSON.parse(readFileSync(new URL('../../../public/data/places.json', import.meta.url), 'utf8'));
    expect(checkPlaces(file, 0, Date.parse(file.generated))?.places.length).toBe(file.places.length);
  });

  it('refuses a date in the future, which would block every later list', () => {
    expect(checkPlaces({ ...NEW, generated: '2031-01-01T00:00:00Z' })).toBeNull();
    expect(checkPlaces({ ...NEW, generated: 'yesterday' })).toBeNull();
  });

  it('drops the odd broken row and keeps the rest', () => {
    const rows = Array.from({ length: 40 }, (_, i) => place(`p-${i}`));
    const file = checkPlaces({ ...NEW, places: [...rows, { ...place('new-kind'), kind: 'spaceship' }] });
    expect(file?.places.length).toBe(40);
  });

  it('takes out links that are not web pages', () => {
    const checked = checkPlace(
      place('a', {
        url: 'javascript:alert(1)',
        sources: [{ id: 'venue', url: 'data:text/html,x', checked: '2026-12-01' }],
      }),
    );
    expect(checked?.url).toBeUndefined();
    expect(checked?.sources[0]?.url).toBeUndefined();
    expect(checkPlace(place('a', { url: 'https://bryantpark.org' }))?.url).toBe('https://bryantpark.org');
  });

  it('refuses places outside the city and hours that make no sense', () => {
    expect(checkPlace(place('a', { lat: 34.05, lon: -118.24 }))).toBeNull();
    expect(checkPlace({ ...place('a'), hours: { week: [[[0, 1440]]] } })).toBeNull();
    expect(checkPlace({ ...place('a'), hours: { week: Array(7).fill([[480, 'late']]) } })).toBeNull();
    expect(checkPlace({ ...place('a'), id: '../../etc' })).toBeNull();
  });
});
