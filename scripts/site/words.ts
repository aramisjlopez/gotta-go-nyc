/** Plain words for the pages that are written at build time. Nothing here depends on what time it is now. */
import {
  DAWN,
  type Day,
  DUSK,
  type Hours,
  type Place,
  type SourceId,
  type Span,
  type Week,
} from '../../src/lib/types.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Goes after "bathroom": `Free public bathroom in a park`. */
export const WHERE: Record<Place['kind'], string> = {
  park: 'in a park',
  library: 'in a library',
  plaza: 'in a public plaza',
  transit: 'in a station',
  civic: 'in a public building',
  store: 'in a store or market',
  kiosk: 'on the street',
};

export const ACCESS: Record<Place['access'], string> = {
  'walk-in': 'Walk in. Nothing to buy.',
  ask: 'Ask staff. Nothing to buy.',
  phone: 'The door unlocks with your phone. Nothing to pay.',
  'bag-check': 'There is a security check at the entrance. Nothing to buy.',
  fare: 'Inside the turnstiles. Only for people who are already in the subway.',
};

/** A note is a sentence, and some come without the period. */
export const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * How to get in, in one or two sentences. The note about a place often says the same as the standard words and then
 * more, so it takes their place there. `note` is what is left to say after `first`.
 */
export function wayIn({ access, accessNote }: Pick<Place, 'access' | 'accessNote'>): { first: string; note?: string } {
  if (!accessNote) return { first: ACCESS[access] };
  const said = sentence(accessNote);
  if (access === 'fare' || access === 'phone') return { first: said };
  if (access === 'ask' && /^ask /i.test(accessNote)) return { first: `${said} Nothing to buy.` };
  return { first: ACCESS[access], note: said };
}

export const SOURCE: Record<SourceId, string> = {
  'nyc-restrooms': 'NYC Open Data, Public Restrooms',
  'nyc-parks': 'NYC Open Data, Parks',
  nypl: 'New York Public Library',
  bpl: 'Brooklyn Public Library',
  qpl: 'Queens Public Library',
  mta: 'MTA',
  osm: 'OpenStreetMap contributors',
  venue: "The place's own website",
  community: 'People who use this list',
};

/** `2026-11-04` to `November 4, 2026`. Anything else comes back as it is. */
export function date(ymd: string, withYear = true): string {
  const [, y, m, d] = ymd.match(/^(\d{4})-(\d\d)-(\d\d)/) ?? [];
  if (!y || !m || !d) return ymd;
  return `${MONTHS[Number(m) - 1]} ${Number(d)}${withYear ? `, ${y}` : ''}`;
}

/** `11-01` to `November 1`. */
const monthDay = (md: string) => date(`2000-${md}`, false);

export function clock(minutes: number): string {
  if (minutes === DAWN) return 'dawn';
  if (minutes === DUSK) return 'dusk';
  const m = ((minutes % 1440) + 1440) % 1440;
  if (m === 0) return 'midnight';
  if (m === 720) return 'noon';
  const hour = Math.floor(m / 60);
  const rest = m % 60;
  return `${hour % 12 || 12}${rest ? `:${String(rest).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
}

const isAllDay = ([open, close]: Span) => open === 0 && close >= 1439;

export function day(value: Day): string {
  if (value === null) return 'Not published';
  if (!value.length) return 'Closed';
  if (value.some(isAllDay)) return 'Open 24 hours';
  return value.map(([open, close]) => `${clock(open)} to ${clock(close)}`).join(', ');
}

export interface Row {
  days: string;
  text: string;
}

/** Monday first, days with the same hours together: `Monday to Friday`, `8 AM to 6 PM`. */
export function week(value: Week): Row[] {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const rows: { from: number; to: number; text: string }[] = [];
  for (const index of order) {
    const text = day(value[index] ?? null);
    const last = rows.at(-1);
    if (last && last.text === text) last.to = index;
    else rows.push({ from: index, to: index, text });
  }
  return rows.map(({ from, to, text }) => {
    if (from === 1 && to === 0) return { days: 'Every day', text };
    if (from === to) return { days: DAYS[from] as string, text };
    const near = order.indexOf(to) - order.indexOf(from) === 1;
    return { days: `${DAYS[from]} ${near ? 'and' : 'to'} ${DAYS[to]}`, text };
  });
}

/** One line for a list: `Every day 8 AM to 10 PM`. Long weeks are cut to what most people ask. */
export function hoursLine(place: Pick<Place, 'hours' | 'status' | 'statusNote'>): string {
  if (place.status === 'winter') return place.statusNote ?? 'Closed for the winter';
  if (place.status === 'closed') return place.statusNote ?? 'Closed for now';
  if (!place.hours) return 'Hours not published';
  const rows = week(place.hours.week);
  if (rows.every((row) => row.text === 'Not published')) return 'Hours not published';
  return rows.length <= 3 ? rows.map((row) => `${row.days} ${lower(row.text)}`).join(', ') : 'Different hours each day';
}

const lower = (text: string) => (/^(Closed|Not|Open)/.test(text) ? text[0]?.toLowerCase() + text.slice(1) : text);

export interface HoursBlock {
  /** `From April 1 to October 31`, or nothing for the usual week. */
  title?: string;
  rows: Row[];
}

/** The usual week, then each season, then the dates that are different in the next two months. */
export function hoursBlocks(hours: Hours, today: string): HoursBlock[] {
  const blocks: HoursBlock[] = [{ rows: week(hours.week) }];
  for (const season of hours.seasons ?? []) {
    blocks.push({ title: `From ${monthDay(season.from)} to ${monthDay(season.to)}`, rows: week(season.week) });
  }
  const limit = new Date(Date.parse(`${today}T12:00:00Z`) + 60 * 86_400_000).toISOString().slice(0, 10);
  const dates = Object.entries(hours.dates ?? {})
    .filter(([ymd]) => ymd >= today && ymd <= limit)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, 8);
  if (dates.length) {
    blocks.push({
      title: 'Different on these days',
      rows: dates.map(([ymd, spans]) => ({ days: date(ymd), text: day(spans) })),
    });
  }
  return blocks;
}

export interface Fact {
  name: string;
  value: string;
}

/** What is known, and in the same words what is not. */
export function facts(place: Place): Fact[] {
  const known = (value: string | null | undefined) => value ?? 'Not known';
  const list: Fact[] = [
    {
      name: 'Step-free',
      value: known(place.stepFree && { yes: 'Yes', partly: 'Partly', no: 'No' }[place.stepFree]),
    },
    {
      name: 'Changing table',
      value: known(
        place.changing &&
          {
            yes: 'Yes',
            womens: "In the women's room",
            mens: "In the men's room",
            'all-gender': 'In the all-gender room',
            no: 'No',
          }[place.changing],
      ),
    },
    {
      name: 'Rooms',
      value: known(
        place.gender &&
          { 'all-gender': 'All-gender', 'men-women': "Men's and women's", both: 'All-gender, and men and women' }[
            place.gender
          ],
      ),
    },
  ];
  if (place.period) list.push({ name: 'Pads and tampons', value: 'Free' });
  if (place.inspection) {
    list.push({
      name: 'Last city inspection',
      value: `${place.inspection.pass ? 'Passed' : 'Did not pass'}, ${date(place.inspection.date)}`,
    });
  }
  if (place.operator) list.push({ name: 'Run by', value: place.operator });
  return list;
}

/** `0.3 mi` or `450 ft`, the way New Yorkers read a map. */
export function distance(meters: number): string {
  const feet = meters * 3.28084;
  if (feet < 1000) return `${Math.max(50, Math.round(feet / 50) * 50)} ft`;
  return `${(feet / 5280).toFixed(1)} mi`;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
