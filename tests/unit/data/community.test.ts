import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCommunity, checkPlace } from '../../../scripts/data/check.ts';
import {
  applyFix,
  CHOICES,
  checkFix,
  checkSpot,
  type Fix,
  fixChanges,
  readCommunity,
  type Spot,
  spotDraft,
  TEXTS,
} from '../../../scripts/data/lib/community.ts';
import type { Place } from '../../../src/lib/types.ts';

const TODAY = '2026-12-26';
const spot: Spot = {
  name: 'Brookfield Place',
  kind: 'store',
  lat: 40.71325,
  lon: -74.01537,
  access: 'walk-in',
  hours: 'Mon-Sat 10 AM-8 PM; Sun 11 AM-6 PM',
  source: { type: 'website', url: 'https://example.com/visit', checked: '2026-12-25' },
};
const fix: Fix = {
  reason: 'The library closed for repairs in December.',
  source: { type: 'visit', checked: '2026-12-25' },
  set: { status: 'closed', statusNote: 'Closed for repairs until spring' },
};
const without = <T extends object>(object: T, key: keyof T) => {
  const { [key]: _, ...rest } = object;
  return rest;
};

describe('a spot file', () => {
  it('passes when it is complete', () => {
    expect(checkSpot({ $schema: '../schema/spot.schema.json', ...spot }, TODAY)).toEqual([]);
  });

  it.each([
    ['a missing name', without(spot, 'name'), /"name" is missing.*Brookfield Place/],
    ['a missing source', without(spot, 'source'), /"source" is missing/],
    ['a kind we do not have', { ...spot, kind: 'mall' }, /"kind" is "mall"\. Use one of: "park"/],
    ['swapped coordinates', { ...spot, lat: -74.01, lon: 40.71 }, /wrong way around/],
    ['a pin in New Jersey', { ...spot, lat: 40.73, lon: -74.4 }, /outside New York City/],
    ['coordinates in quotes', { ...spot, lat: '40.71' }, /numbers without quotes/],
    ['hours nobody can read', { ...spot, hours: '9-5' }, /could not be read.*Mon-Fri 8 AM-10 PM/],
    ['a bad date', { ...spot, dates: { '12/25/2026': 'closed' } }, /YEAR-MONTH-DAY/],
    ['a word in the wrong case', { ...spot, stepfree: 'yes' }, /Did you mean "stepFree"/],
    ['shouting', { ...spot, name: 'BROOKFIELD PLACE' }, /all capitals/],
    [
      'a website without a link',
      { ...spot, source: { type: 'website', checked: '2026-12-25' } },
      /"source\.url" is missing/,
    ],
    ['a date in the future', { ...spot, source: { type: 'visit', checked: '2027-06-01' } }, /in the future/],
  ])('explains %s', (_, data, message) => {
    expect(checkSpot(data, TODAY).join(' ')).toMatch(message);
  });

  it('becomes a place that says how it was checked', () => {
    const draft = spotDraft('brookfield-place', spot);
    expect(draft).toMatchObject({ id: 'brookfield-place', trust: 'verified', status: 'open', stepFree: null });
    expect(draft.hours?.week[0]).toEqual([[660, 1080]]);
    expect(draft.sources).toEqual([{ id: 'venue', url: 'https://example.com/visit', checked: '2026-12-25' }]);
    expect(spotDraft('x', { ...spot, source: { type: 'visit', checked: TODAY } }).trust).toBe('community');
  });
});

describe('a fix file', () => {
  it('passes when it is complete', () => expect(checkFix(fix, TODAY)).toEqual([]));

  it.each([
    ['no reason', without(fix, 'reason'), /"reason" is missing/],
    ['nothing to change', { ...fix, set: {} }, /"set" is missing/],
    ['a field outside "set"', { ...fix, status: 'closed' }, /Move it inside "set"/],
    ['a status we do not have', { ...fix, set: { status: 'shut' } }, /"set\.status" is "shut"/],
  ])('explains %s', (_, data, message) => {
    expect(checkFix(data, TODAY).join(' ')).toMatch(message);
  });

  it('wins over the sources, and leaves its own source behind', () => {
    const draft = spotDraft('x', spot);
    applyFix(draft, fix);
    expect(draft).toMatchObject({ status: 'closed', statusNote: 'Closed for repairs until spring' });
    expect(draft.sources.at(-1)).toEqual({ id: 'community', checked: '2026-12-25' });
  });

  it('has nothing left to change once the sources say the same', () => {
    const draft = spotDraft('x', { ...spot, status: 'closed', statusNote: 'Closed for repairs until spring' });
    expect(fixChanges(draft, fix)).toEqual({});
    const hours: Fix = { ...fix, set: { hours: 'Sun 11 AM-6 PM; Mon-Sat 10 AM-8 PM' } };
    expect(fixChanges(spotDraft('x', spot), hours)).toEqual({});
  });

  it('drops the old note when it reopens a place', () => {
    const draft = spotDraft('x', { ...spot, status: 'closed', statusNote: 'Closed for construction' });
    applyFix(draft, { ...fix, set: { status: 'open' } });
    expect(draft.status).toBe('open');
    expect(draft.statusNote).toBeUndefined();
  });

  it('can change only some days', () => {
    const draft = spotDraft('x', spot);
    applyFix(draft, { ...fix, set: { dates: { '2026-12-31': '10 AM-3 PM' } } });
    expect(draft.hours?.dates).toEqual({ '2026-12-31': [[600, 900]] });
    expect(draft.hours?.week[0]).toEqual([[660, 1080]]);
  });
});

describe('the folders', () => {
  const root = mkdtempSync(join(tmpdir(), 'gotta-go-'));
  for (const folder of ['spots', 'fixes']) mkdirSync(join(root, 'data', folder), { recursive: true });
  writeFileSync(join(root, 'data/spots/brookfield-place.json'), JSON.stringify(spot));
  writeFileSync(join(root, 'data/spots/Bad Name.json'), JSON.stringify(spot));
  writeFileSync(join(root, 'data/spots/broken.json'), '{"name": "x",}');
  writeFileSync(join(root, 'data/fixes/no-such-place.json'), JSON.stringify(fix));

  it('reads the good files and explains the others', () => {
    const community = readCommunity(root, TODAY);
    expect(community.spots.map((s) => s.id)).toEqual(['brookfield-place']);
    expect(community.problems.map((p) => p.message).join('\n')).toMatch(/Rename the file to "bad-name\.json"/);
    expect(community.problems.map((p) => p.message).join('\n')).toMatch(/not valid JSON/);
  });

  it('notices a fix for a place that does not exist', () => {
    const problems = checkCommunity(readCommunity(root, TODAY), [], TODAY);
    expect(problems.map((p) => p.message).join('\n')).toMatch(/No place has the id "no-such-place"/);
  });
});

describe('the schemas that editors use', () => {
  const schema = (name: string) => JSON.parse(readFileSync(`data/schema/${name}.schema.json`, 'utf8'));

  it('know the same fields and choices as the checks', () => {
    const fields = schema('spot').properties;
    const known = [...Object.keys(CHOICES), ...Object.keys(TEXTS), 'lat', 'lon', 'hours', 'dates', 'url'];
    expect(Object.keys(fields).sort()).toEqual([...known, '$schema', 'source'].sort());
    for (const [field, choices] of Object.entries(CHOICES)) {
      if (field !== 'period') expect(fields[field].enum).toEqual([...choices]);
    }
    for (const [field, max] of Object.entries(TEXTS)) expect(fields[field].maxLength).toBe(max);
    expect(Object.keys(schema('fix').properties.set.properties).sort()).toEqual(known.sort());
  });
});

describe('a finished place', () => {
  const place: Place = {
    ...(({ keys: _k, ...rest }) => rest)(spotDraft('brookfield-place', spot)),
    id: 'brookfield-place',
    borough: 'Manhattan',
    hood: 'Battery Park City',
    updated: TODAY,
  };

  it('passes', () => expect(checkPlace(place)).toEqual([]));

  it('must say why it is closed, and where it came from', () => {
    expect(checkPlace({ ...place, status: 'closed', sources: [] })).toHaveLength(2);
  });
});
