import { describe, expect, it } from 'vitest';
import { checkFix, checkSpot } from '../../../scripts/data/lib/community.ts';
import { parseHours } from '../../../scripts/data/lib/hours-text.ts';
import { compare } from '../../../scripts/repo/changes.ts';
import { write } from '../../../scripts/repo/digest.ts';
import { convert, type Issue, readPin, shorten } from '../../../scripts/repo/from-issue.ts';
import { codeBlock, plain, quote } from '../../../scripts/repo/github.ts';
import { landing } from '../../../scripts/site/feed.ts';
import type { Week } from '../../../src/lib/types.ts';
import { place, placesFile } from './fakes.ts';

describe('words from strangers', () => {
  it('lose links, addresses, numbers to call and anything invisible', () => {
    expect(plain('Go to https://buy.example/x now,\n\nor www.buy.example')).toBe('Go to (link) now, or (link)');
    expect(plain('mail me@example.com or call (212) 555-0134')).toBe('mail (email) or call (phone)');
    expect(plain('a\u202eb\u0000c\u200bd')).toBe('a b c d');
    expect(plain('x'.repeat(500), 20)).toBe(`${'x'.repeat(19)}…`);
    expect(plain('425 6th Ave at W 10th St, 40.73461, -73.99912')).toBe(
      '425 6th Ave at W 10th St, 40.73461, -73.99912',
    );
  });

  it('cannot mention, format or close the quote they are in', () => {
    expect(quote('@maintainer **look** #1 `rm -rf` <img src=x>')).toBe(
      "`@maintainer **look** #1 'rm -rf' <img src=x>`",
    );
    expect(quote('  ')).toBe('(nothing)');
    expect(codeBlock('a\n```\n@b')).toBe("```text\na\n'''\n@b\n```");
  });
});

describe('the digest', () => {
  const digest = {
    suggestions: [
      {
        id: 1,
        name: 'Pier `99` @all',
        how: 'Gate\n# big https://x.example',
        lat: 40.7712,
        lon: -73.9949,
        day: '2026-12-24',
      },
    ],
    places: [
      { place: 'bryant-park', kind: 'closed' as const, people: 3, days: 2, last: '2026-12-24' },
      { place: 'not-in-the-list', kind: 'closed' as const, people: 9, days: 9, last: '2026-12-24' },
    ],
  };

  it('is one list with a way to act on each line', () => {
    const text = write(digest, [{ id: 'bryant-park', name: 'Bryant Park' }]) ?? '';
    expect(text).toContain('**`Bryant Park`** closed: 3 people on 2 days, the last on 2026-12-24.');
    expect(text).toContain("- [ ] `Pier '99' @all`, sent 2026-12-24");
    expect(text).toContain('`Gate # big (link)`');
    expect(text).toContain('template=1-add-a-bathroom.yml');
    expect(text).not.toContain('not-in-the-list');
    expect(text).not.toContain('x.example');
  });

  it('is not written when there is nothing in it', () => {
    expect(write({ suggestions: [], places: [] }, [])).toBeNull();
  });
});

describe('an approved form', () => {
  const list = [
    place('bryant-park', { name: 'Bryant Park' }),
    place('tompkins-a', { name: 'Tompkins Square', lat: 40.7265, lon: -73.9815 }),
    place('tompkins-b', { name: 'Tompkins Square', lat: 40.7268, lon: -73.9817 }),
  ];
  const readable = (text: string) => /^mon-fri/i.test(text);
  const issue = (body: string): Issue => ({
    number: 12,
    body,
    created_at: '2026-12-25T15:00:00Z',
    user: { login: 'someone', id: 1 },
  });
  const form = (answers: Record<string, string>) =>
    Object.entries(answers)
      .map(([label, answer]) => `### ${label}\r\n\r\n${answer}`)
      .join('\r\n\r\n');

  const good = {
    'Name of the place': 'Jefferson Market Library',
    'Address or cross streets': '425 6th Ave at W 10th St, Manhattan',
    'Latitude and longitude': '40.734612, -73.999123',
    'Kind of place': 'Library',
    'What do you have to do to get in?': 'Ask staff, or ask for a key',
    'How do you find it once you are there?': 'Third floor, past the elevators.',
    'When is it open?': 'Mon-Fri 8 AM-6 PM\nSat 10 AM-4 PM',
    'What did you see there?': '- [X] Step-free from the street\n- [ ] Changing table\n- [x] All-gender restroom',
    'How do we know?': 'I used it on November 3',
    'Is it free?': '- [X] Anyone can use it without buying anything, paying a fee or holding a ticket',
  };

  const fix = (more: Record<string, string>) =>
    convert(
      issue(
        form({
          'Which bathroom?': 'Bryant Park',
          'Place ID': 'bryant-park',
          'What is wrong?': 'It is closed for now',
          'What did you see, and when?': 'Locked on December 5 at 2 PM. A sign says closed for repairs.',
          'What should it say instead?': '_No response_',
          'Is there a link or a photo?': '_No response_',
          ...more,
        }),
      ),
      list,
      readable,
    );

  it('becomes a new place', () => {
    expect(convert(issue(form(good)), list, readable)).toEqual({
      ok: true,
      file: 'data/spots/jefferson-market-library.json',
      title: 'Add Jefferson Market Library',
      notes: [],
      data: {
        $schema: '../schema/spot.schema.json',
        name: 'Jefferson Market Library',
        kind: 'library',
        lat: 40.73461,
        lon: -73.99912,
        address: '425 6th Ave at W 10th St, Manhattan',
        find: 'Third floor, past the elevators.',
        access: 'ask',
        hours: 'Mon-Fri 8 AM-6 PM; Sat 10 AM-4 PM',
        stepFree: 'yes',
        gender: 'all-gender',
        source: { type: 'visit', checked: '2026-12-25', says: 'I used it on November 3' },
      },
    });
  });

  it('writes files that pass the checks for files in data/', () => {
    const read = (text: string) => parseHours(text).ok;
    for (const answers of [
      good,
      { ...good, 'Address or cross streets': '40.734612, -73.999123' },
      { ...good, 'When is it open?': 'Every day 6 AM to dusk', 'How do we know?': 'https://example.com/visit' },
      {
        ...good,
        'How do we know?': '_No response_',
        'How do you find it once you are there?': '<b>Left</b> of the gate',
      },
    ]) {
      const result = convert(issue(form(answers)), list, read);
      expect(result.ok && checkSpot(result.data, '2026-12-25')).toEqual([]);
    }
    for (const answers of [
      { 'What did you see, and when?': 'closed' },
      { 'What is wrong?': 'It is gone for good' },
      { 'What is wrong?': 'It needs a purchase, a fee or a ticket' },
      { 'What is wrong?': 'The hours are wrong', 'What should it say instead?': 'Mon-Fri 9 AM-5 PM' },
      { 'What is wrong?': 'How to get in is wrong', 'What should it say instead?': 'Ask at the desk' },
    ] as Record<string, string>[]) {
      const result = fix(answers);
      expect(result.ok && checkFix(result.data, '2026-12-25')).toEqual([]);
    }
  });

  it('says what it could not read, and what may be there twice', () => {
    const result = convert(
      issue(
        form({
          ...good,
          'Name of the place': 'Bryant Park',
          'Latitude and longitude': '-73.9832, 40.7536',
          'When is it open?': 'whenever',
          'How do we know?': 'https://bryantpark.org/restrooms.',
        }),
      ),
      list,
      readable,
    );
    expect(result).toMatchObject({
      ok: true,
      file: 'data/spots/bryant-park-2.json',
      data: { lat: 40.7536, lon: -73.9832, source: { type: 'other', url: 'https://bryantpark.org/restrooms' } },
    });
    const notes = result.ok ? result.notes.join('\n') : '';
    expect(notes).toContain('already a place called');
    expect(notes).toContain('could not be read');
    expect(notes).toContain('Within 60 m');
    expect(result.ok && 'hours' in result.data).toBe(false);
  });

  it('can only write into the two data folders', () => {
    const nasty = convert(
      issue(form({ ...good, 'Name of the place': '../../.github/workflows/x.yml $(rm -rf /)' })),
      list,
      readable,
    );
    expect(nasty.ok && nasty.file).toMatch(/^data\/spots\/[a-z0-9-]+\.json$/);
    const fix = convert(
      issue(form({ 'Which bathroom?': 'x', 'Place ID': '../../package', 'What is wrong?': 'It is gone for good' })),
      list,
      readable,
    );
    expect(fix.ok).toBe(false);
  });

  it('asks for a pin when there is none', () => {
    const result = convert(issue(form({ ...good, 'Latitude and longitude': '_No response_' })), list, readable);
    expect(result).toMatchObject({ ok: false, why: expect.stringContaining('has no pin') });
  });

  it('becomes a correction', () => {
    expect(fix({})).toMatchObject({
      ok: true,
      file: 'data/fixes/bryant-park.json',
      title: 'Fix Bryant Park',
      data: {
        reason: 'Locked on December 5 at 2 PM. A sign says closed for repairs.',
        source: { type: 'visit', checked: '2026-12-25' },
        set: { status: 'closed' },
      },
    });
    expect(
      fix({ 'What is wrong?': 'The hours are wrong', 'What should it say instead?': 'Mon-Fri 9-5' }),
    ).toMatchObject({
      data: { set: { hours: 'Mon-Fri 9-5' } },
    });
    expect(
      fix({
        'What is wrong?': 'The pin is in the wrong spot',
        'What should it say instead?': 'near 40.75361, -73.98312',
      }),
    ).toMatchObject({ data: { set: { lat: 40.75361, lon: -73.98312 } } });
    expect(fix({ 'Place ID': '_No response_' })).toMatchObject({ ok: true, file: 'data/fixes/bryant-park.json' });
  });

  it('is handed to a person when the answer is not clear', () => {
    expect(fix({ 'What is wrong?': 'The hours are wrong' })).toMatchObject({ ok: false });
    expect(fix({ 'What is wrong?': 'Another detail is wrong' })).toMatchObject({
      ok: false,
      file: 'data/fixes/bryant-park.json',
    });
    expect(fix({ 'Which bathroom?': 'Tompkins Square', 'Place ID': '' })).toMatchObject({
      ok: false,
      why: expect.stringContaining('matches 2 places'),
    });
    expect(convert(issue('Hello'), list, readable)).toMatchObject({ ok: false });
  });

  it('reads pins and shortens at a sentence', () => {
    expect(readPin('40.7536,-73.9832')).toEqual({ lat: 40.7536, lon: -73.9832 });
    expect(readPin('51.5, -0.12')).toBeNull();
    expect(readPin('somewhere')).toBeNull();
    expect(shorten('First sentence here. Second one is long.', 30)).toBe('First sentence here.');
    expect(shorten('no sentence at all, just many words', 20)).toBe('no sentence at all');
  });
});

describe('the words for a refresh', () => {
  const before = placesFile('2026-12-24T10:00:00Z', [
    place('a', { name: 'A' }),
    place('b', { name: 'B', hours: { week: [[], [[480, 960]], [], [], [], [], []] } }),
    place('c', { name: 'C' }),
  ]);

  it('say what is new, and nothing when nothing is', () => {
    const after = placesFile('2026-12-25T10:00:00Z', [
      place('a', { name: 'A', status: 'closed', statusNote: 'Closed for repairs' }),
      place('b', { name: 'B', hours: { week: [[], [[480, 1080]], [], [], [], [], []] } }),
      place('d', { name: 'D' }),
    ]);
    const { size, title, body } = compare(before, after);
    expect(size).toBe('real');
    expect(title).toBe('Refresh the list: 1 new, 1 removed, 1 opened or closed, hours of 1, details of 1');
    expect(body).toContain('- D, Midtown');
    expect(body).toContain('- A: closed. Closed for repairs');
    expect(body).toMatch(/- B: Monday 8 AM to 4 PM.* → Monday 8 AM to 6 PM/);
    expect(compare(before, before).size).toBe('none');
    expect(compare(before, { ...before, generated: '2026-12-25T10:00:00Z' }).size).toBe('none');
  });

  it('do not call a holiday that has passed news', () => {
    const [xmas, later] = [structuredClone(before), structuredClone(before)];
    const week = [[], [], [], [], [], [], []] as unknown as Week;
    for (const row of xmas.places) row.hours = { week, dates: { '2026-12-25': [], '2027-01-01': [] } };
    for (const row of later.places) row.hours = { week, dates: { '2027-01-01': [] } };
    expect(compare(xmas, { ...later, generated: '2026-12-26T10:00:00Z' }).size).toBe('dates');
    expect(compare(later, { ...xmas, generated: '2026-12-24T10:00:00Z' }).size).toBe('real');
  });

  it('know a new date from news', () => {
    const checked = structuredClone(before);
    for (const row of checked.places) for (const source of row.sources) source.checked = '2026-12-25';
    expect(compare(before, checked).size).toBe('dates');
  });
});

describe('the page of the data feed', () => {
  const file = placesFile('2026-12-25T10:00:00Z', [place('a'), place('b'), place('c', { status: 'gone' })]);

  it('lists the files that are there, and counts the places that are', () => {
    const page = landing(file, { 'places.json': 900_000, 'places.csv': 400_000 });
    expect(page).toContain('<p>2 places. This list was made on December 25, 2026.</p>');
    expect(page).toContain('href="places.json"');
    expect(page).toContain('href="places.csv"');
    expect(page).toContain('href="version.json"');
    expect(page).not.toContain('places.geojson');
  });
});
