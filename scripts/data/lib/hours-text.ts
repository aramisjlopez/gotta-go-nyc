/**
 * Reads opening hours the way people write them: "Mon-Fri 8 AM-10 PM; Sat-Sun 9 AM-10 PM", "7am - dusk", "24/7",
 * "May - September: 7am-11pm".
 *
 * It never guesses. A word it does not know makes the whole text fail, with a reason, so a misreading cannot slip
 * into the app unnoticed. Texts that need a human to interpret them are listed in `BY_HAND`.
 */
import type { Day, Hours, Season, Span, Week } from '../../../src/lib/types.ts';
import { DAWN, DUSK } from '../../../src/lib/types.ts';

export type Parsed =
  | { ok: true; hours: Hours /** What had to be corrected to read it. */; fixed?: string }
  | { ok: false; reason: string };

const DAY = 1440;
const everyDay = (...spans: Span[]): Week => [spans, spans, spans, spans, spans, spans, spans];

/** Texts in the city's list that say something a parser cannot know. Each one was read and settled by a person. */
export const BY_HAND: Record<string, { hours: Hours | null; reason: string }> = {
  '8am-4pm, Open later seasonally': {
    hours: { week: everyDay([480, 960]), atLeast: true },
    reason: 'The Parks Department does not publish the later closing time or the months.',
  },
  'Bathrooms are open from 7 a.m.-7 p.m., with a one-hour closure for cleaning from 12 noon-1 p.m.': {
    hours: { week: everyDay([420, 720], [780, 1140]) },
    reason: 'Two stretches a day, with an hour for cleaning.',
  },
  '7:30am - 8:30pm/dusk': {
    hours: {
      week: everyDay([450, DUSK]),
      seasons: [{ from: '05-15', to: '08-08', week: everyDay([450, 1230]) }],
    },
    reason: 'Whichever comes first. Dusk is later than 8:30 PM only from mid-May to early August.',
  },
  'Fall, spring summer: 7am - 9pm. Winter: 7am - 5:30pm': {
    hours: {
      week: everyDay([420, 1260]),
      seasons: [{ from: '12-01', to: '03-20', week: everyDay([420, 1050]) }],
    },
    reason: 'No dates given. Winter is taken as December 1 to March 20, so the shorter hours win.',
  },
  '7:00am-11:00pm (indoor season) 8:00am-7:30pm (outdoor season)': {
    hours: { week: everyDay([480, 1170]) },
    reason: 'No dates given for the seasons. These are the hours it is open in both.',
  },
  '6am - 12am, 8am - 10pm': {
    hours: { week: everyDay([360, 1440]) },
    reason: 'Two restrooms: the first hours are for the ground floor, the second for upstairs.',
  },
  '6am - 1am, 7am - 10pm': {
    hours: { week: everyDay([360, 1500]) },
    reason: 'Two restrooms: the first hours are for the ground floor, the second for the roof.',
  },
  '11:00am - 10:00pm midnight on weekends': {
    hours: { week: everyDay([660, 1320]) },
    reason: 'It does not say which nights count as the weekend, so the earlier closing is used every day.',
  },
  '7am-8pm, open later during Shakespeare in the Park': {
    hours: { week: everyDay([420, 1200]) },
    reason: 'The later summer hours have no dates.',
  },
  "Everyday 11:30 am-7:30 pm, except Mondays, Thanksgiving, Christmas, and New Year's; closed four times a year, each time for four consecutive days, for installation of new exhibits":
    {
      hours: { week: [[[690, 1170]], [], [[690, 1170]], [[690, 1170]], [[690, 1170]], [[690, 1170]], [[690, 1170]]] },
      reason: 'The holidays are added as dates. The four closures a year for new exhibits have no dates.',
    },
  'Tuesday-Saturday': {
    hours: { week: [[], [], null, null, null, null, null] },
    reason: 'Days without times.',
  },
  'Monday to Saturday: 7:00 am-11:00 pm; Sunday & holidays: 11:00 am-7:00 pm': {
    hours: {
      week: [[[660, 1140]], [[420, 1380]], [[420, 1380]], [[420, 1380]], [[420, 1380]], [[420, 1380]], [[420, 1380]]],
    },
    reason: 'The holidays are added as dates.',
  },
  'Open by permit': { hours: null, reason: 'Only opens for groups with a permit.' },
  'Open during Urban Park Ranger programming': { hours: null, reason: 'Only opens during Urban Park Ranger events.' },
  'Open during games and weekends in ball season': {
    hours: null,
    reason: 'Only opens during games and on weekends in ball season.',
  },
  'Temp Closed': { hours: null, reason: 'Temporarily closed.' },
  '0': { hours: null, reason: 'The list has the number 0 where the hours should be.' },
  'https://sifunpark.com/2023-hours/': { hours: null, reason: 'The list points to a page of 2023 hours.' },
};

const DAY_NAMES: Record<string, number> = { su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6 };
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

type Token =
  | { type: 'day'; days: number[] }
  | { type: 'letters'; from: string; to: string }
  | { type: 'time'; minutes: number; half?: 'am' | 'pm'; clock24?: boolean }
  | { type: 'month'; month: number }
  | { type: 'allDay' }
  | { type: 'closed' }
  | { type: 'join' } // "-", "to", "through"
  | { type: 'and' } // ",", "&", "and"
  | { type: 'break' }; // ":", ";", "."

const PATTERNS: [RegExp, (m: RegExpExecArray) => Token | null][] = [
  [/^((open )?24\s*\/\s*7|(open )?24 ?(hours|hrs)( a day)?|all day)\b/, () => ({ type: 'allDay' })],
  [/^(closed|shut)\b/, () => ({ type: 'closed' })],
  [
    /^(daily|every ?day|all days|7 days( a week)?|seven days a week)\b/,
    () => ({ type: 'day', days: [0, 1, 2, 3, 4, 5, 6] }),
  ],
  [/^(weekdays|weedays)\b/, () => ({ type: 'day', days: [1, 2, 3, 4, 5] })],
  [/^weekends?\b/, () => ({ type: 'day', days: [0, 6] })],
  [
    /^(sun(day)?|mon(day)?|tue(s(day)?)?|wed(s|nesday)?|thu(r(s(day)?)?)?|fri(day)?|sat(urday)?)s?\b/,
    (m) => ({ type: 'day', days: [DAY_NAMES[m[0].slice(0, 2)] ?? 0] }),
  ],
  [
    /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/,
    (m) => ({ type: 'month', month: MONTH_NAMES.indexOf(m[0].slice(0, 3)) + 1 }),
  ],
  [/^(su|mo|tu|we|th|fr|sa)\b/, (m) => ({ type: 'day', days: [DAY_NAMES[m[0]] ?? 0] })],
  [/^([mtwfs])\s*-\s*([mtwfs])\b/, (m) => ({ type: 'letters', from: m[1] ?? '', to: m[2] ?? '' })],
  [/^(noon|12 ?noon)\b/, () => ({ type: 'time', minutes: 720, half: 'pm' })],
  [/^(midnight|12 ?midnight)\b/, () => ({ type: 'time', minutes: 0, half: 'am' })],
  [/^(dusk|sunset)\b/, () => ({ type: 'time', minutes: DUSK })],
  [/^(dawn|sunrise)\b/, () => ({ type: 'time', minutes: DAWN })],
  [
    /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/,
    (m) => ({
      type: 'time',
      minutes: (Number(m[1]) % 12) * 60 + Number(m[2] ?? 0) + (m[3] === 'p' ? 720 : 0),
      half: m[3] === 'p' ? 'pm' : 'am',
    }),
  ],
  [
    /^(\d{1,2})(?::(\d{2}))?(?![\d/])/,
    (m) => ({ type: 'time', minutes: Number(m[1]) * 60 + Number(m[2] ?? 0), clock24: m[0].length === 5 }),
  ],
  [/^(-|to\b|through\b|thru\b|until\b|till\b)/, () => ({ type: 'join' })],
  [/^(,|&|and\b|\+)/, () => ({ type: 'and' })],
  [/^[:;.|]/, () => ({ type: 'break' })],
  // Words that carry no meaning of their own here.
  [/^(open|hours|from|on|et|est|the)\b/, () => null],
];

function tokenize(text: string): Token[] | string {
  let rest = text
    .toLowerCase()
    .replace(/[‐-―]/g, '-')
    .replace(/[ \u202f]/g, ' ')
    .replace(/\s*[\r\n\t]+\s*/g, ' ; ');
  const tokens: Token[] = [];
  while (rest.trim()) {
    rest = rest.trimStart();
    let read = 0;
    for (const [pattern, make] of PATTERNS) {
      const match = pattern.exec(rest);
      if (!match) continue;
      const token = make(match);
      if (token) tokens.push(token);
      read = match[0].length;
      break;
    }
    if (!read) return rest.split(/\s/)[0] ?? rest;
    rest = rest.slice(read);
  }
  return tokens;
}

const span = (from: number, to: number) => {
  const days: number[] = [];
  for (let d = from; ; d = (d + 1) % 7) {
    days.push(d);
    if (d === to || days.length > 7) return days;
  }
};

/** "M-F", and pairs such as "M-T ... W-S", where the second starts the day after the first ends. */
function letterDays(from: string, to: string, previous: number[]): number[] | null {
  const pairs: Record<string, number[]> = { 'm-f': span(1, 5), 's-s': [0, 6], 'm-s': span(1, 6), 'm-w': span(1, 3) };
  const known = pairs[`${from}-${to}`];
  if (known) return known;
  if (from === 'm' && to === 't') return span(1, 2);
  if (from === 'w' && to === 's' && previous.includes(2)) return span(3, 0);
  return null;
}

type Time = Token & { type: 'time' };

/** Fills in a missing AM or PM from the other end: "4:00-10:00pm", "9am-5". */
function readRange(open: Time, close: Time): { span: Span; fixed?: string } | string {
  let from = open.minutes;
  let to = close.minutes;
  if (from >= 0 && to >= 0 && !open.half && !close.half && !(open.clock24 && close.clock24)) {
    return 'Say AM or PM: "8 AM-4 PM".';
  }
  if (from >= 0 && !open.half && from <= 720 && close.half) {
    const sameHalf = (from % 720) + (close.half === 'pm' ? 720 : 0);
    from = to > sameHalf || to === 0 ? sameHalf : from % 720;
  }
  if (to >= 0 && !close.half && to <= 720 && open.half) {
    to = to % 720;
    while (from >= 0 && to <= from) to += 720;
  }
  if (from < 0 || to < 0) return { span: [from, to] };
  if (from >= DAY) return 'It opens after midnight? Use the time on the clock.';
  // "10:00 pm - 6:00 pm" would be twenty hours. It is always a slip for "10:00 am".
  if (open.half === 'pm' && close.half === 'pm' && from > to && from - 720 < to) {
    return { span: [from - 720, to], fixed: 'PM written for AM' };
  }
  if (to <= from) to += DAY;
  return to - from > DAY ? 'That is more than 24 hours.' : { span: [from, to] };
}

/** The days named at a position: "Mon", "Mon-Fri", "M-F". */
function daysAt(tokens: Token[], at: number, previous: number[]): { days: number[]; end: number } | null {
  const token = tokens[at];
  if (token?.type === 'letters') {
    const days = letterDays(token.from, token.to, previous);
    return days && { days, end: at };
  }
  if (token?.type !== 'day') return null;
  const next = tokens[at + 1];
  const last = tokens[at + 2];
  if (next?.type === 'join' && last?.type === 'day') {
    return { days: span(token.days[0] ?? 0, last.days[0] ?? 0), end: at + 2 };
  }
  return { days: token.days, end: at };
}

interface Stretch {
  months: [number, number] | null;
  week: (Day | undefined)[];
}

export function parseHours(raw: string): Parsed {
  const text = raw.trim();
  const known = BY_HAND[text];
  if (known) return known.hours ? { ok: true, hours: known.hours } : { ok: false, reason: known.reason };

  const tokens = tokenize(text);
  if (typeof tokens === 'string') return { ok: false, reason: `"${tokens}" is not a word this can read.` };

  const stretches: Stretch[] = [];
  let current: Stretch = { months: null, week: [] };
  let days = [0, 1, 2, 3, 4, 5, 6];
  let lastDays: number[] = [];
  let named = false; // any day has been named
  let waiting = false; // days have been named, and their hours have not come yet
  let fresh = true; // the next hours replace what those days had, instead of adding a second stretch
  const fixes = new Set<string>();

  const assign = (value: Span[]) => {
    for (const d of days) {
      const before = current.week[d];
      current.week[d] = !fresh && before?.length ? [...before, ...value] : value;
    }
    lastDays = days;
    waiting = false;
    fresh = false;
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];
    const after = tokens[i + 2];
    if (!token) break;
    switch (token.type) {
      case 'month': {
        const range = next?.type === 'join' && after?.type === 'month';
        if (current.week.length) stretches.push(current);
        current = { months: [token.month, range ? after.month : token.month], week: [] };
        days = [0, 1, 2, 3, 4, 5, 6];
        named = false;
        waiting = false;
        fresh = true;
        if (range) i += 2;
        break;
      }
      case 'day':
      case 'letters': {
        const list = daysAt(tokens, i, lastDays);
        if (!list) return { ok: false, reason: 'Those letters could mean more than one set of days. Write "Mon-Tue".' };
        days = waiting ? [...days, ...list.days] : list.days;
        named = true;
        waiting = true;
        fresh = true;
        i = list.end;
        break;
      }
      case 'time': {
        if (next?.type !== 'join' || after?.type !== 'time') {
          return { ok: false, reason: 'A time stands alone. Write a range, such as "8 AM-4 PM".' };
        }
        const range = readRange(token, after);
        if (typeof range === 'string') return { ok: false, reason: range };
        if (range.fixed) fixes.add(range.fixed);
        i += 2;
        // "6 AM-8 PM daily", "10 AM-5 PM on weekdays": the days come after the hours.
        const trailing = named ? null : daysAt(tokens, i + 1, lastDays);
        if (trailing && tokens[trailing.end + 1]?.type !== 'time') {
          days = trailing.days;
          i = trailing.end;
          fresh = true;
        }
        assign([range.span]);
        break;
      }
      case 'allDay':
        assign([[0, DAY]]);
        break;
      case 'closed': {
        // "Closed Mondays" names the day after the word; "Monday: closed" before it.
        const list = waiting ? null : daysAt(tokens, i + 1, lastDays);
        if (list) {
          days = list.days;
          i = list.end;
        }
        fresh = true;
        assign([]);
        // "Closed Mondays; 10 AM-5 PM": what follows is for the other days.
        if (list && !named) days = [0, 1, 2, 3, 4, 5, 6].filter((d) => !list.days.includes(d));
        fresh = true;
        break;
      }
      default:
        // Punctuation and dashes between a day and its time.
        break;
    }
  }
  stretches.push(current);

  if (!stretches.some((s) => s.week.some((d) => d?.length))) {
    return { ok: false, reason: 'No opening time in it. Write something like "Mon-Fri 8 AM-4 PM".' };
  }
  return { ok: true, hours: build(stretches), ...(fixes.size && { fixed: [...fixes].join(', ') }) };
}

/** Days nobody mentioned are closed: "Monday to Friday: 8 AM-7 PM" means shut on the weekend. */
const finish = (week: Stretch['week']): Week => [0, 1, 2, 3, 4, 5, 6].map((d) => week[d] ?? []) as Week;

function build(stretches: Stretch[]): Hours {
  const [first] = stretches;
  if (stretches.length === 1 && first && !first.months) return { week: finish(first.week) };

  // Which stretch each month belongs to. "March-October" and "November-March" both claim March: the shorter hours
  // win, so nobody is sent to a locked door.
  const owner: (Stretch | undefined)[] = [];
  for (let month = 1; month <= 12; month++) {
    owner[month] = stretches
      .filter((s) => {
        if (!s.months) return true;
        const [from, to] = s.months;
        return from <= to ? month >= from && month <= to : month >= from || month <= to;
      })
      .sort((a, b) => openMinutes(a) - openMinutes(b))[0];
  }
  const seasons: Season[] = [];
  const days = ['', '31', '29', '31', '30', '31', '30', '31', '31', '30', '31', '30', '31'];
  const pad = (n: number) => String(n).padStart(2, '0');
  // Start where a season starts, so one that runs over New Year stays in one piece.
  let start = 1;
  while (start <= 12 && owner[start] === owner[start === 1 ? 12 : start - 1]) start++;
  if (start > 12) return { week: finish(first?.week ?? []) };
  for (let n = 0; n < 12; ) {
    const month = ((start - 1 + n) % 12) + 1;
    let length = 1;
    while (n + length < 12 && owner[((start - 1 + n + length) % 12) + 1] === owner[month]) length++;
    const last = ((start - 1 + n + length - 1) % 12) + 1;
    const stretch = owner[month];
    if (stretch) {
      seasons.push({ from: `${pad(month)}-01`, to: `${pad(last)}-${days[last]}`, week: finish(stretch.week) });
    }
    n += length;
  }
  const [base, ...others] = seasons.sort((a, b) => minutesIn(a.week) - minutesIn(b.week));
  return { week: base?.week ?? finish([]), seasons: others.sort((a, b) => (a.from < b.from ? -1 : 1)) };
}

const spanMinutes = ([open, close]: Span) =>
  (close === DUSK ? 1080 : close) - (open === DAWN ? 400 : open === DUSK ? 1080 : open);
const minutesIn = (week: Week) => week.flatMap((d) => d ?? []).reduce((sum, s) => sum + spanMinutes(s), 0);
const openMinutes = (s: Stretch) => minutesIn(finish(s.week));

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function clockText(minutes: number): string {
  if (minutes === DUSK) return 'dusk';
  if (minutes === DAWN) return 'dawn';
  const inDay = minutes % DAY;
  if (inDay === 0) return 'midnight';
  if (inDay === 720) return 'noon';
  const h = Math.floor(inDay / 60);
  const m = inDay % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

const dayText = (day: Day): string => {
  if (day === null) return 'not published';
  if (!day.length) return 'closed';
  return day
    .map(([open, close]) => (open === 0 && close === DAY ? '24 hours' : `${clockText(open)}-${clockText(close)}`))
    .join(', ');
};

/** The same hours as one readable line, Monday first. What it writes, `parseHours` can read back. */
export function weekText(week: Week): string {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const parts: string[] = [];
  for (let i = 0; i < 7; ) {
    const value = dayText(week[order[i] ?? 0] ?? null);
    let j = i;
    while (j < 6 && dayText(week[order[j + 1] ?? 0] ?? null) === value) j++;
    const label = i === 0 && j === 6 ? '' : `${SHORT[order[i] ?? 0]}${j > i ? `-${SHORT[order[j] ?? 0]}` : ''} `;
    parts.push(label + value);
    i = j + 1;
  }
  return parts.join('; ');
}
