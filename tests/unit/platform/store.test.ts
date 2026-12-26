import { beforeEach, describe, expect, it } from 'vitest';
import { memorySql } from '../../../scripts/site/api.ts';
import type { ReportKind } from '../../../src/lib/types.ts';
import { household, LIMITS, type Sql, Store } from '../../../workers/reports/src/store.ts';

const HOUR = 3_600_000;
const NOON = Date.parse('2026-12-25T17:00:00Z');

let sql: Sql;
let store: Store;
beforeEach(() => {
  sql = memorySql();
  store = new Store(sql);
});

const say = (person: number | string, kind: ReportKind, place: string, at = NOON) =>
  store.report({ place, kind, address: typeof person === 'number' ? `203.0.113.${person}` : person }, at);

describe('when a "closed" counts', () => {
  it('shows one tap to the next person', async () => {
    expect(await say(1, 'closed', 'bryant-park')).toBe('ok');
    expect(store.summary(NOON + 60_000)).toEqual({
      'bryant-park': { open: 0, closed: 1, dirty: 0, wrong: 0, last: '2026-12-25T17:00:00.000Z' },
    });
  });

  it('forgets one voice after 12 hours, and two after 48', async () => {
    await say(1, 'closed', 'alone');
    await say(1, 'closed', 'together');
    await say(2, 'closed', 'together');
    expect(Object.keys(store.summary(NOON + 13 * HOUR))).toEqual(['together']);
    expect(store.summary(NOON + 49 * HOUR)).toEqual({});
  });

  it('drops everything one person said alone from the fourth place on', async () => {
    for (const place of ['a', 'b', 'c']) await say(1, 'closed', place);
    expect(Object.keys(store.summary(NOON + 1))).toEqual(['a', 'b', 'c']);
    await say(1, 'closed', 'd');
    expect(store.summary(NOON + 2)).toEqual({});
  });

  it('still believes that person where someone else agrees', async () => {
    for (const place of ['a', 'b', 'c', 'd', 'e']) await say(1, 'closed', place);
    await say(2, 'closed', 'c');
    expect(store.summary(NOON + 1)).toMatchObject({ c: { closed: 2 } });
    expect(Object.keys(store.summary(NOON + 1))).toEqual(['c']);
  });

  it('does not count one person twice, not even with a new address in the same home', async () => {
    await say('2600:4040:1234:5600::1', 'closed', 'a');
    await say('2600:4040:1234:5600:abcd::99', 'closed', 'a', NOON + 4 * HOUR);
    expect(store.summary(NOON + 5 * HOUR).a?.closed).toBe(1);
  });

  it('does not count the same person as two on two days', async () => {
    await say(1, 'closed', 'a', NOON);
    await say(1, 'closed', 'a', NOON + 20 * HOUR);
    expect(store.summary(NOON + 21 * HOUR).a?.closed).toBe(1);
  });

  it('stops counting single voices in a storm of them', async () => {
    for (let i = 0; i <= LIMITS.storm; i += 1) await say(i + 1, 'closed', `place-${i}`);
    expect(store.summary(NOON + 1)).toEqual({});
    await say(100, 'closed', 'place-3');
    expect(store.summary(NOON + 2)).toMatchObject({ 'place-3': { closed: 2 } });
    // Calm again: the storm is more than six hours old, and the voices less than twelve.
    expect(Object.keys(store.summary(NOON + 7 * HOUR)).length).toBe(LIMITS.storm + 1);
  });

  it('lets the newest win, both ways', async () => {
    await say(1, 'closed', 'a', NOON);
    await say(2, 'closed', 'a', NOON + 1);
    await say(3, 'open', 'a', NOON + HOUR);
    expect(store.summary(NOON + HOUR + 1).a).toMatchObject({ open: 1, closed: 0 });
    await say(4, 'closed', 'a', NOON + 2 * HOUR);
    expect(store.summary(NOON + 2 * HOUR + 1).a).toMatchObject({ open: 0, closed: 1 });
  });
});

describe('someone who says "open" everywhere', () => {
  it('cannot wipe out what others said', async () => {
    await say(1, 'closed', 'a');
    await say(2, 'closed', 'a');
    await say(3, 'closed', 'b');
    for (const place of ['a', 'b', 'c', 'd', 'e']) await say(9, 'open', place, NOON + HOUR);
    const summary = store.summary(NOON + HOUR + 1);
    expect(Object.keys(summary).sort()).toEqual(['a', 'b']);
    expect(summary.a).toMatchObject({ open: 0, closed: 2 });
    expect(summary.b).toMatchObject({ open: 0, closed: 1 });
  });
});

describe('limits', () => {
  it('takes one report per person and place in three hours, and lets a person change their mind', async () => {
    expect(await say(1, 'closed', 'a')).toBe('ok');
    expect(await say(1, 'closed', 'a', NOON + HOUR)).toBe('again');
    expect(await say(1, 'open', 'a', NOON + HOUR)).toBe('ok');
    expect(store.summary(NOON + HOUR + 1).a).toMatchObject({ open: 1, closed: 0 });
    expect(await say(1, 'closed', 'a', NOON + 5 * HOUR)).toBe('ok');
  });

  it('stops one person after a day of tapping, changes of mind included', async () => {
    for (let i = 0; i < LIMITS.person; i += 1) {
      expect(await say(1, i % 2 ? 'open' : 'closed', 'a', NOON + i)).toBe('ok');
    }
    expect(await say(1, 'closed', 'b', NOON + 100)).toBe('limit');
    expect(await say(2, 'closed', 'b', NOON + 100)).toBe('ok');
    expect(await say(1, 'closed', 'b', NOON + 24 * HOUR)).toBe('ok');
  });

  it('stops everybody when a day has seen too many', async () => {
    await say(1, 'open', 'a');
    sql.exec('UPDATE days SET reports = ?', LIMITS.everybody);
    expect(await say(2, 'open', 'a')).toBe('full');
  });

  it('two taps at the same moment count once', async () => {
    const both = await Promise.all([say(1, 'closed', 'a'), say(1, 'closed', 'a')]);
    expect(both.sort()).toEqual(['again', 'ok']);
  });

  it('counts a report from the moment of the tap, not from when the signal came back', async () => {
    await store.report({ place: 'a', kind: 'closed', address: '203.0.113.1', ago: 90 }, NOON);
    expect(store.summary(NOON).a?.last).toBe('2026-12-25T15:30:00.000Z');
  });
});

describe('what is kept', () => {
  it('never stores an address, and cannot find one again after two days', async () => {
    await say('203.0.113.77', 'closed', 'a');
    await store.suggest({ name: 'New one', how: 'Upstairs', lat: 40.7, lon: -74, address: '203.0.113.77' }, NOON);
    const all = () =>
      JSON.stringify(
        ['days', 'reports', 'tally', 'suggestions'].map((table) => sql.exec(`SELECT * FROM ${table}`).toArray()),
      );
    expect(all()).not.toContain('203.0.113');
    const { salt } = sql.exec('SELECT salt FROM days').toArray()[0] as { salt: string };
    expect(salt).toMatch(/^[0-9a-f]{64}$/);

    store.clean(NOON + 49 * HOUR);
    expect(all()).not.toContain(salt);
  });

  it('gives the same person another name every day', async () => {
    await say(1, 'closed', 'a', NOON);
    await say(1, 'closed', 'b', NOON + 24 * HOUR);
    const names = sql.exec('SELECT DISTINCT who FROM reports').toArray();
    expect(names.length).toBe(2);
  });

  it('cleans up until nothing is left, and then says so', async () => {
    await say(1, 'closed', 'a');
    expect(store.clean(NOON + HOUR)).toBe(true);
    expect(store.summary(NOON + HOUR).a?.closed).toBe(1);
    expect(store.clean(NOON + 50 * HOUR)).toBe(true); // the anonymous daily count stays for the digest
    expect(store.clean(NOON + 32 * 24 * HOUR)).toBe(false);
  });
});

describe('digest', () => {
  it('holds new suggestions, and places that more than one person or day says are closed or wrong', async () => {
    await say(1, 'closed', 'once');
    await say(1, 'closed', 'twice');
    await say(2, 'closed', 'twice');
    await say(3, 'wrong', 'two-days', NOON);
    await say(3, 'wrong', 'two-days', NOON + 24 * HOUR);
    await say(4, 'dirty', 'dirty');
    await say(5, 'dirty', 'dirty');
    await store.suggest({ name: 'Pier 99', how: 'By the gate', lat: 40.77, lon: -73.99, address: '203.0.113.9' }, NOON);

    const digest = store.digest(NOON + 25 * HOUR);
    expect(digest.places).toEqual([
      { place: 'twice', kind: 'closed', people: 2, days: 1, last: '2026-12-25' },
      { place: 'two-days', kind: 'wrong', people: 2, days: 2, last: '2026-12-26' },
    ]);
    expect(digest.suggestions).toEqual([
      { id: 1, name: 'Pier 99', how: 'By the gate', lat: 40.77, lon: -73.99, day: '2026-12-25' },
    ]);
    expect(JSON.stringify(digest)).not.toContain('who');

    store.settle({ places: digest.places, suggestions: digest.suggestions.map(({ id }) => id) });
    expect(store.digest(NOON + 25 * HOUR)).toEqual({ suggestions: [], places: [] });
  });

  it('takes a few suggestions from one person, and each only once', async () => {
    const send = (name: string) =>
      store.suggest({ name, how: 'Upstairs', lat: 40.7, lon: -74, address: '203.0.113.1' }, NOON);
    expect(await send('One')).toBe('ok');
    expect(await send('One')).toBe('again');
    for (const name of ['Two', 'Three', 'Four', 'Five']) expect(await send(name)).toBe('ok');
    expect(await send('Six')).toBe('limit');
  });
});

describe('household', () => {
  it('takes the first half of an IPv6 address, however it is written', () => {
    expect(household('203.0.113.7')).toBe('203.0.113.7');
    expect(household('2600:4040:1234:5600:1:2:3:4')).toBe('2600:4040:1234:5600');
    expect(household('2600:4040::1')).toBe('2600:4040:0:0');
    expect(household('2600:4040:0:0::1')).toBe('2600:4040:0:0');
    expect(household('::1')).toBe('0:0:0:0');
  });
});
