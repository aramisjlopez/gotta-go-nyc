/** What changed between two versions of the list, in words. Used by the daily refresh for its commit message. */
import type { Hours, Place, PlacesFile, Week } from '../../src/lib/types.ts';
import * as words from '../site/words.ts';

export interface Changes {
  /**
   * - `real`: someone would be sent to another place, or would read something else.
   * - `dates`: the same facts, checked again.
   * - `none`: the same file.
   */
  size: 'real' | 'dates' | 'none';
  title: string;
  body: string;
}

/** Fields whose change is news, with the words for them. Subway distances and inspection dates move without anything happening. */
const SAID: Partial<Record<keyof Place, string>> = {
  name: 'name',
  address: 'address',
  find: 'where it is inside',
  access: 'how to get in',
  accessNote: 'how to get in',
  statusNote: 'note',
  stepFree: 'step-free access',
  changing: 'changing table',
  gender: 'rooms',
  period: 'menstrual products',
  kind: 'kind of place',
  hood: 'neighborhood',
  operator: 'who runs it',
  url: 'link',
};

const STATUS: Record<Place['status'], string> = {
  open: 'open again',
  closed: 'closed',
  winter: 'closed for the winter',
  gone: 'gone for good',
};

const line = (week: Week | undefined) =>
  week
    ? words
        .week(week)
        .map(({ days, text }) => `${days} ${text}`)
        .join('; ')
    : 'not published';

const hours = (value: Hours | null) => line(value?.week);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The hours without the source's own words, and without the special days that have passed. Those drop out by themselves. */
const timetable = (value: Hours | null, today: string) =>
  value && {
    ...value,
    text: undefined,
    dates: Object.entries(value.dates ?? {})
      .filter(([day]) => day >= today)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  };

function meters(a: Place, b: Place): number {
  return Math.hypot((b.lon - a.lon) * 84_390, (b.lat - a.lat) * 111_050);
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function compare(before: PlacesFile, after: PlacesFile, most = 40): Changes {
  const old = new Map(before.places.map((place) => [place.id, place]));
  const now = new Map(after.places.map((place) => [place.id, place]));
  const added = after.places.filter(({ id }) => !old.has(id));
  const removed = before.places.filter(({ id }) => !now.has(id));
  const today = after.generated.slice(0, 10);
  const status: string[] = [];
  const times: string[] = [];
  const details: string[] = [];

  for (const place of after.places) {
    const was = old.get(place.id);
    if (!was) continue;
    if (was.status !== place.status) {
      status.push(`${place.name}: ${STATUS[place.status]}${place.statusNote ? `. ${place.statusNote}` : ''}`);
    }
    if (!same(timetable(was.hours, today), timetable(place.hours, today))) {
      const [a, b] = [hours(was.hours), hours(place.hours)];
      times.push(a === b ? `${place.name}: dates or seasons` : `${place.name}: ${a} → ${b}`);
    }
    const what = new Set<string>();
    for (const [field, said] of Object.entries(SAID)) {
      if (!same(was[field as keyof Place] ?? null, place[field as keyof Place] ?? null)) what.add(said);
    }
    const moved = meters(was, place);
    if (moved > 15) what.add(`pin moved ${Math.round(moved)} m`);
    if (what.size) details.push(`${place.name}: ${[...what].join(', ')}`);
  }

  const sections: [string, string[]][] = [
    ['New', added.map(({ name, hood }) => `${name}, ${hood}`)],
    ['No longer listed', removed.map(({ name, hood }) => `${name}, ${hood}`)],
    ['Open or closed', status],
    ['Hours', times],
    ['Details', details],
  ];
  const counts = [
    added.length && `${added.length} new`,
    removed.length && `${removed.length} removed`,
    status.length && `${status.length} opened or closed`,
    times.length && `hours of ${times.length}`,
    details.length && `details of ${details.length}`,
  ].filter(Boolean);
  if (!counts.length) {
    return same({ ...before, generated: '' }, { ...after, generated: '' })
      ? { size: 'none', title: 'Nothing changed', body: '' }
      : {
          size: 'dates',
          title: `Check the list again: ${plural(after.places.length, 'place')}, nothing new`,
          body: 'The sources were read again and say the same. Only the dates are newer.',
        };
  }
  return {
    size: 'real',
    title: `Refresh the list: ${counts.join(', ')}`,
    body: sections
      .filter(([, rows]) => rows.length)
      .map(([name, rows]) => {
        const rest = rows.length > most ? [`- and ${rows.length - most} more`] : [];
        return [`${name}:`, ...rows.slice(0, most).map((row) => `- ${row}`), ...rest].join('\n');
      })
      .join('\n\n'),
  };
}
