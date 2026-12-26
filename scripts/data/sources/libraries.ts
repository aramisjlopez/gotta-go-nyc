/**
 * Libraries. The city's list has their hours as typed-in tables, some of them wrong or old, so they are checked
 * against what the libraries and the city publish elsewhere:
 *
 * - Brooklyn Public Library's own site: which branches are shut and for how long, the weekly hours of each branch,
 *   and the holidays;
 * - the city's list of public computer centers, which has every branch of all three systems with its hours.
 *
 * The websites of the New York and Queens systems turn programs away, so their weekly hours are the city's, and the days
 * they announced as closed are typed in below.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Hours, SourceId, Span, Week } from '../../../src/lib/types.ts';
import type { Audit, Draft } from '../lib/draft.ts';
import { dataset, download, downloadJson, SourceError } from '../lib/fetch.ts';
import { parseHours } from '../lib/hours-text.ts';
import { bare, daysBetween, tidyAddress } from '../lib/text.ts';
import { holidays } from './city.ts';

/**
 * What the New York and Queens systems announced on their own pages. A list of times holds for every branch, a number is
 * the minute of the day when all of them close early. Add the new year here when they announce it, and change `checked`.
 *
 * Public holidays that are not announced yet count as closed: a locked door is worse than a library we left out.
 */
export const ANNOUNCED: Record<
  string,
  { id: SourceId; name: string; url: string; checked: string; days: Record<string, Span[] | number> }
> = {
  'New York Public Library': {
    id: 'nypl',
    name: 'New York Public Library closings',
    url: 'https://www.nypl.org/help/closings',
    checked: '2026-12-25',
    days: { '2026-12-31': 780, '2027-01-01': [] },
  },
  'Queens Public Library': {
    id: 'qpl',
    name: 'Queens Public Library holiday schedule',
    url: 'https://www.queenslibrary.org/aux/holiday-schedules',
    checked: '2026-12-25',
    days: {
      '2026-12-26': [],
      '2026-12-31': [[600, 780]],
      '2027-01-01': [],
      '2027-01-02': [],
      '2027-01-03': [],
    },
  },
};

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** `mon_open` holds the whole range, "10:00 AM - 7:00 PM". */
type CenterRow = { calendar_year: string; location_name: string; oversight_agency?: string } & {
  address_street?: string;
  zipcode?: string;
} & Partial<Record<`${(typeof DAYS)[number]}_open`, string>>;

interface Branch {
  title: string;
  address: string;
  branchid: string;
  path: string;
  status: string;
}

export interface BranchSnapshot {
  checked: string;
  branches: Record<string, { name: string; hours: string }>;
}

/** What the library's own site says: which branches are shut, and the days all of them are. */
export interface BrooklynAnswer {
  checked: string;
  closed: string[];
  branches: Branch[];
}

export const SNAPSHOT = 'data/snapshots/bpl-hours.json';
export const BRANCHES = 'data/snapshots/bpl-branches.json';
export const BPL_MAP = 'https://www.bklynlibrary.org/api/locations/v1/map';
export const BPL_CLOSINGS = 'https://www.bklynlibrary.org/locations/closings';

export interface Libraries {
  /** Weekly hours by branch, from the city's list of computer centers. */
  centers: Map<string, { week: Week; address?: string }>;
  centersUpdated: string;
  brooklyn: Map<string, Branch>;
  brooklynHours: BranchSnapshot | null;
  /** Days every Brooklyn branch is closed. */
  brooklynClosed: string[];
  /** The answer behind `brooklyn` and `brooklynClosed`, to keep for a day when the site doesn't answer. */
  brooklynAnswer: BrooklynAnswer;
  /** Why that is the last answer and not today's, when it is. */
  refused?: string;
  checked: string;
  today: string;
}

async function askBrooklyn(): Promise<BrooklynAnswer> {
  const map = await downloadJson<Branch[] | { locations: Branch[] }>('bpl-map.json', BPL_MAP);
  const closings = await download('bpl-closings.html', BPL_CLOSINGS);
  const branches = Array.isArray(map.data) ? map.data : map.data.locations;
  return {
    checked: map.day,
    closed: closingDays(closings.text),
    branches: branches.map(({ title, address, branchid, path, status }) => ({
      title,
      address,
      branchid,
      path,
      status,
    })),
  };
}

/**
 * The library's site turns some servers away, GitHub's among them. That is their choice. We use the last answer a person's
 * own computer got, with the date it was read, so it doesn't stop the rest of the list from being refreshed.
 */
export async function orLastAnswer(
  ask: () => Promise<BrooklynAnswer>,
  last: BrooklynAnswer | null,
): Promise<{ answer: BrooklynAnswer; refused?: string }> {
  try {
    return { answer: await ask() };
  } catch (error) {
    if (!(error instanceof SourceError) || !last) throw error;
    return { answer: last, refused: error.message };
  }
}

export async function loadLibraries(today: string): Promise<Libraries> {
  const centers = await dataset<CenterRow>('data.cityofnewyork.us', 'sejx-2gn3', { $where: "calendar_year='2026'" });
  const last = existsSync(BRANCHES) ? (JSON.parse(readFileSync(BRANCHES, 'utf8')) as BrooklynAnswer) : null;
  const { answer, refused } = await orLastAnswer(askBrooklyn, last);
  return {
    centers: new Map(
      centers.rows
        .filter((r) => /Library/i.test(r.oversight_agency ?? ''))
        .flatMap((r) => {
          const week = centerWeek(r);
          const address = tidyAddress(r.address_street);
          return week ? [[bare(r.location_name), { week, ...(address && { address }) }] as const] : [];
        }),
    ),
    centersUpdated: centers.updated,
    brooklyn: new Map(answer.branches.map((b) => [bare(b.title), b])),
    brooklynHours: existsSync(SNAPSHOT) ? (JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as BranchSnapshot) : null,
    brooklynClosed: answer.closed.filter((day) => day >= today),
    brooklynAnswer: answer,
    ...(refused && { refused }),
    checked: answer.checked,
    today,
  };
}

function centerWeek(row: CenterRow): Week | null {
  const days = DAYS.map((day) => {
    const text = row[`${day}_open`]?.trim();
    if (!text) return undefined;
    if (/^closed/i.test(text)) return [];
    const parsed = parseHours(text);
    return parsed.ok ? parsed.hours.week[0] : undefined;
  });
  return days.some((d) => d === undefined) ? null : (days as unknown as Week);
}

/** "Christmas Eve Thursday, December 24, 2026 ..." from the page's list. */
export function closingDays(html: string): string[] {
  const text = html.replace(/<[^>]*>|&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const list = /will be closed on the following holidays:(.*)/i.exec(text)?.[1]?.slice(0, 1500) ?? '';
  const days = [...list.matchAll(/([A-Z][a-z]+) (\d{1,2}), (20\d\d)/g)].map((m) => {
    const time = Date.parse(`${m[1]} ${m[2]}, ${m[3]} 12:00 UTC`);
    return Number.isNaN(time) ? '' : new Date(time).toISOString().slice(0, 10);
  });
  return [...new Set(days.filter(Boolean))].sort();
}

const sameWeek = (a: Week, b: Week) => JSON.stringify(a) === JSON.stringify(b);

/** The library's own codes. `0` is open and `4` is open with work planned. */
const CLOSED: Record<string, string> = {
  '2': 'Closed for now, says the library',
  '3': 'Closed for renovation',
};

/** Branches the lists name differently. */
const ALSO_KNOWN_AS: Record<string, string> = {
  brooklyncentral: 'central',
  greenpoint: 'greenpointandenvironmentaleducationcenter',
  vancortlandt: 'vancortlandtarlineschwarzmanbuilding',
  brower: 'broweratbrooklynchildrensmuseum',
  stavrosniarchosfoundation: 'stavrosniarchosfoundationsnfl',
  forperformingarts: 'newyorkpublicforperformingarts',
};

/** Branches that are closed and moved to a smaller place for now. Nobody says whether that has a public bathroom. */
const MOVED: Record<string, string> = {
  redhook: 'Closed for construction. The library is at 362 Van Brunt St for now',
  easternparkway: 'Closed for construction. A pop-up library is at 1615 St. Johns Pl',
  newlots: 'Closed for construction. An interim library is at 818 Schenck Ave',
};

/** Corrects one library row in place. */
export function applyLibrary(draft: Draft, libraries: Libraries, audit: Audit): void {
  const key = bare(draft.name);
  const other = ALSO_KNOWN_AS[key] ?? key;
  const center = libraries.centers.get(key) ?? libraries.centers.get(other);
  if (center?.address) draft.address = center.address;

  if (draft.operator === 'Brooklyn Public Library') {
    applyBrooklyn(draft, libraries.brooklyn.get(key) ?? libraries.brooklyn.get(other), libraries, audit);
    if (draft.status !== 'open' && MOVED[key]) draft.statusNote = MOVED[key];
    return;
  }
  applyHours(draft, center, audit);
  const system = ANNOUNCED[draft.operator ?? ''];
  if (!draft.hours || !system) return;
  draft.hours = withAnnounced(draft.hours, draft.operator ?? '', libraries.today);
  draft.sources.push({ id: system.id, url: system.url, checked: system.checked });
}

function applyHours(draft: Draft, center: { week: Week } | undefined, audit: Audit): void {
  if (!center) return;
  if (!draft.hours) {
    if (draft.status === 'open') {
      draft.hours = { week: center.week };
      audit.note('libraries: missing hours filled in', draft.name);
    }
  } else if (!sameWeek(draft.hours.week, center.week)) {
    // The city's list was updated later, so it stays. The difference is listed for a person to look at.
    audit.note('libraries: the two city lists disagree on the hours', draft.name);
  }
}

function applyBrooklyn(draft: Draft, branch: Branch | undefined, libraries: Libraries, audit: Audit): void {
  if (!branch) {
    audit.note('libraries: Brooklyn branch not on the library’s own map', draft.name);
    return;
  }
  const address = tidyAddress(branch.address.replace(/,?\s*(Brooklyn|New York),? NY.*$/i, '').trim());
  if (address) draft.address = address;
  draft.url = branch.path;
  const source: Draft['sources'][number] = { id: 'bpl', url: branch.path, checked: libraries.checked };
  draft.sources.push(source);

  const closed = CLOSED[branch.status];
  if (closed) {
    if (draft.status === 'open') audit.note('libraries: closed, though the city list says open', draft.name);
    draft.status = 'closed';
    draft.statusNote = closed;
  } else if (branch.status === '0' && draft.status === 'closed') {
    audit.note('libraries: open again, though the city list says closed', draft.name);
    draft.status = 'open';
    delete draft.statusNote;
  }

  const own = libraries.brooklynHours?.branches[branch.branchid];
  if (own) {
    const parsed = parseHours(own.hours);
    if (parsed.ok) {
      if (!draft.hours) audit.note('libraries: missing hours filled in', draft.name);
      else if (!sameWeek(draft.hours.week, parsed.hours.week)) {
        audit.note('libraries: hours corrected from the library’s own page', draft.name);
      }
      draft.hours = parsed.hours;
      source.checked = libraries.brooklynHours?.checked ?? source.checked;
    }
  }
  if (draft.hours && libraries.brooklynClosed.length > 0)
    draft.hours = withClosings(draft.hours, libraries.brooklynClosed);
}

/** Adds closed days to a week, leaving out the days that are closed anyway. */
export function withClosings(hours: Hours, days: string[]): Hours {
  const weekday = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
  const closed = days.filter((day) => (hours.week[weekday(day)]?.length ?? 0) > 0);
  if (closed.length === 0) return hours;
  return { ...hours, dates: { ...hours.dates, ...Object.fromEntries(closed.map((day) => [day, []])) } };
}

/** Adds the announced days and the coming public holidays, leaving out the days that are closed anyway. */
export function withAnnounced(hours: Hours, system: string, today: string): Hours {
  const announced = ANNOUNCED[system];
  if (!announced) return hours;
  const days: Record<string, Span[] | number> = Object.fromEntries(holidays(today).all.map((day) => [day, []]));
  Object.assign(days, announced.days);
  const dates: Record<string, Span[]> = {};
  for (const day of Object.keys(days).sort()) {
    const usual = hours.week[new Date(`${day}T12:00:00Z`).getUTCDay()] ?? [];
    if (day < today || usual.length === 0) continue;
    const what = days[day] as Span[] | number;
    dates[day] =
      typeof what === 'number'
        ? usual.filter(([open]) => open < what).map(([open, close]): Span => [open, Math.min(close, what)])
        : what;
  }
  return { ...hours, dates: { ...hours.dates, ...dates } };
}

/** How old the weekly hours may get before the build complains. */
export const snapshotIsOld = (snapshot: BranchSnapshot | null, today: string) =>
  !snapshot || daysBetween(snapshot.checked, today) > 60;
