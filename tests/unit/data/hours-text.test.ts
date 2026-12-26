import { describe, expect, it } from 'vitest';
import { parseHours } from '../../../scripts/data/lib/hours-text.ts';
import { hoursText } from '../../../scripts/data/lib/output.ts';
import expected from './city-hours.json';

const read = (text: string) => {
  const parsed = parseHours(text);
  return parsed.ok ? hoursText(parsed.hours) : `not hours: ${parsed.reason}`;
};

describe('the hours in the city list', () => {
  // All the different ways the city list wrote its hours in November 2026, each one read by a person as well.
  it.each(Object.entries(expected))('%j', (text, meaning) => {
    expect(read(text)).toBe(meaning);
  });

  it('corrects "10:00 pm - 6:00 pm", and says that it did', () => {
    const parsed = parseHours('Monday: 10:00 am - 6:00 pm \nTuesday: 10:00 pm - 6:00 pm');
    expect(parsed).toMatchObject({ ok: true, fixed: 'PM written for AM' });
    expect(parsed.ok && parsed.hours.week[2]).toEqual([[600, 1080]]);
  });
});

describe('the hours people type into the form', () => {
  it.each([
    ['24/7', '24 hours'],
    ['Daily 7 AM-dusk', '7 AM-dusk'],
    ['Mon-Fri 8 AM-10 PM; Sat-Sun 9 AM-10 PM', 'Mon-Fri 8 AM-10 PM; Sat-Sun 9 AM-10 PM'],
    ['Mon-Sat 10am-9pm, Sun 11am-7pm', 'Mon-Sat 10 AM-9 PM; Sun 11 AM-7 PM'],
    ['Closed Mondays; 10 AM-5 PM', 'Mon closed; Tue-Sun 10 AM-5 PM'],
    ['10 AM-5 PM on weekdays', 'Mon-Fri 10 AM-5 PM; Sat-Sun closed'],
    ['Mo-Fr 08:00-20:00; Sa,Su 10:00-18:00', 'Mon-Fri 8 AM-8 PM; Sat-Sun 10 AM-6 PM'],
    ['Thu-Sat 5 PM-2 AM', 'Mon-Wed closed; Thu-Sat 5 PM-2 AM; Sun closed'],
    ['Apr-Oct: 8 AM-9 PM; Nov-Mar: 8 AM-5 PM', '8 AM-5 PM. April 1 to October 31: 8 AM-9 PM'],
  ])('%s', (text, meaning) => {
    expect(read(text)).toBe(meaning);
  });

  it.each(['9-5', 'whenever the guard is there', 'Mon-Fri', '25:00-26:00', ''])(
    'does not guess what "%s" means',
    (text) => {
      expect(read(text)).toMatch(/^not hours: |not published/);
    },
  );
});
