import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  looksLikeAddress,
  type SearchFile,
  search,
  searchLocal,
  setSearchData,
  setSearchPlaces,
} from '../../../src/lib/search.ts';
import type { Place } from '../../../src/lib/types.ts';

const file = JSON.parse(readFileSync('public/data/search.json', 'utf8')) as SearchFile;
const top = (query: string, limit = 4) => searchLocal(query, limit).map((hit) => `${hit.type}: ${hit.label}`);

beforeAll(() => setSearchData(file));

describe('what people type', () => {
  it.each([
    // Neighborhoods and their nicknames.
    ['wburg', 'neighborhood: Williamsburg'],
    ['wiliamsburg', 'neighborhood: Williamsburg'],
    ['les', 'neighborhood: Lower East Side'],
    ['ues', 'neighborhood: Upper East Side'],
    ['bed stuy', 'neighborhood: Bedford-Stuyvesant'],
    ['fidi', 'neighborhood: Financial District'],
    ['hells kitchen', "neighborhood: Hell's Kitchen"],
    ['rockaways', 'neighborhood: The Rockaways'],
    ['chelsea', 'neighborhood: Chelsea'],
    // Landmarks.
    ['bk museum', 'landmark: Brooklyn Museum'],
    ['the met', 'landmark: Metropolitan Museum of Art'],
    ['msg', 'landmark: Madison Square Garden'],
    ['jfk', 'landmark: John F. Kennedy International Airport'],
    ['lincoln ctr', 'landmark: Lincoln Center for the Performing Arts'],
    ['penn station', 'landmark: New York Penn Station'],
    ['yankee stadium', 'landmark: Yankee Stadium'],
    ['brooklyn museam', 'landmark: Brooklyn Museum'],
    // Stations.
    ['w 4', 'station: W 4 St-Wash Sq'],
    ['west 4th street', 'station: W 4 St-Wash Sq'],
    ['bedford av station', 'station: Bedford Av'],
    ['atlantic', 'station: Atlantic Av-Barclays Ctr'],
    ['east 86', 'station: 86 St'],
    // ZIP codes.
    ['10003', 'zip: 10003'],
  ])('%s', (query, first) => {
    expect(top(query)[0]).toBe(first);
  });

  it('shows every 14 St station before 145 St', () => {
    const labels = searchLocal('14 st', 6).map((hit) => hit.label);
    expect(labels.slice(0, 3).every((label) => /^14 St/.test(label))).toBe(true);
  });

  it('shows the station and the neighborhood of the same name, told apart', () => {
    const hits = searchLocal('union sq', 4);
    expect(hits.map((hit) => hit.type)).toEqual(expect.arrayContaining(['neighborhood', 'station']));
    expect(hits.find((hit) => hit.type === 'station')?.detail).toBe('4 5 6 L N Q R W · Manhattan');
    expect(hits.find((hit) => hit.type === 'neighborhood')?.detail).toBe('Manhattan');
  });

  it('reads the same thing however it is written', () => {
    const plain = top('5 av and 53 st', 3);
    expect(top('5th Ave & 53rd St.', 3)).toEqual(plain);
    expect(top('fifth avenue 53 street', 3)).toEqual(plain);
    expect(top('Times Square, New York, NY', 1)).toEqual(top('times square', 1));
    expect(top('timessquare', 1)).toEqual(top('times sq', 1));
  });

  it('lists the stations on a line, nearest first', () => {
    const hits = searchLocal('L train', 3, { lat: 40.7171, lon: -73.9565 });
    expect(hits[0]?.label).toBe('Bedford Av');
    expect(hits.every((hit) => hit.detail?.includes('L'))).toBe(true);
  });

  it('puts the nearer of two equal names first', () => {
    const queens = searchLocal('86 st', 1, { lat: 40.6228, lon: -74.0284 })[0];
    expect(queens?.detail).toContain('Brooklyn');
  });

  it('says nothing rather than something silly', () => {
    expect(searchLocal('')).toEqual([]);
    expect(searchLocal('   ')).toEqual([]);
    expect(searchLocal('qqqqqqqq')).toEqual([]);
    expect(searchLocal('the')).toEqual([]);
  });

  it('finds the bathrooms the app has loaded, by their own id', () => {
    setSearchPlaces([
      { id: 'pier-6', name: 'Pier 6 Comfort Station', hood: 'Brooklyn Heights', borough: 'Brooklyn', lat: 1, lon: 2 },
      { id: 'old', name: 'Pier 6 Old Restroom', status: 'gone', hood: '', borough: 'Brooklyn', lat: 1, lon: 2 },
    ] as Place[]);
    const hits = searchLocal('pier 6 comfort', 5).filter((hit) => hit.type === 'place');
    expect(hits).toEqual([
      {
        id: 'pier-6',
        type: 'place',
        label: 'Pier 6 Comfort Station',
        detail: 'Brooklyn Heights, Brooklyn',
        lat: 1,
        lon: 2,
      },
    ]);
    setSearchPlaces([]);
  });

  it('is quick enough to run on every key', () => {
    const queries = ['w', 'wi', 'wil', 'will', 'willi', 'williamsbrug', 'grand central terminal', '14', '125 st'];
    for (const query of queries) searchLocal(query);
    const start = performance.now();
    for (const query of queries) searchLocal(query);
    expect((performance.now() - start) / queries.length).toBeLessThan(25);
  });
});

describe('street addresses', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    ['350 5th ave', true],
    ['120 broadway', true],
    ['37-24 24th st', true],
    ['34 st nicholas av', true],
    ['1 main st', true],
    ['14 st', false],
    ['14 st union', false],
    ['42 st port authority', false],
    ['10003', false],
    ['times sq', false],
    ['7 av', false],
  ])('%s: %s', (query, expected) => {
    expect(looksLikeAddress(query)).toBe(expected);
  });

  const answer = (names: string[]) =>
    Response.json({
      features: names.map((name, i) => ({
        geometry: { coordinates: [-73.98 - i / 100, 40.75] },
        properties: { id: String(i), name, borough: 'Manhattan', postalcode: '10118' },
      })),
    });

  it('asks the city, tidies the capitals, and passes on what it knows meanwhile', async () => {
    vi.stubGlobal('fetch', async (input: URL | string) =>
      String(input).includes('search.json') ? Response.json(file) : answer(['350 5 AVENUE', '350 5 AVE']),
    );
    let early: string[] = [];
    const hits = await search('350 5 av', 5, {
      onLocal: (local) => {
        early = local.map((hit) => hit.type);
      },
    });
    expect(hits[0]).toMatchObject({ type: 'address', label: '350 5 Avenue', detail: 'Manhattan 10118' });
    expect(early).not.toContain('address');
  });

  it('never sends where the person is, in any request', async () => {
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (input: URL | string | Request, init?: RequestInit) => {
      const { signal: _, ...options } = init ?? {};
      sent.push(decodeURIComponent(input instanceof Request ? input.url : String(input)) + JSON.stringify(options));
      return String(input).includes('search.json') ? Response.json(file) : answer(['350 5 AVENUE']);
    });
    const near = { lat: 40.748817, lon: -73.985428 };
    for (const query of ['350 5th ave', '1 main st', 'union sq', '10003', '86 st', 'L train', 'near me', '350 5 a'])
      await search(query, 8, { near });
    const addresses = sent.filter((request) => !request.includes('search.json'));
    expect(addresses).toHaveLength(3);
    // Not the position, not a rounded one, and no field that could hold one.
    for (const request of sent) expect(request).not.toMatch(/40\.\d|73\.\d|focus|point|lat|lon|boundary|circle/i);
  });

  it('puts the nearer of two matches first, on the phone', async () => {
    vi.stubGlobal('fetch', async (input: URL | string) =>
      String(input).includes('search.json')
        ? Response.json(file)
        : Response.json({
            features: [
              ['3501 5 AVENUE', 40.6402, -74.0091],
              ['350 5 AVENUE', 40.7484, -73.9857],
              ['350 5 AVENUE', 40.6703, -73.9852],
            ].map(([name, lat, lon], i) => ({
              geometry: { coordinates: [lon, lat] },
              properties: { id: String(i), name },
            })),
          }),
    );
    const parkSlope = { lat: 40.669, lon: -73.985 };
    const hits = await search('350 5 ave', 5, { near: parkSlope });
    expect(hits.map(({ label, lat }) => [label, lat]).slice(0, 3)).toEqual([
      ['350 5 Avenue', 40.6703],
      ['350 5 Avenue', 40.7484],
      ['3501 5 Avenue', 40.6402],
    ]);
  });

  it('asks once for a burst of typing', async () => {
    let count = 0;
    vi.stubGlobal('fetch', async (input: URL | string) => {
      if (String(input).includes('search.json')) return Response.json(file);
      count++;
      return answer(['350 5 AVENUE']);
    });
    const all = await Promise.all(['350 5', '350 5t', '350 5th', '350 5th av'].map((query) => search(query)));
    expect(count).toBe(1);
    expect(all.at(-1)?.[0]?.type).toBe('address');
  });

  it('stays quiet without a connection', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    await expect(search('350 5th av')).resolves.toEqual(expect.any(Array));
    await expect(search('union sq')).resolves.toEqual(searchLocal('union sq'));
  });
});
