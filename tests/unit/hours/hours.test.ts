import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { hoursFrom } from '../../../scripts/data/lib/community.ts';
import { parseHours } from '../../../scripts/data/lib/hours-text.ts';
import { hoursTable, newYork, openNow, staysLater } from '../../../src/lib/hours.ts';
import type { Hours, PlacesFile, Status } from '../../../src/lib/types.ts';

/** Real texts from the city's list, read by the real parser. */
const read = (text: string): Hours => {
  const parsed = parseHours(text);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.hours;
};
const at = (iso: string) => new Date(iso);
const ask = (hours: Hours | null, iso: string, status: Status = 'open') => openNow({ hours, status }, at(iso));
const time = (iso: string) => at(iso).getTime();

const PARK = read('8am-4pm, Open later seasonally');
const LIBRARY = read(
  'Monday\t10 am - 6 pm\nTuesday\t1 pm - 8 pm\nWednesday\t10 am - 6 pm\nThursday\t10 am - 8 pm\nFriday\t10 am - 6 pm\nSaturday\t10 am - 5 pm\nSunday\tCLOSED',
);

describe('New York time', () => {
  it('does not depend on the time zone of the phone', () => {
    expect(newYork(at('2026-12-26T04:30:00Z'))).toEqual({ ymd: '2026-12-25', weekday: 5, minutes: 23 * 60 + 30 });
    expect(newYork(at('2026-07-04T04:05:00Z'))).toEqual({ ymd: '2026-07-04', weekday: 6, minutes: 5 });
  });

  it('reads midnight as minute 0, not 24:00', () => {
    expect(newYork(at('2026-12-25T00:00:00-05:00')).minutes).toBe(0);
  });
});

describe('an ordinary week', () => {
  it('is open until closing time', () => {
    expect(ask(LIBRARY, '2026-12-15T14:00:00-05:00')).toEqual({
      state: 'open',
      closesAt: time('2026-12-15T20:00:00-05:00'),
    });
  });

  it('warns in the last half hour', () => {
    expect(ask(LIBRARY, '2026-12-15T19:29:00-05:00').state).toBe('open');
    expect(ask(LIBRARY, '2026-12-15T19:30:00-05:00').state).toBe('closing');
    expect(ask(LIBRARY, '2026-12-15T19:59:00-05:00').state).toBe('closing');
  });

  it('is closed at closing time, and knows the next opening', () => {
    expect(ask(LIBRARY, '2026-12-15T20:00:00-05:00')).toEqual({
      state: 'closed',
      why: 'hours',
      opensAt: time('2026-12-16T10:00:00-05:00'),
    });
  });

  it('looks past a closed day for the next opening', () => {
    // Saturday evening: Sunday is closed, Monday opens at 10.
    expect(ask(LIBRARY, '2026-12-19T18:00:00-05:00').opensAt).toBe(time('2026-12-21T10:00:00-05:00'));
  });

  it('says so when it is open around the clock', () => {
    expect(ask(read('24/7'), '2026-12-25T03:00:00-05:00')).toEqual({ state: 'open', allDay: true });
  });

  it('does not guess when nobody publishes the hours', () => {
    expect(ask(null, '2026-12-15T14:00:00-05:00')).toEqual({ state: 'unknown' });
  });

  it('gives no next opening when there is none in the coming week', () => {
    const never: Hours = { week: [[], [], [], [], [], [], []] };
    expect(ask(never, '2026-12-15T14:00:00-05:00')).toEqual({ state: 'closed', why: 'hours' });
  });
});

describe('past midnight', () => {
  // Pier 57: "6am - 1am, 7am - 10pm"
  const pier = read('6am - 1am, 7am - 10pm');

  it("is still open at 12:30 AM on yesterday's hours", () => {
    expect(ask(pier, '2026-12-19T00:20:00-05:00')).toEqual({
      state: 'open',
      closesAt: time('2026-12-19T01:00:00-05:00'),
    });
    expect(ask(pier, '2026-12-19T00:45:00-05:00').state).toBe('closing');
  });

  it('is closed at 1 AM and opens again at 6', () => {
    expect(ask(pier, '2026-12-19T01:00:00-05:00')).toEqual({
      state: 'closed',
      why: 'hours',
      opensAt: time('2026-12-19T06:00:00-05:00'),
    });
  });

  it("closes at midnight on New Year's Eve and opens again in the new year", () => {
    const late = read('7am - 12am');
    expect(ask(late, '2026-12-31T23:45:00-05:00')).toEqual({
      state: 'closing',
      closesAt: time('2027-01-01T00:00:00-05:00'),
    });
    expect(ask(late, '2027-01-01T00:00:00-05:00').opensAt).toBe(time('2027-01-01T07:00:00-05:00'));
  });
});

describe('holidays', () => {
  const brooklyn = hoursFrom('Mon-Fri 10 AM-6 PM; Sat 10 AM-5 PM; Sun closed', {
    '2026-12-24': 'closed',
    '2026-12-25': 'closed',
    '2026-12-31': '10 AM-3 PM',
    '2027-01-01': 'closed',
  });

  it('is closed on Christmas Day, and says why', () => {
    expect(ask(brooklyn, '2026-12-25T13:00:00-05:00')).toEqual({
      state: 'closed',
      why: 'holiday',
      opensAt: time('2026-12-26T10:00:00-05:00'),
    });
  });

  it("closes early on New Year's Eve", () => {
    expect(ask(brooklyn, '2026-12-31T14:45:00-05:00')).toEqual({
      state: 'closing',
      closesAt: time('2026-12-31T15:00:00-05:00'),
    });
    expect(ask(brooklyn, '2026-12-31T16:00:00-05:00')).toMatchObject({
      state: 'closed',
      why: 'holiday',
      opensAt: time('2027-01-02T10:00:00-05:00'),
    });
  });

  it('is not a holiday on a day it is always closed', () => {
    expect(ask(brooklyn, '2026-12-27T13:00:00-05:00').why).toBe('hours');
  });
});

describe('dawn and dusk', () => {
  const garden = read('dawn - dusk');

  it('follows the sun: dark at 5:30 PM in December, light in June', () => {
    expect(ask(garden, '2026-12-26T16:30:00-05:00').state).toBe('open');
    expect(ask(garden, '2026-12-26T17:30:00-05:00').state).toBe('closed');
    expect(ask(garden, '2027-06-21T20:30:00-04:00').state).toBe('open');
    expect(ask(garden, '2027-06-21T21:30:00-04:00').state).toBe('closed');
  });
});

describe('park bathrooms: "8am-4pm, open later seasonally"', () => {
  it('is closed after 4 PM in winter', () => {
    expect(ask(PARK, '2026-12-26T13:00:00-05:00')).toEqual({
      state: 'open',
      closesAt: time('2026-12-26T16:00:00-05:00'),
    });
    expect(ask(PARK, '2026-12-26T16:30:00-05:00')).toMatchObject({ state: 'closed', why: 'hours' });
    expect(staysLater(PARK, at('2026-12-26T13:00:00-05:00'))).toBe(false);
  });

  it('says maybe between 4 PM and dusk in the warm months, and does not warn at 3:45', () => {
    expect(ask(PARK, '2027-07-04T15:45:00-04:00').state).toBe('open');
    expect(ask(PARK, '2027-07-04T18:00:00-04:00')).toEqual({
      state: 'maybe',
      opensAt: time('2027-07-05T08:00:00-04:00'),
    });
    expect(ask(PARK, '2027-07-04T21:30:00-04:00').state).toBe('closed');
    expect(staysLater(PARK, at('2027-07-04T12:00:00-04:00'))).toBe(true);
  });

  it('is closed before it opens, also in summer', () => {
    expect(ask(PARK, '2027-07-04T07:00:00-04:00')).toMatchObject({ state: 'closed', why: 'hours' });
  });
});

describe('seasons', () => {
  // A pier with a shorter winter, from the city's list.
  const pier = read('Fall, spring summer: 7am - 9pm. Winter: 7am - 5:30pm');

  it('wraps around the new year', () => {
    for (const day of ['2026-12-15', '2027-01-15', '2027-03-01']) {
      expect(ask(pier, `${day}T18:00:00-05:00`).state).toBe('closed');
    }
    expect(ask(pier, '2026-11-15T18:00:00-05:00').state).toBe('open');
    expect(ask(pier, '2027-04-15T18:00:00-04:00').state).toBe('open');
  });
});

describe('when the clocks change', () => {
  const early: Hours = { week: Array.from({ length: 7 }, () => [[60, 240]]) as unknown as Hours['week'] };

  it('keeps clock times right on the short day in March', () => {
    // On March 14, 2027, 2 AM becomes 3 AM. A place open 1 AM to 4 AM is open for two hours.
    expect(ask(early, '2027-03-14T01:30:00-05:00')).toEqual({
      state: 'open',
      closesAt: time('2027-03-14T04:00:00-04:00'),
    });
    expect(ask(LIBRARY, '2027-03-13T18:00:00-05:00').opensAt).toBe(time('2027-03-15T10:00:00-04:00'));
  });

  it('and on the long day in November', () => {
    expect(ask(early, '2026-11-01T01:30:00-05:00')).toEqual({
      state: 'open',
      closesAt: time('2026-11-01T04:00:00-05:00'),
    });
    expect(ask(PARK, '2026-10-31T23:00:00-04:00').opensAt).toBe(time('2026-11-01T08:00:00-05:00'));
  });
});

describe('places that are not in service', () => {
  it('says why', () => {
    expect(ask(PARK, '2026-12-26T13:00:00-05:00', 'closed')).toEqual({ state: 'closed', why: 'repairs' });
    expect(ask(PARK, '2026-12-26T13:00:00-05:00', 'gone')).toEqual({ state: 'closed', why: 'gone' });
    expect(ask(PARK, '2026-12-26T13:00:00-05:00', 'winter')).toEqual({ state: 'closed', why: 'winter' });
  });

  it('stops calling it winter when the warm weather is back', () => {
    expect(ask(PARK, '2027-06-20T13:00:00-04:00', 'winter').state).toBe('open');
  });
});

describe('the week table', () => {
  it('starts today and marks the holidays', () => {
    const hours = hoursFrom('Mon-Fri 10 AM-6 PM; Sat 10 AM-5 PM; Sun closed', { '2027-01-01': 'closed' });
    const rows = hoursTable(hours, at('2026-12-28T12:00:00-05:00'));
    expect(rows.map((r) => r.ymd)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(rows[0]).toMatchObject({ today: true, weekday: 1, special: false });
    expect(rows[4]).toMatchObject({ spans: [], special: true, today: false });
    expect(rows[6]).toMatchObject({ spans: [], special: false });
  });

  it('works out dusk for the day and says that it is dusk', () => {
    const [row] = hoursTable(read('7am - dusk'), at('2026-12-26T12:00:00-05:00'));
    expect(row?.spans?.[0]).toMatchObject({ open: 420, untilDusk: true, fromDawn: false });
    expect(row?.spans?.[0]?.close).toBeGreaterThan(17 * 60);
    expect(row?.spans?.[0]?.close).toBeLessThan(17 * 60 + 15);
  });

  it('is empty when the hours are not published', () => {
    expect(hoursTable(null)).toEqual([]);
  });

  it('marks closing times that are only the earliest ones', () => {
    expect(hoursTable(PARK, at('2027-07-04T12:00:00-04:00'))[0]?.orLater).toBe(true);
    expect(hoursTable(PARK, at('2026-12-26T12:00:00-05:00'))[0]?.orLater).toBe(false);
  });
});

describe('asking about the whole list, as the app does on every step', () => {
  const { places } = JSON.parse(readFileSync('public/data/places.json', 'utf8')) as PlacesFile;
  const pass = (when: Date) => {
    for (const place of places) openNow(place, when);
  };

  it('asks the slow part, the time zone, once a minute and not once a place', () => {
    pass(at('2026-12-26T13:00:00-05:00'));
    const slow = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    pass(at('2026-12-26T13:00:30-05:00'));
    expect(slow).toHaveBeenCalledTimes(0);
    pass(at('2026-12-26T13:01:00-05:00'));
    expect(slow).toHaveBeenCalledTimes(1);
    slow.mockRestore();
  });

  it('takes less than 5 ms', () => {
    // The best of twenty, so that a busy machine does not fail the test. About 1 ms on a 2024 laptop.
    const times = Array.from({ length: 20 }, (_, i) => {
      const start = performance.now();
      pass(new Date(time('2026-12-26T18:00:00-05:00') + i * 60_000));
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(5);
  });
});
