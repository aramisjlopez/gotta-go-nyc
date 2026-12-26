/**
 * The shapes everything else is built on.
 *
 * `public/data/places.json` is a `PlacesFile`. The data scripts write it, the app reads it, and the open data
 * feed publishes it, so a change here is a change to a public format: add fields freely, rename them never.
 */

export type Borough = 'Manhattan' | 'Brooklyn' | 'Queens' | 'Bronx' | 'Staten Island';

/** What sort of place the restroom is in. Drives the icon and the "kind of place" filter. */
export type PlaceKind =
  | 'park' // parks, playgrounds, beaches, recreation centers
  | 'library'
  | 'plaza' // public plazas and privately owned public spaces
  | 'transit' // stations, bus and ferry terminals
  | 'civic' // city halls, courthouses, free museums, visitor centers
  | 'store' // malls, markets and stores whose restroom is open to anyone
  | 'kiosk'; // free-standing units on the street

/** What you have to do to get in. Nothing in this list costs money, except that `fare` needs a ride you are already on. */
export type Access =
  | 'walk-in'
  | 'ask' // ask staff, or ask for a key
  | 'phone' // the door unlocks with a phone
  | 'bag-check' // security screening at the entrance
  | 'fare'; // inside the turnstiles

export type Status =
  | 'open' // working: `hours` decides
  | 'closed' // shut for repairs, construction or longer
  | 'winter' // shut until spring
  | 'gone'; // no longer exists; kept so old links can say so

/** Special times inside a `Span`, worked out per day from the sun. */
export const DUSK = -1;
export const DAWN = -2;

/**
 * Minutes after midnight, New York time. A close past 1440 runs into the next day: `[360, 1500]` is 6 AM to 1 AM.
 * Either end can be `DAWN` or `DUSK`.
 */
export type Span = [open: number, close: number];

/** `[]` means closed all day. `null` means nobody has published it. */
export type Day = Span[] | null;

/** Sunday first, like `Date.getDay()`. */
export type Week = [Day, Day, Day, Day, Day, Day, Day];

export interface Season {
  /** `MM-DD`, inclusive. `from` may be later in the year than `to`; the season then runs over New Year. */
  from: string;
  to: string;
  week: Week;
}

export interface Hours {
  week: Week;
  seasons?: Season[];
  /** The source promises at least this closing time and stays open later in the warm months. */
  atLeast?: boolean;
  /** Dated exceptions, `YYYY-MM-DD`: holidays, early closings. `[]` means closed that day. */
  dates?: Record<string, Span[]>;
  /** What the source actually said, shown in the details. */
  text?: string;
}

export type SourceId =
  | 'nyc-restrooms' // NYC Open Data, Public Restrooms
  | 'nyc-parks' // NYC Open Data, Parks Inspection Program and Parks structures
  | 'nypl'
  | 'bpl'
  | 'qpl'
  | 'mta'
  | 'osm' // OpenStreetMap
  | 'venue' // the place's own website
  | 'community'; // added or corrected in data/ by a contributor

export interface Source {
  id: SourceId;
  url?: string;
  /** `YYYY-MM-DD`: the last day this source said so. */
  checked: string;
}

export interface Place {
  /** Stable for the life of the place. Used in links, so it never changes when a name or a pin is corrected. */
  id: string;
  name: string;
  kind: PlaceKind;
  lat: number;
  lon: number;
  borough: Borough;
  /** Neighborhood, as New Yorkers would say it. */
  hood: string;
  address?: string;
  /** Where it is once you are there: "Behind the playground, on the 72nd St side". */
  find?: string;

  access: Access;
  accessNote?: string;

  status: Status;
  /** Plain words for the details: "Closed for repairs". */
  statusNote?: string;
  hours: Hours | null;

  stepFree: 'yes' | 'partly' | 'no' | null;
  /** Changing table: which room it is in, `yes` for every room, `null` for not known. */
  changing: 'yes' | 'womens' | 'mens' | 'all-gender' | 'no' | null;
  gender: 'all-gender' | 'men-women' | 'both' | null;
  /** Free menstrual products. */
  period: boolean | null;

  /** The latest city inspection of this restroom, when there is one. */
  inspection?: { date: string; pass: boolean };
  /** The nearest subway stations, closest first. `walk` is in meters. */
  subway?: { name: string; lines: string[]; walk: number }[];

  operator?: string;
  url?: string;
  /** `official`: a city or agency list. `verified`: the venue's own site says so. `community`: neighbors say so. */
  trust: 'official' | 'verified' | 'community';
  sources: Source[];
  /** `YYYY-MM-DD`: the last time anything above changed. */
  updated: string;
}

export interface PlacesFile {
  version: 1;
  /** ISO time the file was built. */
  generated: string;
  sources: { id: SourceId; name: string; url: string; updated: string; license: string }[];
  places: Place[];
}

export interface LatLon {
  lat: number;
  lon: number;
}

/** The answer to "can I use it right now?" */
export interface OpenNow {
  state:
    | 'open'
    | 'closing' // open, but shuts within 30 minutes
    | 'maybe' // past the promised closing time of a place that stays open later in season
    | 'closed'
    | 'unknown';
  /** Epoch milliseconds. */
  closesAt?: number;
  opensAt?: number;
  /** Open around the clock. */
  allDay?: boolean;
  /** Why it is shut. */
  why?: 'hours' | 'holiday' | 'repairs' | 'winter' | 'gone';
}

export interface Walk {
  /** Estimated walking distance, not a straight line. */
  meters: number;
  minutes: number;
  /** Compass bearing from the person to the place, degrees clockwise from north. */
  bearing: number;
  /** True when a river is in the way and the real walk is much longer than it looks. */
  acrossWater: boolean;
}

export interface Ranked {
  place: Place;
  open: OpenNow;
  walk: Walk;
}

export interface Filters {
  openNow: boolean;
  stepFree: boolean;
  changing: boolean;
  allGender: boolean;
  period: boolean;
  /** `null` shows every kind. */
  kinds: PlaceKind[] | null;
  /** Also show restrooms inside the turnstiles. */
  insideFare: boolean;
}

export const NO_FILTERS: Filters = {
  openNow: false,
  stepFree: false,
  changing: false,
  allGender: false,
  period: false,
  kinds: null,
  insideFare: false,
};

export interface SearchHit {
  id: string;
  type: 'station' | 'neighborhood' | 'landmark' | 'zip' | 'place' | 'address';
  label: string;
  /** Second line: the borough, the subway lines, the street. */
  detail?: string;
  lat: number;
  lon: number;
}

/** What people reported in the last day or two, by place id. */
export interface ReportSummary {
  open: number;
  closed: number;
  dirty: number;
  wrong: number;
  /** ISO time of the newest report. */
  last: string;
}

export type ReportKind = 'open' | 'closed' | 'dirty' | 'wrong';
