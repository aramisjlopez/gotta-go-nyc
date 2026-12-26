import type { OpenNow, Place } from './types.ts';

/** New York's clock, whatever the phone's own time zone is. */
export function newYork(at: Date): { ymd: string; weekday: number; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    ymd,
    weekday: new Date(`${ymd}T12:00:00Z`).getUTCDay(),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** Stand-in: weekly hours only. The real one adds seasons, holidays, sunset and hours past midnight. */
export function openNow(place: Pick<Place, 'hours' | 'status'>, at: Date = new Date()): OpenNow {
  if (place.status === 'gone') return { state: 'closed', why: 'gone' };
  if (place.status === 'winter') return { state: 'closed', why: 'winter' };
  if (place.status === 'closed') return { state: 'closed', why: 'repairs' };
  if (!place.hours) return { state: 'unknown' };
  const { weekday, minutes } = newYork(at);
  const today = place.hours.week[weekday] ?? null;
  if (!today) return { state: 'unknown' };
  for (const [open, close] of today) {
    if (minutes >= open && minutes < close) {
      return { state: close - minutes <= 30 ? 'closing' : 'open', closesAt: at.getTime() + (close - minutes) * 60_000 };
    }
  }
  const next = today.find(([open]) => open > minutes);
  return { state: 'closed', why: 'hours', ...(next && { opensAt: at.getTime() + (next[0] - minutes) * 60_000 }) };
}
