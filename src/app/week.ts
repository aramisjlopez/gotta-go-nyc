import { newYork } from '../lib/hours.ts';
import type { Day, Hours, Span, Week } from '../lib/types.ts';

export interface DayRow {
  /** `YYYY-MM-DD` */
  ymd: string;
  today: boolean;
  /** `[]` is closed, `null` is not published. */
  spans: Day;
  /** A dated exception, such as a holiday. */
  special: boolean;
}

function weekFor(hours: Hours, monthDay: string): Week {
  const season = hours.seasons?.find(({ from, to }) =>
    from <= to ? monthDay >= from && monthDay <= to : monthDay >= from || monthDay <= to,
  );
  return season?.week ?? hours.week;
}

const DAY = 86_400_000;

/** The next seven days, today first, with seasons and holidays worked in. */
export function nextDays(hours: Hours, now: Date): DayRow[] {
  const start = new Date(`${newYork(now).ymd}T12:00:00Z`).getTime();
  return Array.from({ length: 7 }, (_, index) => {
    const at = new Date(start + index * DAY);
    const ymd = at.toISOString().slice(0, 10);
    const dated: Span[] | undefined = hours.dates?.[ymd];
    return {
      ymd,
      today: index === 0,
      spans: dated ?? weekFor(hours, ymd.slice(5))[at.getUTCDay()] ?? null,
      special: dated !== undefined,
    };
  });
}

/** True when every day of the seven says the same thing, so one line can say it for all of them. */
export function sameEveryDay(rows: readonly DayRow[]): boolean {
  const first = JSON.stringify(rows[0]?.spans);
  return rows.every((row) => !row.special && JSON.stringify(row.spans) === first);
}
