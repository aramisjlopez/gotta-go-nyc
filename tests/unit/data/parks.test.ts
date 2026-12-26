import { describe, expect, it } from 'vitest';
import { buildingName, isCold, parkVerdict, readVisits, type Visit } from '../../../scripts/data/sources/parks.ts';

const winter = '2026-12-26';
const summer = '2027-07-04';
const open = { open: true, seasonal: false };
const visit = (day: string, state: Visit['state']): Visit => ({ day, state });

describe('whether a park bathroom is open', () => {
  it('is open when nothing says otherwise', () => {
    expect(parkVerdict({ city: open, today: winter })).toEqual({ status: 'open', because: 'open' });
  });

  it('believes a long closure over the city list', () => {
    const verdict = parkVerdict({ city: open, park: { closed: 'Repairs', visits: [] }, today: winter });
    expect(verdict).toMatchObject({ status: 'closed', statusNote: 'Closed for repairs' });
  });

  it('says when a visit after the closure found it usable, but still calls it closed', () => {
    const park = { closed: 'Capital', visits: [visit('2026-12-10', 'open')] };
    expect(parkVerdict({ city: open, park, today: winter })).toMatchObject({
      status: 'closed',
      statusNote: 'Closed for construction. A park supervisor could use it on December 10, so it may be back',
    });
  });

  it('is gone when it is closed for good', () => {
    const park = { closed: 'Permanently Closed', visits: [] };
    expect(parkVerdict({ city: { ...open, open: false }, park, today: winter }).status).toBe('gone');
  });

  it('shuts the ones without heat in winter, unless somebody just found them open', () => {
    const park = { winterized: 'No heat', visits: [] as Visit[] };
    expect(parkVerdict({ city: open, park, today: winter }).status).toBe('winter');
    expect(parkVerdict({ city: open, park, today: summer }).status).toBe('open');
    park.visits = [visit('2026-12-01', 'shut'), visit('2026-12-14', 'open')];
    expect(parkVerdict({ city: open, park, today: winter })).toMatchObject({
      status: 'open',
      statusNote: 'Shuts when it gets too cold. A park supervisor found it open on December 14',
    });
    park.visits = [visit('2026-12-01', 'open'), visit('2026-12-14', 'shut')];
    expect(parkVerdict({ city: open, park, today: winter }).status).toBe('winter');
  });

  it('needs two locked doors in a row to doubt the city list', () => {
    const once = { visits: [visit('2026-12-05', 'open'), visit('2026-12-14', 'shut')] };
    expect(parkVerdict({ city: open, park: once, today: winter })).toMatchObject({
      status: 'open',
      statusNote: 'A park supervisor found it locked on December 14',
    });
    const twice = { visits: [visit('2026-12-05', 'shut'), visit('2026-12-14', 'shut')] };
    expect(parkVerdict({ city: open, park: twice, today: winter })).toMatchObject({
      status: 'closed',
      because: 'listed as open, found locked again and again',
    });
  });

  it('forgets visits from long ago', () => {
    const park = { visits: [visit('2026-08-05', 'shut'), visit('2026-08-14', 'shut')] };
    expect(parkVerdict({ city: open, park, today: winter }).status).toBe('open');
  });

  it('knows which months are cold', () => {
    expect(['2026-11-01', '2026-12-26', '2027-04-15'].map(isCold)).toEqual([true, true, true]);
    expect(['2026-10-31', '2027-04-16', '2027-07-04'].map(isCold)).toEqual([false, false, false]);
  });
});

describe("supervisors' visits", () => {
  it('reads a visit where nothing could be rated as a locked door', () => {
    const visits = [
      { inspection_id: '1', omppropid: 'M010', inspection_date: '2026-12-01T00:00:00.000' },
      { inspection_id: '2', omppropid: 'M010', inspection_date: '2026-12-08T00:00:00.000' },
      { inspection_id: '3', omppropid: 'M010', inspection_date: '2026-12-15T00:00:00.000' },
      { inspection_id: '4', omppropid: 'M010', inspection_date: '2026-12-16T00:00:00.000' },
    ];
    const rows = [
      { inspection_id: '1', results: 'A', n: '8' },
      { inspection_id: '2', results: 'N', findings: 'Not Available', n: '8' },
      { inspection_id: '3', results: 'A', n: '4' },
      { inspection_id: '3', results: 'N/A', n: '4' },
    ];
    expect(readVisits(visits, rows).get('M010')).toEqual([
      visit('2026-12-01', 'open'),
      visit('2026-12-08', 'shut'),
      visit('2026-12-15', 'mixed'),
    ]);
  });
});

describe('building names', () => {
  it('drops the words that say it is a bathroom', () => {
    expect(buildingName('Waring Playground Public Restroom')).toBe('Waring Playground');
    expect(buildingName('FMCP-Carousel Loop Public Restroom')).toBe('Carousel Loop');
  });
});
