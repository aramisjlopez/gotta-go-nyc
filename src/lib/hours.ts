/**
 * "Can I use it right now?" in New York time, whatever time zone the phone is set to.
 *
 * Opening times are written as minutes after midnight (see `Span`), then turned into real moments one day at a time.
 * Working with moments keeps the hard cases out of the way: hours that run past midnight, the two days a year when the
 * clocks change, and closing at dusk.
 */
import { sunTimes } from './sun.ts';
import type { Hours, OpenNow, Place, Span } from './types.ts';
import { DAWN, DUSK } from './types.ts';

const MINUTE = 60_000;
const DAY = 1440;
/** Closing this soon is worth a warning. */
const SOON = 30 * MINUTE;
/** How many days ahead to look for the next opening. */
const AHEAD = 7;

/**
 * Most park restrooms are listed as "8am-4pm, open later seasonally", and the Parks Department publishes neither the
 * months nor the later time. From April through October we say "maybe" between 4 PM and dusk. The rest of the year
 * 4 PM is 4 PM.
 */
const LATER = { from: '04-01', to: '10-31' };

/** A restroom marked as shut for the winter is only shut in the cold half of the year, however old the data is. */
const COLD = { from: '10-15', to: '05-15' };

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

type Clock = { ymd: string; weekday: number; minutes: number };
let lastMinute = Number.NaN;
let lastClock: Clock = { ymd: '', weekday: 0, minutes: 0 };

/** New York's clock, whatever the phone's own time zone is. */
export function newYork(at: Date): Clock {
  // Sorting the list asks this once per place for the same moment, and `Intl` is slow.
  const minute = Math.floor(at.getTime() / MINUTE);
  if (minute === lastMinute) return lastClock;
  const part = Object.fromEntries(clock.formatToParts(at).map((p) => [p.type, p.value]));
  const ymd = `${part.year}-${part.month}-${part.day}`;
  lastMinute = minute;
  lastClock = { ymd, weekday: weekdayOf(ymd), minutes: Number(part.hour) * 60 + Number(part.minute) };
  return lastClock;
}

const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();

function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T12:00:00Z`) + days * DAY * MINUTE).toISOString().slice(0, 10);
}

/** A New York calendar day as real moments. It lasts 23 or 25 hours when the clocks change. */
interface CalendarDay {
  ymd: string;
  /** `MM-DD`, for seasons. */
  md: string;
  weekday: number;
  start: number;
  end: number;
  dawn: number;
  dusk: number;
}

/** `from` and `to` are `MM-DD`, inclusive. A season may run over New Year. */
function inSeason({ md }: CalendarDay, { from, to }: { from: string; to: string }): boolean {
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

const calendar = new Map<string, CalendarDay>();

function calendarDay(ymd: string): CalendarDay {
  let day = calendar.get(ymd);
  if (!day) {
    const start = midnight(ymd);
    const end = midnight(addDays(ymd, 1));
    day = { ymd, md: ymd.slice(5), weekday: weekdayOf(ymd), start, end, ...sunTimes(ymd) };
    calendar.set(ymd, day);
  }
  return day;
}

/** Yesterday, today and the week ahead. Kept, because the whole list is asked about the same day again and again. */
let days: CalendarDay[] = [];

function daysAround(today: string): CalendarDay[] {
  if (days[1]?.ymd !== today) {
    days = Array.from({ length: AHEAD + 2 }, (_, i) => calendarDay(addDays(today, i - 1)));
  }
  return days;
}

function midnight(ymd: string): number {
  // 5 AM in London is midnight in New York in winter and 1 AM in summer.
  const near = Date.parse(`${ymd}T05:00:00Z`);
  return near - newYork(new Date(near)).minutes * MINUTE;
}

function moment(day: CalendarDay, minutes: number): number {
  if (minutes === DAWN) return day.dawn;
  if (minutes === DUSK) return day.dusk;
  if (minutes > DAY) return moment(calendarDay(addDays(day.ymd, 1)), minutes - DAY);
  // The clocks change at 2 AM. Counting back from the next midnight is right for every hour after that, except the
  // one that is skipped in March.
  const skipped = minutes < 180 && day.end - day.start < DAY * MINUTE;
  return minutes < 120 || skipped ? day.start + minutes * MINUTE : day.end - (DAY - minutes) * MINUTE;
}

/** The usual hours for that day of the year, without holidays. */
function usual(hours: Hours, day: CalendarDay): Span[] | null {
  const season = hours.seasons?.find((s) => inSeason(day, s));
  return (season?.week ?? hours.week)[day.weekday] ?? null;
}

const spansOn = (hours: Hours, day: CalendarDay) => hours.dates?.[day.ymd] ?? usual(hours, day);

/**
 * When the stretch we are in ends, or when the next one starts. Walks from yesterday (for hours that run past
 * midnight) and stops at the answer, which is nearly always today or tomorrow. Stretches that touch count as one.
 */
function around(hours: Hours, days: CalendarDay[], now: number): { closes?: number; opens?: number } {
  let closes = 0;
  for (const day of days) {
    for (const span of spansOn(hours, day) ?? []) {
      const open = moment(day, span[0]);
      if (closes ? open > closes : open > now) return closes ? { closes } : { opens: open };
      const close = moment(day, span[1]);
      if (close > now && close > closes) closes = close;
    }
  }
  return closes ? { closes } : {};
}

const laterOn = (hours: Hours, day: CalendarDay) => !!hours.atLeast && !hours.dates?.[day.ymd] && inSeason(day, LATER);

/** Whether today's closing time is only the earliest one, because the place stays open later in the warm months. */
export function staysLater(hours: Hours | null, at: Date = new Date()): boolean {
  return !!hours && laterOn(hours, calendarDay(newYork(at).ymd));
}

/** Asked for every place on every step someone walks, so it has to stay cheap: about a microsecond each. */
export function openNow(place: Pick<Place, 'hours' | 'status'>, at: Date = new Date()): OpenNow {
  const { hours, status } = place;
  if (status === 'gone') return { state: 'closed', why: 'gone' };
  if (status === 'closed') return { state: 'closed', why: 'repairs' };
  const days = daysAround(newYork(at).ymd);
  const today = days[1] as CalendarDay;
  if (status === 'winter' && inSeason(today, COLD)) return { state: 'closed', why: 'winter' };
  if (!hours) return { state: 'unknown' };

  const now = at.getTime();
  const later = laterOn(hours, today);
  const { closes, opens } = around(hours, days, now);
  if (closes) {
    if (closes >= (days[AHEAD + 1] as CalendarDay).end) return { state: 'open', allDay: true };
    return { state: closes - now <= SOON && !later ? 'closing' : 'open', closesAt: closes };
  }

  const spans = spansOn(hours, today);
  if (!spans) return { state: 'unknown' };
  const opensAt = opens ? { opensAt: opens } : {};
  const closedToday = spans.some((span) => moment(today, span[1]) <= now);
  if (later && closedToday && now < today.dusk) return { state: 'maybe', ...opensAt };
  return { state: 'closed', why: isHoliday(hours, today, now) ? 'holiday' : 'hours', ...opensAt };
}

/** Shut because of a dated exception, on a day (or at an hour) when it would normally be open. */
function isHoliday(hours: Hours, today: CalendarDay, now: number): boolean {
  const dated = hours.dates?.[today.ymd];
  if (!dated) return false;
  const normal = usual(hours, today);
  if (dated.length === 0) return normal?.length !== 0;
  return !!normal?.some(([open, close]) => now >= moment(today, open) && now < moment(today, close));
}

/** One line of the hours table in the details. The words are up to the app. */
export interface HoursRow {
  ymd: string;
  /** Sunday is 0. */
  weekday: number;
  today: boolean;
  /**
   * New York clock times, minutes after midnight; a close past 1440 is the next morning. Dawn and dusk are already
   * worked out, and flagged so the table can name them. `[]` is closed all day, `null` is not published.
   */
  spans: { open: number; close: number; fromDawn: boolean; untilDusk: boolean }[] | null;
  /** Open around the clock that day. */
  allDay: boolean;
  /** Different from a usual day like this one: a holiday or an early closing. */
  special: boolean;
  /** The closing time is the earliest one: it stays open later in the warm months. */
  orLater: boolean;
}

/** Seven days of hours, today first, with holidays and seasons already applied. */
export function hoursTable(hours: Hours | null, at: Date = new Date()): HoursRow[] {
  if (!hours) return [];
  const today = newYork(at).ymd;
  return Array.from({ length: 7 }, (_, i) => {
    const day = calendarDay(addDays(today, i));
    const spans = spansOn(hours, day);
    const minutes = (value: number) => (value < 0 ? newYork(new Date(moment(day, value))).minutes : value);
    return {
      ymd: day.ymd,
      weekday: day.weekday,
      today: i === 0,
      spans:
        spans?.map(([open, close]) => ({
          open: minutes(open),
          close: minutes(close),
          fromDawn: open === DAWN,
          untilDusk: close === DUSK,
        })) ?? null,
      allDay: spans?.length === 1 && spans[0]?.[0] === 0 && spans[0][1] === DAY,
      special: !!hours.dates?.[day.ymd] && JSON.stringify(spans) !== JSON.stringify(usual(hours, day)),
      orLater: !!spans?.length && laterOn(hours, day),
    };
  });
}
