/**
 * Reads and checks the files people add by hand: `data/spots/<id>.json` adds a place, `data/fixes/<id>.json` corrects
 * one. Every message is meant for someone who has never opened this repo before: which file, which field, what to
 * write instead.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hours, Place, Span } from '../../../src/lib/types.ts';
import type { Draft } from './draft.ts';
import { round5 } from './geo.ts';
import { parseHours } from './hours-text.ts';
import { daysBetween, slug, todayInNewYork } from './text.ts';

export interface Evidence {
  /** `website`: the venue's own page. `visit`: you were there. `other`: anything else, described in `says`. */
  type: 'website' | 'visit' | 'other';
  url?: string;
  /** The day you looked, YYYY-MM-DD. */
  checked: string;
  /** What the page says, in a few words, so a reviewer can find it. */
  says?: string;
}

/** The fields people may fill in. The same words are used in a spot and in the `set` of a fix. */
export interface Fields {
  name?: string;
  kind?: Place['kind'];
  lat?: number;
  lon?: number;
  address?: string;
  find?: string;
  access?: Place['access'];
  accessNote?: string;
  status?: Place['status'];
  statusNote?: string;
  hours?: string | null;
  dates?: Record<string, string>;
  stepFree?: Place['stepFree'];
  changing?: Place['changing'];
  gender?: Place['gender'];
  period?: boolean | null;
  operator?: string;
  url?: string;
}

export interface Spot extends Fields {
  name: string;
  kind: Place['kind'];
  lat: number;
  lon: number;
  access: Place['access'];
  source: Evidence;
}

export interface Fix {
  reason: string;
  source: Evidence;
  /** The last day the fix applies, for closures with an end date. */
  until?: string;
  set: Fields;
}

export interface Problem {
  file: string;
  message: string;
  /** Warnings are worth reading but do not stop anything. */
  warning?: true;
}

export interface Community {
  spots: { id: string; file: string; spot: Spot }[];
  fixes: { id: string; file: string; fix: Fix }[];
  problems: Problem[];
}

export const CHOICES = {
  kind: ['park', 'library', 'plaza', 'transit', 'civic', 'store', 'kiosk'],
  access: ['walk-in', 'ask', 'phone', 'bag-check', 'fare'],
  status: ['open', 'closed', 'winter', 'gone'],
  stepFree: ['yes', 'partly', 'no', null],
  changing: ['yes', 'womens', 'mens', 'all-gender', 'no', null],
  gender: ['all-gender', 'men-women', 'both', null],
  period: [true, false, null],
} as const;

/** Text fields and how long they may be. */
export const TEXTS = {
  name: 80,
  address: 120,
  find: 180,
  accessNote: 180,
  statusNote: 180,
  operator: 80,
} as const;

const BOUNDS = { south: 40.47, north: 40.93, west: -74.27, east: -73.68 };
const DATE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const show = (value: unknown) => (value === undefined ? 'missing' : JSON.stringify(value));
const list = (values: readonly unknown[]) => values.map((v) => JSON.stringify(v)).join(', ');

const isDate = (text: unknown): text is string =>
  typeof text === 'string' && DATE.test(text) && !Number.isNaN(Date.parse(text));

const isLink = (text: unknown) => typeof text === 'string' && /^https?:\/\/[^\s/]+\.[^\s]+$/.test(text);

export function checkFields(fields: Record<string, unknown>, where = ''): string[] {
  const problems: string[] = [];
  const known = new Set<string>([
    ...Object.keys(CHOICES),
    ...Object.keys(TEXTS),
    'lat',
    'lon',
    'hours',
    'dates',
    'url',
  ]);
  for (const [field, value] of Object.entries(fields)) {
    const at = `"${where}${field}"`;
    if (field in CHOICES) {
      const choices = CHOICES[field as keyof typeof CHOICES] as readonly unknown[];
      if (!choices.includes(value)) problems.push(`${at} is ${show(value)}. Use one of: ${list(choices)}.`);
    } else if (field in TEXTS) {
      const max = TEXTS[field as keyof typeof TEXTS];
      if (typeof value !== 'string' || !value.trim())
        problems.push(`${at} must be text in quotes, not ${show(value)}.`);
      else if (value.length > max) problems.push(`${at} is ${value.length} characters long. Keep it under ${max}.`);
      else if (value !== value.trim()) problems.push(`${at} starts or ends with a space. Remove it.`);
      else if (field === 'name' && value.length > 5 && value === value.toUpperCase()) {
        problems.push(`${at} is all capitals. Write it the way the sign or the website does, like "Brookfield Place".`);
      }
    } else if (field === 'url') {
      if (!isLink(value)) problems.push(`${at} must be a full web address starting with https://, not ${show(value)}.`);
    } else if (field === 'hours') {
      if (value === null) continue;
      if (typeof value !== 'string')
        problems.push(`${at} must be text like "Mon-Fri 8 AM-10 PM; Sat-Sun 9 AM-10 PM", or null.`);
      else {
        const parsed = parseHours(value);
        if (!parsed.ok) {
          problems.push(
            `${at} is ${show(value)}, and that could not be read: ${parsed.reason} Try "Mon-Fri 8 AM-10 PM; Sat-Sun 9 AM-10 PM", "Daily 7 AM-dusk" or "24/7".`,
          );
        }
      }
    } else if (field === 'dates') {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        problems.push(`${at} must look like {"2026-12-25": "closed", "2026-12-31": "9 AM-3 PM"}.`);
        continue;
      }
      for (const [day, text] of Object.entries(value)) {
        if (!isDate(day))
          problems.push(`${at} has the date ${show(day)}. Write it as YEAR-MONTH-DAY, like "2026-12-25".`);
        if (typeof text !== 'string' || (text.toLowerCase() !== 'closed' && !parseHours(text).ok)) {
          problems.push(`${at} has ${show(text)} for ${day}. Write "closed" or hours like "9 AM-3 PM".`);
        }
      }
    } else if (!known.has(field)) {
      const close = [...known].find((k) => k.toLowerCase() === field.toLowerCase() || slug(k) === slug(field));
      problems.push(
        `${at} is not a field we use.${close ? ` Did you mean "${close}"?` : ''} The full list is in docs/DATA.md.`,
      );
    }
  }
  const { lat, lon } = fields;
  if (lat !== undefined || lon !== undefined) {
    if (typeof lat !== 'number' || typeof lon !== 'number') {
      problems.push(
        `"${where}lat" and "${where}lon" must both be numbers without quotes, like 40.75264 and -73.97719.`,
      );
    } else if (lat < -73 && lon > 40) {
      problems.push(
        `"${where}lat" and "${where}lon" are the wrong way around. In New York, lat is about 40.7 and lon about -74.0.`,
      );
    } else if (lat < BOUNDS.south || lat > BOUNDS.north || lon < BOUNDS.west || lon > BOUNDS.east) {
      problems.push(
        `The pin ${lat}, ${lon} is outside New York City. In most map apps, press and hold on the spot to see its coordinates.`,
      );
    }
  }
  return problems;
}

export function checkEvidence(source: unknown, today: string): string[] {
  if (typeof source !== 'object' || source === null) {
    return [
      '"source" is missing. Say how you know: {"type": "website", "url": "https://...", "checked": "2026-12-25"}.',
    ];
  }
  const problems: string[] = [];
  const { type, url, checked, says, ...rest } = source as Record<string, unknown>;
  if (!['website', 'visit', 'other'].includes(type as string)) {
    problems.push(
      `"source.type" is ${show(type)}. Use "website" for the venue's own page, "visit" if you were there, or "other".`,
    );
  }
  if (type === 'website' && url === undefined) problems.push('"source.url" is missing. Paste the address of the page.');
  if (url !== undefined && !isLink(url)) {
    problems.push(`"source.url" must be a full web address starting with https://, not ${show(url)}.`);
  }
  if (!isDate(checked))
    problems.push(`"source.checked" is ${show(checked)}. Write the day you looked, like "2026-12-25".`);
  else if (daysBetween(today, checked) > 1) problems.push(`"source.checked" is ${checked}, which is in the future.`);
  if (says !== undefined && typeof says !== 'string') problems.push('"source.says" must be text in quotes.');
  for (const field of Object.keys(rest)) {
    problems.push(`"source.${field}" is not a field we use. A source has "type", "url", "checked" and "says".`);
  }
  return problems;
}

export function checkSpot(data: unknown, today: string): string[] {
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    return ['The file must hold one { ... } object.'];
  const { $schema: _, source, ...fields } = data as Record<string, unknown>;
  const problems: string[] = [];
  const examples: Record<string, string> = {
    name: 'the name on the door, like "Brookfield Place"',
    kind: `one of: ${list(CHOICES.kind)}`,
    lat: 'the latitude, like 40.75264',
    lon: 'the longitude, like -73.97719',
    access: `one of: ${list(CHOICES.access)}`,
  };
  for (const [field, example] of Object.entries(examples)) {
    if (fields[field] === undefined) problems.push(`"${field}" is missing. Add ${example}.`);
  }
  return [...problems, ...checkFields(fields), ...checkEvidence(source, today)];
}

export function checkFix(data: unknown, today: string): string[] {
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    return ['The file must hold one { ... } object.'];
  const { $schema: _, reason, source, until, set, ...rest } = data as Record<string, unknown>;
  const problems: string[] = [];
  if (typeof reason !== 'string' || reason.trim().length < 8) {
    problems.push(
      '"reason" is missing. Say in one sentence what was wrong, like "The library moved out for renovation."',
    );
  }
  if (until !== undefined && !isDate(until))
    problems.push(`"until" is ${show(until)}. Write the last day it applies, like "2027-03-31".`);
  if (typeof set !== 'object' || set === null || Array.isArray(set) || Object.keys(set).length === 0) {
    problems.push(
      '"set" is missing. Put the corrected fields in it, like {"status": "closed", "statusNote": "Closed for renovation"}.',
    );
  } else {
    problems.push(...checkFields(set as Record<string, unknown>, 'set.'));
  }
  for (const field of Object.keys(rest)) {
    const inside = field in CHOICES || field in TEXTS || ['lat', 'lon', 'hours', 'dates', 'url'].includes(field);
    problems.push(
      `"${field}" is not a field of a fix.${inside ? ' Move it inside "set".' : ' A fix has "reason", "source", "until" and "set".'}`,
    );
  }
  return [...problems, ...checkEvidence(source, today)];
}

/** Reads one folder of JSON files, in a stable order. */
function readFolder(root: string, folder: string, problems: Problem[]): { id: string; file: string; data: unknown }[] {
  const path = join(root, 'data', folder);
  if (!existsSync(path)) return [];
  const out: { id: string; file: string; data: unknown }[] = [];
  for (const name of readdirSync(path).sort()) {
    const file = `data/${folder}/${name}`;
    if (name.startsWith('.') || name === 'README.md') continue;
    if (!name.endsWith('.json')) {
      problems.push({ file, message: 'Only .json files belong in this folder.' });
      continue;
    }
    const id = name.slice(0, -5);
    if (id !== slug(id)) {
      problems.push({
        file,
        message: `Rename the file to "${slug(id)}.json": lowercase letters, numbers and dashes only.`,
      });
      continue;
    }
    try {
      out.push({ id, file, data: JSON.parse(readFileSync(join(path, name), 'utf8').replace(/^\uFEFF/, '')) });
    } catch (error) {
      problems.push({
        file,
        message: `This is not valid JSON (${(error as Error).message}). Look for a missing comma or quote, or a comma after the last line.`,
      });
    }
  }
  return out;
}

export function readCommunity(root = '.', today = todayInNewYork()): Community {
  const problems: Problem[] = [];
  const keep = (folder: 'spots' | 'fixes', check: (data: unknown, today: string) => string[]) =>
    readFolder(root, folder, problems).filter(({ file, data }) => {
      const found = check(data, today);
      problems.push(...found.map((message) => ({ file, message })));
      return found.length === 0;
    });
  const spots = keep('spots', checkSpot).map(({ id, file, data }) => ({ id, file, spot: data as Spot }));
  const fixes = keep('fixes', checkFix).map(({ id, file, data }) => ({ id, file, fix: data as Fix }));
  return { spots, fixes, problems };
}

/** Hours text plus dated exceptions, as the app stores them. */
export function hoursFrom(text: string | null | undefined, dates?: Record<string, string>): Hours | null {
  const parsed = text ? parseHours(text) : null;
  if (!parsed?.ok) return null;
  const hours = structuredClone(parsed.hours);
  if (dates) {
    hours.dates = Object.fromEntries(
      Object.entries(dates)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([day, value]): [string, Span[]] => {
          const own = value.toLowerCase() === 'closed' ? null : parseHours(value);
          return [day, own?.ok ? (own.hours.week[new Date(`${day}T12:00:00Z`).getUTCDay()] ?? []) : []];
        }),
    );
  }
  return hours;
}

const sourceOf = (source: Evidence): Place['sources'][number] => ({
  id: source.type === 'website' ? 'venue' : 'community',
  ...(source.url && { url: source.url }),
  checked: source.checked,
});

export function spotDraft(id: string, spot: Spot): Draft {
  const { source, hours, dates, lat, lon, ...rest } = spot;
  delete (rest as { $schema?: string }).$schema;
  return {
    ...rest,
    id,
    keys: [`spot:${id}`],
    lat: round5(lat),
    lon: round5(lon),
    status: spot.status ?? 'open',
    hours: hoursFrom(hours, dates),
    stepFree: spot.stepFree ?? null,
    changing: spot.changing ?? null,
    gender: spot.gender ?? null,
    period: spot.period ?? null,
    trust: source.type === 'website' ? 'verified' : 'community',
    sources: [sourceOf(source)],
  };
}

/** What a fix would change, field by field. Nothing left means the sources have caught up. */
export function fixChanges(place: Partial<Place>, fix: Fix): Partial<Place> {
  const { hours, dates, ...plain } = fix.set;
  const wanted: Record<string, unknown> = { ...plain };
  if (hours !== undefined) wanted.hours = hoursFrom(hours, dates);
  else if (dates && place.hours)
    wanted.hours = { ...place.hours, dates: { ...place.hours.dates, ...hoursFrom('24/7', dates)?.dates } };
  const now = place as Record<string, unknown>;
  const changed = Object.entries(wanted).filter(([field, value]) => {
    // The words of the source do not matter here, only what they mean.
    const plainHours = (h: unknown) => JSON.stringify(h, (key, v) => (key === 'text' ? undefined : v));
    return field === 'hours'
      ? plainHours(value) !== plainHours(now.hours)
      : JSON.stringify(value) !== JSON.stringify(now[field]);
  });
  return Object.fromEntries(changed) as Partial<Place>;
}

export function applyFix(draft: Draft, fix: Fix): void {
  const changes = fixChanges(draft, fix);
  Object.assign(draft, changes);
  // A note about being closed makes no sense once the place is open again.
  if (changes.status === 'open' && fix.set.statusNote === undefined) delete draft.statusNote;
  draft.sources = [...draft.sources, sourceOf(fix.source)];
}
