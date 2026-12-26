import { describe, expect, it } from 'vitest';
import { type Built, gate, nameOf } from '../../../scripts/data/build.ts';
import { Audit, type Draft } from '../../../scripts/data/lib/draft.ts';
import { centroid, inside, type MultiPolygon, meters } from '../../../scripts/data/lib/geo.ts';
import { placesCsv, placesGeoJson, placesJson } from '../../../scripts/data/lib/output.ts';
import { assignIds, type Registry } from '../../../scripts/data/lib/registry.ts';
import { slug, tidyAddress, tidyName } from '../../../scripts/data/lib/text.ts';
import { branchHours, toMapped } from '../../../scripts/data/snapshots.ts';
import { holidays, whyNotListed } from '../../../scripts/data/sources/city.ts';
import { hoodName } from '../../../scripts/data/sources/hoods.ts';
import { closingDays, withAnnounced, withClosings } from '../../../scripts/data/sources/libraries.ts';
import type { Place, PlacesFile } from '../../../src/lib/types.ts';

const place = (id: string, more: Partial<Place> = {}): Place => ({
  id,
  name: id,
  kind: 'park',
  lat: 40.75,
  lon: -73.98,
  borough: 'Manhattan',
  hood: 'Midtown',
  access: 'walk-in',
  status: 'open',
  hours: { week: [[], [], [], [], [], [], []] },
  stepFree: 'yes',
  changing: null,
  gender: null,
  period: null,
  trust: 'official',
  sources: [{ id: 'nyc-restrooms', checked: '2026-11-04' }],
  updated: '2026-12-25',
  ...more,
});
const file = (places: Place[]): PlacesFile => ({ version: 1, generated: '2026-12-25T00:00:00Z', sources: [], places });
const draft = (name: string, more: Partial<Draft & { hood: string }> = {}): Draft & { hood: string } => {
  const { id: _i, borough: _b, updated: _u, ...rest } = place(slug(name));
  return { ...rest, name, keys: [`city:${slug(name)}`], ...more };
};

describe('names', () => {
  it.each([
    ['Sol Lain Plgd', 'Sol Lain Playground'],
    ['Mott Haven Library, NYPL', 'Mott Haven Library'],
    ['Playground Sixty Two LXII', 'Playground Sixty Two'],
    ['Allerton Playground Playground', 'Allerton Playground'],
    ["Marc And Jason's Playground", "Marc and Jason's Playground"],
  ])('%s becomes %s', (raw, tidy) => expect(tidyName(raw)).toBe(tidy));

  it('uses the building to tell two restrooms with one name apart', () => {
    expect(nameOf('Sunken Meadow', "Randall's Island Park-Sunken Meadow Public Restroom")).toMatch(
      /^Sunken Meadow fields/,
    );
    expect(nameOf('Sunken Meadow', "Randall's Island Park-Tennis Center")).toBe("Randall's Island Tennis Center");
    expect(nameOf('Northern  Boulevard and 31st Street Modular')).toBe('Throne at Northern Blvd and 31st St');
  });

  it('writes addresses the short way, and leaves out notes to gardeners', () => {
    expect(tidyAddress('E. 101st St. bet. 2nd Ave. and 3rd Ave.')).toBe('E 101st St between 2nd Ave and 3rd Ave');
    expect(tidyAddress('224 East 125th Street, Manhattan, 10035, NY')).toBe('224 E 125th St');
    expect(tidyAddress("BF's S/o Treeline (Zone 1), N/o PAvd Path")).toBeUndefined();
  });

  it('picks the neighborhood people say, not the one on the city map', () => {
    const area = 'Carroll Gardens-Cobble Hill-Gowanus-Red Hook';
    expect(hoodName(area, { lat: 40.6755, lon: -74.0103 })).toBe('Red Hook');
    expect(hoodName(area, { lat: 40.6869, lon: -73.9948 })).toBe('Cobble Hill');
    expect(hoodName('Bedford-Stuyvesant (West)', { lat: 40.69, lon: -73.95 })).toBe('Bed-Stuy');
    expect(hoodName('Ozone Park (North)', { lat: 40.68, lon: -73.84 })).toBe('Ozone Park');
  });
});

describe('ids', () => {
  const today = '2026-12-25';
  const registry = (): Registry => ({
    'bryant-park': {
      name: 'Bryant Park',
      lat: 40.75404,
      lon: -73.9827,
      keys: ['city:bryant-park'],
      added: '2026-12-01',
    },
  });

  it('stay the same when the name and the pin are corrected', () => {
    const corrected = draft('Bryant Park at 42nd St', { keys: ['city:bryant-park'], lat: 40.7539, lon: -73.9829 });
    expect([...assignIds([corrected], registry(), today).keys()]).toEqual(['bryant-park']);
  });

  it('stay the same when the city renames the row in place', () => {
    const renamed = draft('Bryant Park', { keys: ['city:bryant-park-north'], lat: 40.75404, lon: -73.9827 });
    expect([...assignIds([renamed], registry(), today).keys()]).toEqual(['bryant-park']);
  });

  it('are never handed to another place', () => {
    const list = registry();
    const other = draft('Bryant Park', { lat: 40.6, lon: -73.9, keys: ['city:other'], hood: 'Gravesend' });
    expect([...assignIds([other], list, today).keys()]).toEqual(['bryant-park-gravesend']);
    expect(list['bryant-park']?.gone).toBe(today);
  });

  it('come back when a place comes back', () => {
    const list = registry();
    (list['bryant-park'] as { gone?: string }).gone = '2026-12-10';
    assignIds([draft('Bryant Park', { keys: ['city:bryant-park'] })], list, today);
    expect(list['bryant-park']?.gone).toBeUndefined();
  });
});

describe('the safety gate', () => {
  const many = Array.from({ length: 400 }, (_, i) => place(`place-${i}`));
  const built = (places: Place[], counts = { city: 1000 }): Built => ({
    file: file(places),
    registry: '',
    audit: new Audit(),
    warnings: [],
    counts,
    brooklyn: { checked: '2026-12-25', closed: [], branches: [] },
    today: '2026-12-25',
  });

  it('lets an ordinary day through', () => {
    expect(gate(file(many), built(many.slice(2)), { city: 1003 })).toEqual([]);
  });

  it('stops when a source shrinks', () => {
    expect(gate(file(many), built(many, { city: 500 }), { city: 1000 })).toEqual([
      'The "city" source shrank from 1000 to 500 rows.',
    ]);
  });

  it('stops when many places would disappear, close, or lose their hours', () => {
    expect(gate(file(many), built(many.slice(50)), null).join()).toMatch(/50 of 400 places would disappear/);
    expect(gate(file(many), built(many.map((p) => ({ ...p, status: 'closed' }))), null).join()).toMatch(
      /Only 0% .* be open/,
    );
    expect(gate(file(many), built(many.map((p) => ({ ...p, hours: null }))), null).join()).toMatch(/have hours/);
  });
});

describe('what the city list has that we do not', () => {
  const row = { facility_name: 'X', location_type: 'Park', status: 'Operational', latitude: '40.7', longitude: '-74' };

  it('leaves out toilets that cost money and rooms for staff', () => {
    expect(whyNotListed({ ...row, operator: 'NYC DOT/JCDecaux' })).toBe('costs 25 cents');
    expect(whyNotListed({ ...row, additional_notes: 'Restrooms are for maintenance staff only' })).toBe(
      'for staff only',
    );
    expect(whyNotListed(row)).toBeNull();
  });
});

describe('holidays', () => {
  it('works out the ones that move', () => {
    const days = holidays('2026-12-25');
    expect(days.thanksgiving).toEqual(['2027-11-25']);
    expect(days.all).toContain('2027-01-18'); // Martin Luther King Jr. Day
    expect(days.all).toContain('2027-05-31'); // Memorial Day
    expect(days.all[0]).toBe('2026-12-25');
  });

  it('reads the closings page of the Brooklyn libraries', () => {
    const html =
      '<p>All Brooklyn Public Library locations will be closed on the following holidays:</p><ul><li>Christmas Eve<br>Thursday, December 24, 2026</li><li>Christmas Day Friday, December 25, 2026</li><li>Juneteenth&nbsp;Friday, June 18, 2027</li></ul>';
    expect(closingDays(html)).toEqual(['2026-12-24', '2026-12-25', '2027-06-18']);
  });

  it('adds what the New York and Queens libraries announced', () => {
    // Closed on Sunday, 10 AM to 6 PM on other days.
    const week = [[], ...Array.from({ length: 6 }, () => [[600, 1080]])] as never;
    const queens = withAnnounced({ week }, 'Queens Public Library', '2026-12-25').dates;
    expect(queens).toMatchObject({ '2026-12-26': [], '2026-12-31': [[600, 780]], '2027-01-01': [], '2027-01-02': [] });
    expect(queens).not.toHaveProperty('2027-01-03');
    const manhattan = withAnnounced({ week }, 'New York Public Library', '2026-12-25').dates;
    expect(manhattan).toMatchObject({ '2026-12-31': [[600, 780]], '2027-01-01': [] });
    expect(manhattan).not.toHaveProperty('2026-12-26');
  });

  it('counts a public holiday they have not announced yet as closed', () => {
    const week = [[], ...Array.from({ length: 6 }, () => [[600, 1080]])] as never;
    for (const system of ['New York Public Library', 'Queens Public Library']) {
      const { dates } = withAnnounced({ week }, system, '2026-12-25');
      expect(dates?.['2027-01-18']).toEqual([]);
      expect(dates?.['2027-02-15']).toEqual([]);
    }
    expect(withAnnounced({ week }, 'Brooklyn Public Library', '2026-12-25').dates).toBeUndefined();
  });

  it('does not repeat a day that is closed anyway', () => {
    const week = [
      [],
      [[600, 1080]],
      [[600, 1080]],
      [[600, 1080]],
      [[600, 1080]],
      [[600, 1080]],
      [[600, 1080]],
    ] as never;
    // March 28, 2027 is Easter Sunday.
    expect(withClosings({ week }, ['2026-12-25', '2027-03-28']).dates).toEqual({ '2026-12-25': [] });
  });
});

describe('the snapshots', () => {
  it("reads the hours table on a library's page", () => {
    const row = (day: string, hours: string) => `<tr itemprop="x"><td><b>${day}</b></td><td>\n  ${hours}\n</td></tr>`;
    const html = `<table class="hours-table"><thead><tr><th>Day</th></tr></thead>${row('Monday', '10 am - 6 pm')}${row('Tuesday', '1 pm - 8 pm')}${row('Wednesday', '10 am - 6 pm')}${row('Thursday', '10 am - 8 pm')}${row('Friday', '10 am - 6 pm')}${row('Saturday', '10 am - 5 pm')}${row('Sunday', 'Closed')}</table>`;
    expect(branchHours(html)).toBe(
      'Mon 10 AM-6 PM; Tue 1 PM-8 PM; Wed 10 AM-6 PM; Thu 10 AM-8 PM; Fri 10 AM-6 PM; Sat 10 AM-5 PM; Sun closed',
    );
    expect(branchHours('<p>Closed for renovation</p>')).toBeNull();
  });

  it('keeps no names of the people who drew the map', () => {
    const [toilet] = toMapped([
      {
        type: 'node',
        id: 5,
        lat: 40.7123456,
        lon: -74,
        timestamp: '2024-02-03T00:00:00Z',
        tags: { amenity: 'toilets', access: 'yes', check_date: '2026-05-01' },
        ...({ user: 'someone', uid: 7 } as object),
      },
    ]);
    expect(toilet).toEqual({ id: 'node/5', lat: 40.71235, lon: -74, seen: '2026-05-01', tags: { access: 'yes' } });
  });
});

describe('distances and shapes', () => {
  const square: MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [-74, 40.7],
          [-73.99, 40.7],
          [-73.99, 40.71],
          [-74, 40.71],
          [-74, 40.7],
        ],
      ],
    ],
  };

  it('are right for New York', () => {
    // Times Square to Grand Central is about 900 meters.
    expect(meters({ lat: 40.758, lon: -73.9855 }, { lat: 40.7527, lon: -73.9772 })).toBeGreaterThan(850);
    expect(meters({ lat: 40.758, lon: -73.9855 }, { lat: 40.7527, lon: -73.9772 })).toBeLessThan(950);
    expect(inside({ lat: 40.705, lon: -73.995 }, square)).toBe(true);
    expect(inside({ lat: 40.72, lon: -73.995 }, square)).toBe(false);
    expect(centroid(square).lat).toBeCloseTo(40.705, 4);
  });
});

describe('the files', () => {
  const list = file([place('a', { name: 'Tom, "Dick" and Harry' }), place('b')]);

  it('put one place on each line', () => {
    const lines = placesJson(list).split('\n');
    expect(lines.filter((l) => l.startsWith('{"id":'))).toHaveLength(2);
    expect(JSON.parse(placesJson(list))).toEqual(list);
  });

  it('write coordinates the way maps want them', () => {
    expect(JSON.parse(placesGeoJson(list)).features[0].geometry).toEqual({
      type: 'Point',
      coordinates: [-73.98, 40.75],
    });
  });

  it('quote text in the spreadsheet', () => {
    expect(placesCsv(list).split('\n')[1]).toMatch(/^a,"Tom, ""Dick"" and Harry",park,/);
  });
});
