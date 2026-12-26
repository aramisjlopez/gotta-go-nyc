import { locale, t } from '../i18n/index.ts';
import { type HoursRow, newYork } from '../lib/hours.ts';
import type { OpenNow, Place, Walk } from '../lib/types.ts';
import type { IconName } from '../ui/icons.tsx';
import { TOO_FAR } from './answer.ts';

/** Making an `Intl` formatter is slow and using one is fast, so each is made once per language. */
const made = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  const full = `${locale()} ${key}`;
  let value = made.get(full) as T | undefined;
  if (value === undefined) {
    value = make();
    made.set(full, value);
  }
  return value;
}

const NEW_YORK = 'America/New_York';

function writeTime(at: Date, timeZone: string): string {
  const hourOnly = once(`h ${timeZone}`, () => new Intl.DateTimeFormat(locale(), { hour: 'numeric', timeZone }));
  const full = once(
    `hm ${timeZone}`,
    () => new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit', timeZone }),
  );
  // "10 PM" reads faster than "10:00 PM", but 24-hour clocks need the minutes to look like a time at all.
  const bare = at.getUTCMinutes() === 0 && hourOnly.resolvedOptions().hour12;
  return (bare ? hourOnly : full).format(at);
}

/** A moment, on New York's clock: "10 PM", "10:30 PM", "22:00". */
export function time(ms: number): string {
  return writeTime(new Date(ms), NEW_YORK);
}

/** Minutes after midnight, for a timetable. 1500 is 1 AM the next day. */
export function timeOfDay(minutes: number): string {
  return writeTime(new Date(Date.UTC(2001, 0, 1, 0, minutes)), 'UTC');
}

const noon = (ymd: string) => new Date(`${ymd}T12:00:00Z`);

/** `2026-11-04` as "November 4", with the year when it isn't this one. */
export function date(ymd: string, now = new Date()): string {
  const day = noon(ymd.slice(0, 10));
  if (Number.isNaN(day.getTime())) return ymd;
  const sameYear = ymd.slice(0, 4) === newYork(now).ymd.slice(0, 4);
  return once(
    sameYear ? 'md' : 'mdy',
    () =>
      new Intl.DateTimeFormat(locale(), {
        month: 'long',
        day: 'numeric',
        ...(!sameYear && { year: 'numeric' }),
        timeZone: 'UTC',
      }),
  ).format(day);
}

export function weekday(ymd: string): string {
  return once('wd', () => new Intl.DateTimeFormat(locale(), { weekday: 'long', timeZone: 'UTC' })).format(noon(ymd));
}

export function number(value: number): string {
  return once('n', () => new Intl.NumberFormat(locale())).format(value);
}

/** "8 AM to 4 PM or later", "7 AM to sunset (4:33 PM)". One line for each time it opens that day. */
export function daySpans(row: HoursRow): string[] {
  const m = t().place;
  if (row.spans === null) return [m.dayUnknown];
  if (row.spans.length === 0) return [m.closedDay];
  if (row.allDay) return [m.allDay];
  return row.spans.map(({ open, close, fromDawn, untilDusk }, index) => {
    const from = fromDawn ? m.dawn(timeOfDay(open)) : timeOfDay(open);
    const to = untilDusk ? m.dusk(timeOfDay(close)) : timeOfDay(close);
    const span = m.span(from, to);
    const line = row.orLater && index === (row.spans?.length ?? 0) - 1 ? m.orLater(span) : span;
    return line.charAt(0).toUpperCase() + line.slice(1);
  });
}

/** True when all seven days say the same thing, so one line can say it for all of them. */
export function sameEveryDay(rows: readonly HoursRow[]): boolean {
  // The sun sets a minute later every day. That is still the same rule.
  const rule = (row: HoursRow) =>
    JSON.stringify(row.spans?.map((span) => [span.fromDawn || span.open, span.untilDusk || span.close]) ?? null);
  return rows.every((row) => !row.special && row.spans !== null && rule(row) === rule(rows[0] as HoursRow));
}

/** "3 hours ago". */
export function ago(iso: string, now = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  const relative = once('ago', () => new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }));
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 36 * 60) return relative.format(-Math.round(minutes / 60), 'hour');
  return relative.format(-Math.round(minutes / 1440), 'day');
}

function measure(unit: 'foot' | 'mile', digits: number): Intl.NumberFormat {
  return once(
    `${unit} ${digits}`,
    () =>
      new Intl.NumberFormat(locale(), {
        style: 'unit',
        unit,
        unitDisplay: 'short',
        minimumFractionDigits: 0,
        maximumFractionDigits: digits,
      }),
  );
}

const FEET = 3.28084;

/** Feet up close, miles after that. `fine` is for counting down while someone walks. */
export function distance(meters: number, { fine = false } = {}): string {
  const feet = meters * FEET;
  if (feet < 1000) {
    const step = fine ? (feet < 100 ? 10 : 20) : 50;
    return measure('foot', 0).format(Math.max(step, Math.round(feet / step) * step));
  }
  const miles = feet / 5280;
  return measure('mile', miles < 10 ? 1 : 0).format(miles);
}

/** A number and its unit, apart, so the sign can set them in different sizes. The order follows the language. */
export function parts(text: Intl.NumberFormatPart[]): { value: string; unit: string } {
  const isUnit = (part: Intl.NumberFormatPart) => part.type === 'unit';
  return {
    value: text
      .filter((part) => !isUnit(part) && part.type !== 'literal')
      .map((part) => part.value)
      .join(''),
    unit: text.find(isUnit)?.value.trim() ?? '',
  };
}

/** How long, or how far when it is too far to walk. */
export function walkParts(walk: Walk): { value: string; unit: string } {
  if (walk.minutes >= TOO_FAR) {
    const miles = (walk.meters * FEET) / 5280;
    return parts(measure('mile', miles < 10 ? 1 : 0).formatToParts(miles));
  }
  return parts(
    once(
      'min',
      () => new Intl.NumberFormat(locale(), { style: 'unit', unit: 'minute', unitDisplay: 'short' }),
    ).formatToParts(walk.minutes),
  );
}

export function walkText(walk: Walk): string {
  if (walk.minutes >= TOO_FAR) return distance(walk.meters);
  return once(
    'min',
    () => new Intl.NumberFormat(locale(), { style: 'unit', unit: 'minute', unitDisplay: 'short' }),
  ).format(walk.minutes);
}

/** Which way, in the words people here use. Manhattan's streets lean 29 degrees, and so does "uptown". */
export function way(bearing: number, borough: Place['borough']): string {
  const words = t().ways;
  if (borough === 'Manhattan') {
    const quarter = Math.round((((bearing - 29) % 360) + 360) / 90) % 4;
    return [words.uptown, words.eastSide, words.downtown, words.westSide][quarter] ?? words.uptown;
  }
  const eighth = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
  return (
    [
      words.north,
      words.northeast,
      words.east,
      words.southeast,
      words.south,
      words.southwest,
      words.west,
      words.northwest,
    ][eighth] ?? words.north
  );
}

export function away(walk: Walk, borough: Place['borough']): string {
  return t().answer.away(distance(walk.meters), way(walk.bearing, borough));
}

export type Tone = 'open' | 'soon' | 'shut' | 'unsure';

export interface Said {
  tone: Tone;
  icon: IconName;
  text: string;
}

/** Whole days from now to then, counted on New York's calendar. */
function daysUntil(then: number, now: Date): number {
  const day = (at: Date) => noon(newYork(at).ymd).getTime() / 86_400_000;
  return Math.round(day(new Date(then)) - day(now));
}

/** Can they use it? Always an icon and words, never color alone. `walk` adds "not by the time you get there". */
export function status(open: OpenNow, now: Date, walk?: Walk): Said {
  const m = t().status;
  switch (open.state) {
    case 'open':
    case 'closing': {
      if (open.allDay) return { tone: 'open', icon: 'check-circle', text: m.openAllDay };
      if (open.closesAt === undefined) return { tone: 'open', icon: 'check-circle', text: m.open };
      const left = (open.closesAt - now.getTime()) / 60_000;
      if (walk && left <= walk.minutes) return { tone: 'shut', icon: 'x-circle', text: m.closesBefore };
      if (open.state === 'closing') {
        return { tone: 'soon', icon: 'clock-countdown', text: m.closesIn(Math.max(1, Math.floor(left))) };
      }
      return { tone: 'open', icon: 'check-circle', text: m.openUntil(time(open.closesAt)) };
    }
    case 'maybe':
      return { tone: 'soon', icon: 'clock', text: m.maybe };
    case 'closed': {
      if (open.why === 'repairs') return { tone: 'shut', icon: 'x-circle', text: m.repairs };
      if (open.why === 'winter') return { tone: 'shut', icon: 'snowflake', text: m.winter };
      if (open.why === 'gone') return { tone: 'shut', icon: 'x-circle', text: m.gone };
      const text = open.opensAt ? opens(open.opensAt, now, 'full') : open.why === 'holiday' ? m.holiday : m.closed;
      return { tone: 'shut', icon: 'x-circle', text };
    }
    case 'unknown':
      return { tone: 'unsure', icon: 'question', text: m.unknown };
  }
}

/** "Closed, opens tomorrow at 8 AM", or just the "tomorrow at 8 AM" part for use inside a sentence. */
export function opens(at: number, now: Date, form: 'full' | 'short'): string {
  const m = t().status;
  const days = daysUntil(at, now);
  const clock = time(at);
  const day = weekday(newYork(new Date(at)).ymd);
  if (form === 'short') return days <= 0 ? m.at(clock) : days === 1 ? m.tomorrowAt(clock) : m.dayAt(day, clock);
  return days <= 0 ? m.opensAt(clock) : days === 1 ? m.opensTomorrow(clock) : m.opensOn(day, clock);
}

/** The one thing to know at the door. */
export function access(place: Pick<Place, 'access' | 'accessNote'>): { icon: IconName; text: string } {
  const words = t().access;
  switch (place.access) {
    case 'ask': {
      const needsKey = /\bkey\b/i.test(place.accessNote ?? '');
      return { icon: 'key', text: needsKey ? words.key : words.ask };
    }
    case 'phone':
      return { icon: 'device-mobile', text: words.phone };
    case 'bag-check':
      return { icon: 'handbag-simple', text: words['bag-check'] };
    case 'fare':
      return { icon: 'train-simple', text: words.fare };
    default:
      return { icon: 'door-open', text: words['walk-in'] };
  }
}

/** One line of a list on a small phone. */
const ONE_LINE = 40;

/** The two or three things that decide it for someone. Only what is there, never what is missing. */
export function facts(place: Place): string[] {
  const words = t().facts;
  const all = [
    place.access !== 'walk-in' && access(place).text,
    place.stepFree === 'yes' ? words.stepFree : place.stepFree === 'partly' && words.partly,
    place.changing !== null && place.changing !== 'no' && words.changing,
    (place.gender === 'all-gender' || place.gender === 'both') && words.allGender,
    place.period === true && words.period,
  ].filter((fact) => typeof fact === 'string');
  let length = 0;
  return all.slice(0, 3).filter((fact, index) => {
    length += fact.length + 2;
    return index === 0 || length <= ONE_LINE;
  });
}

/** The same as one quiet line: "Step-free, changing table". */
export function factLine(place: Place): string {
  return t().facts.line(facts(place));
}

export function area(place: Pick<Place, 'hood' | 'borough'>): string {
  const m = t();
  const borough = m.boroughs[place.borough];
  return m.area(place.hood === place.borough ? borough : place.hood, borough);
}
