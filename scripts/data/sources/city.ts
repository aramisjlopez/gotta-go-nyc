/** NYC Open Data, "Public Restrooms": the city's own list, and the backbone of ours. */
import type { Place, PlaceKind, Span } from '../../../src/lib/types.ts';
import type { Audit, Draft } from '../lib/draft.ts';
import { dataset, SourceError } from '../lib/fetch.ts';
import { round5 } from '../lib/geo.ts';
import { parseHours } from '../lib/hours-text.ts';
import { slug } from '../lib/text.ts';

export const CITY_URL = 'https://data.cityofnewyork.us/d/i7jb-7jku';

export interface CityRow {
  facility_name: string;
  location_type: string;
  operator?: string;
  status: string;
  open?: string;
  hours_of_operation?: string;
  accessibility?: string;
  restroom_type?: string;
  changing_stations?: string;
  menstrual_friendly?: string;
  additional_notes?: string;
  website?: { url: string };
  latitude: string;
  longitude: string;
}

/** Rows that are on the city's list and are not a free bathroom for anyone who walks up. */
export function whyNotListed(row: CityRow): string | null {
  // The note says "free to use", but the city's own 311 page says 25 cents, and so does the machine.
  if (/JCDecaux/.test(row.operator ?? '')) return 'costs 25 cents';
  if (/maintenance staff only/i.test(row.additional_notes ?? '')) return 'for staff only';
  if (/used by tenant owners and employees/i.test(row.additional_notes ?? '')) return 'for tenants and customers only';
  if (/^Newly approved POPS/i.test(row.additional_notes ?? '')) return 'not built yet';
  // Eleven meters from the High Line's own restroom at Gansevoort St, which has its own row.
  if (row.facility_name === 'High Line Food And Other Facilities') return 'listed twice';
  // Its pin is on the Fort Tryon Park Café, a kilometer from the marina. The marina itself is on the list.
  if (row.facility_name === 'Dyckman Marina Restaurant') return 'pin on another building';
  return null;
}

const KINDS: Record<string, PlaceKind> = {
  Park: 'park',
  Library: 'library',
  'Public Plaza': 'kiosk',
  'Privately Owned Public Space': 'plaza',
  Transit: 'transit',
  EDC: 'civic',
};

function kindOf(row: CityRow): PlaceKind {
  if (/Ferry (Landing|Terminal)/.test(row.facility_name)) return 'transit';
  if (row.facility_name === 'South Street Seaport') return 'store';
  return KINDS[row.location_type] ?? 'civic';
}

const OPERATORS: Record<string, string> = {
  NYPL: 'New York Public Library',
  BPL: 'Brooklyn Public Library',
  QPL: 'Queens Public Library',
  'NYC Parks Concessionaire': 'NYC Parks concession',
  'LIRR-MNR': 'MTA',
  LIRR: 'MTA Long Island Rail Road',
  NYCT: 'MTA New York City Transit',
  EDC: 'NYC Economic Development Corporation',
  'New York Waterway (NYWW)': 'NY Waterway',
  'Seaport Entertainment Group (SEG)': 'Seaport Entertainment Group',
};

/** Too vague to help anyone. */
const NOT_AN_OPERATOR = new Set(['Alliance', 'Private developer']);

export const PHONE_NOTE =
  'Free. Unlock the door with your phone: scan the code by the door, or text the unit number it shows. Ten minutes per visit.';

function accessOf(row: CityRow): Pick<Draft, 'access' | 'accessNote'> {
  const note = row.additional_notes ?? '';
  if (/Throne/.test(row.operator ?? '')) return { access: 'phone', accessNote: PHONE_NOTE };
  if (/Security will grant access/i.test(note)) return { access: 'ask', accessNote: 'Ask security to let you in.' };
  if (/One rest room requires a key another does not/i.test(note)) {
    return { access: 'walk-in', accessNote: 'One bathroom is unlocked. For the other, ask staff for the key.' };
  }
  if (/\bkey\b/i.test(note)) return { access: 'ask', accessNote: 'Ask staff for the key.' };
  if (row.operator === 'NYC Parks Concessionaire') {
    return {
      access: /Rest\.|Restaurant|Cafe|Snack|Tavern/.test(row.facility_name) ? 'ask' : 'walk-in',
      accessNote: 'Run by a private business in a city park. The city lists the bathroom as open to the public.',
    };
  }
  if (/outside of fare gates/i.test(note)) {
    return { access: 'walk-in', accessNote: 'Outside the fare gates, so no ticket needed.' };
  }
  return { access: 'walk-in' };
}

/** Notes worth keeping, in plain words. Anything new in the city's list shows up in the build's warnings. */
const NOTES: [RegExp, Partial<Pick<Draft, 'find' | 'accessNote'>> | null][] = [
  [/^cycle alliance branch$/i, null],
  [/^(This|The) unit is free to use\.$/, null],
  [/^N\/A$/, null],
  [/^Yes, a key is needed to enter$/, null],
  [/^MTA station with bathrooms located outside of fare gates/, null],
  [/WTC|Concourse|Level 2|Level 3|Main Level|Cannons Walk|Black Box|Rubenstein|Folk Art/, null], // in names.ts
  [/^Security will grant access/, null],
  [/^The restrooms have a free feminine hygiene/, null],
  [/^Gerritsen beach is confirmed/, null],
  [/^Red Hook Library is in a temporary interim space/, { find: 'In the interim library at 362 Van Brunt St.' }],
  [/^Changing Table outside restroom$/, { find: 'The changing table is outside the bathroom.' }],
  [/^Changing Table inside community room$/, { find: 'The changing table is in the community room.' }],
  [/^Changing Table in Children's room$/, { find: "The changing table is in the children's room." }],
  [
    /^Please note that the ADA lift is out of order/,
    { find: 'The city list says the wheelchair lift is out of order.' },
  ],
  [
    /^A key is required to open the restroom door\.\s+Also there is a changing station in the left/,
    { find: 'The left bathroom has a changing table and is meant for children and families.' },
  ],
  [
    /^Each restroom is accessible by key\./,
    {
      find: "Two are in the hallway: left at the scan station, then straight on. The children's one is in the children's room.",
    },
  ],
  [
    /^Restrooms for adult are in the basement\./,
    { find: "Adults: in the basement. Children: on the 2nd floor, in the children's room, with a key." },
  ],
  [/^Only one restroom is partially ADA compliant\./, { find: 'Only one of the two is partly wheelchair accessible.' }],
  [/^Relocation in progress/, null],
];

const STEP_FREE: Record<string, Place['stepFree']> = {
  'Fully Accessible': 'yes',
  'Partially Accessible': 'partly',
  'Limited Accessibility': 'partly',
  'Not Accessible': 'no',
};

function changingOf(text: string | undefined): Place['changing'] {
  if (!text || /N\/A/.test(text)) return null;
  if (/women's/.test(text)) return 'womens';
  if (/men's/.test(text)) return 'mens';
  if (/all gender/.test(text)) return 'all-gender';
  return text === 'Yes' ? 'yes' : text === 'No' ? 'no' : null;
}

function genderOf(text: string | undefined): Place['gender'] {
  if (!text) return null;
  if (/^Both/.test(text)) return 'both';
  return /All Gender/.test(text) ? 'all-gender' : /W\/M/.test(text) ? 'men-women' : null;
}

const STATUS_NOTES: Record<string, string> = {
  'Not Operational': 'Out of service, says the city list',
  'Closed for Construction': 'Closed for construction',
  Closed: 'Closed, says the city list',
};

/** Holidays that rows name in words. The dates run a year ahead and are worked out again on every build. */
export function holidays(
  today: string,
): Record<'thanksgiving' | 'christmas' | 'newYear', string[]> & { all: string[] } {
  const years = [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1];
  const nth = (year: number, month: number, weekday: number, n: number) => {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return new Date(Date.UTC(year, month - 1, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7))
      .toISOString()
      .slice(0, 10);
  };
  const last = (year: number, month: number, weekday: number) => {
    const end = new Date(Date.UTC(year, month, 0));
    return new Date(end.getTime() - ((end.getUTCDay() - weekday + 7) % 7) * 86_400_000).toISOString().slice(0, 10);
  };
  const until = `${years[1]}${today.slice(4)}`;
  const coming = (list: string[]) => list.filter((d) => d >= today && d <= until).sort();
  const thanksgiving = coming(years.map((y) => nth(y, 11, 4, 4)));
  const christmas = coming(years.map((y) => `${y}-12-25`));
  const newYear = coming(years.map((y) => `${y}-01-01`));
  const all = coming(
    years.flatMap((y) => [
      `${y}-01-01`,
      nth(y, 1, 1, 3),
      nth(y, 2, 1, 3),
      last(y, 5, 1),
      `${y}-06-19`,
      `${y}-07-04`,
      nth(y, 9, 1, 1),
      nth(y, 10, 1, 2),
      `${y}-11-11`,
      nth(y, 11, 4, 4),
      `${y}-12-25`,
    ]),
  );
  return { thanksgiving, christmas, newYear, all };
}

function hoursOf(row: CityRow, today: string, audit: Audit): Draft['hours'] {
  const text = row.hours_of_operation?.trim();
  if (!text) {
    audit.note('city: no hours', row.facility_name);
    return null;
  }
  const parsed = parseHours(text);
  if (!parsed.ok) {
    audit.note('city: hours that are not hours', `${row.facility_name}: ${text} (${parsed.reason})`);
    return null;
  }
  if (parsed.fixed) audit.note('city: hours with a typo', `${row.facility_name} (${parsed.fixed})`);
  const hours = structuredClone(parsed.hours);
  const days = holidays(today);
  if (/Sunday & holidays/i.test(text)) {
    const sunday = (hours.week[0] ?? []) as Span[];
    hours.dates = Object.fromEntries(days.all.map((d) => [d, sunday]));
  }
  if (/except Mondays, Thanksgiving, Christmas, and New Year/i.test(text)) {
    const shut = [...days.thanksgiving, ...days.christmas, ...days.newYear].sort();
    hours.dates = Object.fromEntries(shut.map((d) => [d, []]));
  }
  // A library's table is shown as a table. Everything else keeps the city's own words.
  if (!/\n|\t/.test(text) && text.length < 90) hours.text = text;
  return hours;
}

export async function loadCity(): Promise<{ rows: CityRow[]; updated: string }> {
  const { rows, updated } = await dataset<CityRow>('data.cityofnewyork.us', 'i7jb-7jku');
  const required = ['facility_name', 'location_type', 'status', 'latitude', 'longitude'] as const;
  for (const field of required) {
    const missing = rows.filter((r) => !r[field]).length;
    if (missing > rows.length * 0.03) {
      throw new SourceError(
        `The city's restroom list lost its "${field}" column: ${missing} of ${rows.length} rows lack it.`,
      );
    }
  }
  return { rows, updated };
}

export function cityDrafts(rows: CityRow[], updated: string, today: string, audit: Audit): Draft[] {
  const drafts: Draft[] = [];
  for (const row of rows) {
    const reason = whyNotListed(row);
    if (reason) {
      audit.note(`city: left out, ${reason}`, row.facility_name);
      continue;
    }
    const lat = round5(Number(row.latitude));
    const lon = round5(Number(row.longitude));
    const note = row.additional_notes?.trim();
    const known = note ? NOTES.find(([pattern]) => pattern.test(note)) : undefined;
    if (note && !known) audit.note('city: a note nobody has read yet', `${row.facility_name}: ${note}`);

    const open = row.status === 'Operational';
    const hours = hoursOf(row, today, audit);
    const onlyWhen = /^Only opens/.test(parsedReason(row)) ? parsedReason(row) : undefined;
    const statusNote = onlyWhen ?? (open ? undefined : (STATUS_NOTES[row.status] ?? 'Closed, says the city list'));
    const products =
      /feminine hygiene product dispenser/.test(note ?? '') || /^"?Yes/.test(row.menstrual_friendly ?? '');
    const operator = row.operator?.trim();

    drafts.push({
      keys: [`city:${slug(row.facility_name)}@${lat.toFixed(3)},${lon.toFixed(3)}`],
      raw: row.facility_name,
      ...(row.open === 'Seasonal' && { seasonal: true }),
      name: row.facility_name,
      kind: kindOf(row),
      lat,
      lon,
      ...accessOf(row),
      ...(known?.[1]?.find && { find: known[1].find }),
      status: open && !onlyWhen ? 'open' : 'closed',
      ...(statusNote && { statusNote }),
      hours,
      stepFree: STEP_FREE[row.accessibility ?? ''] ?? null,
      changing: changingOf(row.changing_stations),
      gender: genderOf(row.restroom_type),
      period: products ? true : row.menstrual_friendly === 'No' ? false : null,
      ...(operator && !NOT_AN_OPERATOR.has(operator) && { operator: OPERATORS[operator] ?? operator }),
      ...(row.website?.url && !/new\.mta\.info/.test(row.website.url) && { url: row.website.url }),
      trust: 'official',
      sources: [{ id: 'nyc-restrooms', url: CITY_URL, checked: updated }],
    });
  }
  return drafts;
}

/** The reason a text is on the hand-made list, when that reason also says when the door is open. */
function parsedReason(row: CityRow): string {
  const parsed = row.hours_of_operation ? parseHours(row.hours_of_operation) : null;
  return parsed && !parsed.ok ? parsed.reason : '';
}
