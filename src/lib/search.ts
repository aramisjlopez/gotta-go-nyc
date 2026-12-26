import type { LatLon, Place, SearchHit } from './types.ts';

/**
 * The search box: stations, neighborhoods, landmarks and ZIP codes from `public/data/search.json` (built by
 * `scripts/geo/search.ts`), the bathrooms the app has already loaded, and street addresses from the city's own address
 * search. Only the addresses need a connection.
 */

type Row = [name: string, lat: number, lon: number, borough: string, weight: number, nicknames: string];
export interface SearchFile {
  stations: [id: string, name: string, lines: string, lat: number, lon: number, borough: string, other: string][];
  hoods: Row[];
  landmarks: Row[];
  zips: [zip: string, lat: number, lon: number, borough: string][];
}

/** Words that mean the same thing. A typed word matches any spelling in the group. */
const SAME = [
  ['st', 'street', 'saint', 'str'],
  ['av', 'ave', 'avenue'],
  ['sq', 'square'],
  ['blvd', 'boulevard', 'blv'],
  ['pkwy', 'parkway', 'pky', 'pwy'],
  ['pl', 'place'],
  ['plz', 'plaza', 'plza'],
  ['rd', 'road'],
  ['dr', 'drive'],
  ['hts', 'heights', 'hgts', 'hghts'],
  ['ctr', 'center', 'centre', 'cntr'],
  ['jct', 'junction'],
  ['ft', 'fort'],
  ['mt', 'mount'],
  ['pk', 'park'],
  ['term', 'terminal'],
  ['univ', 'university', 'uni'],
  ['hosp', 'hospital'],
  ['mus', 'museum'],
  ['lib', 'library'],
  ['bch', 'beach'],
  ['isl', 'island'],
  ['wash', 'washington'],
  ['lex', 'lexington'],
  ['met', 'metropolitan'],
  ['theater', 'theatre'],
  ['brooklyn', 'bk', 'bklyn', 'bkln'],
  ['manhattan', 'mn', 'manh'],
  ['queens', 'qns'],
  ['bronx', 'bx'],
  ['n', 'north'],
  ['s', 'south'],
  ['e', 'east'],
  ['w', 'west'],
  ['1', 'first'],
  ['2', 'second'],
  ['3', 'third'],
  ['4', 'fourth'],
  ['5', 'fifth'],
  ['6', 'sixth', 'americas'],
  ['7', 'seventh'],
  ['8', 'eighth'],
  ['9', 'ninth'],
  ['10', 'tenth'],
  ['11', 'eleventh'],
  ['12', 'twelfth'],
];
const group = new Map(SAME.flatMap((list) => list.map((word) => [word, list] as const)));

const BOROUGH: Record<string, string> = {
  M: 'Manhattan',
  Bk: 'Brooklyn',
  Q: 'Queens',
  Bx: 'The Bronx',
  SI: 'Staten Island',
};

/** Said, but no help in finding a name. */
const FILLER = new Set(['the', 'of', 'and', 'at', 'in', 'on', 'to', 'near', 'by']);
const STATION_WORDS = new Set(['station', 'subway', 'stop', 'train', 'trains', 'line', 'metro']);
const LINES = new Set('1234567abcdefgjlmnqrswz');
const SIDES = /^(e|w|n|s|east|west|north|south)$/;

/** "14th St-Union Sq." becomes `['14', 'st', 'union', 'sq']`. */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'\u2019.]/g, '')
    .replace(/&/g, ' and ')
    .replace(/(\d)(st|nd|rd|th)\b/g, '$1')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

interface Entry {
  hit: SearchHit;
  /** One list of words per name, the label first, then nicknames. The numbers are places in `vocabulary`. */
  names: number[][];
  /** How much people look for it, 0 to 1. */
  weight: number;
}

/** Every different word in every name, once: a typed word is compared with each of them one time per search. */
const vocabulary: string[] = [];
const numberOf = new Map<string, number>();
let entries: Entry[] = [];
let placeEntries: Entry[] = [];
let loading: Promise<void> | null = null;

function learn(word: string): number {
  let number = numberOf.get(word);
  if (number === undefined) {
    number = vocabulary.push(word) - 1;
    numberOf.set(word, number);
  }
  return number;
}

function entry(hit: SearchHit, weight: number, nicknames = ''): Entry {
  const names = [hit.label, ...nicknames.split('|')];
  // "Times Sq-42 St/Port Authority Bus Terminal" is two names on one sign.
  if (hit.type === 'station' && hit.label.includes('/')) names.push(...hit.label.split('/'));
  const lists = names.map((name) => {
    const list = words(name);
    const useful = list.filter((word) => !FILLER.has(word));
    return (useful.length ? useful : list).slice(0, 30).map(learn);
  });
  return { hit, names: lists.filter((list) => list.length), weight };
}

const slug = (text: string) => words(text).join('-');

/** For tests, and for anyone who already has the file. */
export function setSearchData(file: SearchFile): void {
  const named = (type: 'neighborhood' | 'landmark', [label, lat, lon, borough, , nicknames]: Row, weight: number) =>
    entry(
      {
        id: `${type}-${slug(label)}-${borough.toLowerCase()}`,
        type,
        label,
        detail: BOROUGH[borough] ?? '',
        lat,
        lon,
      },
      weight,
      nicknames,
    );
  entries = [
    ...file.stations.map(([id, label, lines, lat, lon, borough, other]) =>
      entry(
        { id: `station-${id}`, type: 'station', label, detail: `${lines} \u00b7 ${BOROUGH[borough]}`, lat, lon },
        0.45 + Math.min(lines.split(' ').length, 10) / 25,
        other,
      ),
    ),
    ...file.hoods.map((row) => named('neighborhood', row, 0.4 + row[4] / 6)),
    ...file.landmarks.map((row) => named('landmark', row, 0.25 + row[4] / 14)),
    ...file.zips.map(([zip, lat, lon, borough]) =>
      entry({ id: `zip-${zip}`, type: 'zip', label: zip, detail: `ZIP code, ${BOROUGH[borough]}`, lat, lon }, 0.3),
    ),
  ];
}

/** Hand over the bathrooms the app has loaded, so they can be found by name. Their hits carry the place's own id. */
export function setSearchPlaces(places: Place[]): void {
  placeEntries = places
    .filter((place) => place.status !== 'gone')
    .map((place) =>
      entry(
        {
          id: place.id,
          type: 'place',
          label: place.name,
          detail: place.hood && place.hood !== place.borough ? `${place.hood}, ${place.borough}` : place.borough,
          lat: place.lat,
          lon: place.lon,
        },
        0.3,
      ),
    );
}

/** Fetch the list now, so the first letter typed already has an answer. Safe to call twice. */
export function loadSearch(): Promise<void> {
  loading ??= fetch(`${import.meta.env.BASE_URL}data/search.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`search.json: ${response.status}`);
      return response.json() as Promise<SearchFile>;
    })
    .then(setSearchData)
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** How well one typed word fits one written word: 1 is the same word, 0 is not at all. `last`: still being typed. */
function fits(typed: string, written: string, fuzzy: boolean, last: boolean): number {
  if (typed === written) return 1;
  const spellings = group.get(written);
  if (spellings?.includes(typed)) return 0.98;
  const digits = typed.charCodeAt(0) < 58;
  // Half a number is a different number, unless there is more to come: "5 av" is not 53 St.
  if (digits && !last) return 0;
  let best = 0;
  for (const word of spellings ?? [written]) {
    if (word.startsWith(typed)) {
      const share = typed.length / word.length;
      best = Math.max(best, digits ? 0.45 + share * 0.1 : 0.72 + share * 0.2);
    } else if (word.length >= 4 && typed.startsWith(word)) {
      best = Math.max(best, 0.7);
    }
  }
  if (best || digits || !fuzzy || typed.length < 3 || written.charCodeAt(0) < 58) return best;
  if (squeezed(typed, written)) return 0.62;
  const allowed = typed.length < 4 ? 0 : typed.length < 8 ? 1 : 2;
  if (!allowed || written.length < typed.length - allowed) return 0;
  const off = typos(typed, written, allowed);
  if (off > allowed) return 0;
  // A slip on the first letter is rare, so the rest has to be right.
  return (typed[0] === written[0] ? 0.66 : 0.5) - off * 0.06;
}

/** "wburg" for Williamsburg, "gpoint" for Greenpoint: the first letter, then the end of the word. */
function squeezed(typed: string, written: string): boolean {
  if (typed.length < 4 || written.length < typed.length + 2 || typed[0] !== written[0]) return false;
  let at = 1;
  for (let i = 1; i < written.length && at < typed.length; i++) if (written[i] === typed[at]) at++;
  return at === typed.length && written.endsWith(typed.slice(-3));
}

const LONGEST = 38;
const rows = [new Uint8Array(LONGEST + 2), new Uint8Array(LONGEST + 2), new Uint8Array(LONGEST + 2)] as const;

/**
 * Slips between what was typed and the closest beginning of the written word: a wrong, missing, extra or swapped
 * letter counts one each. "wiliamsb" is one slip from "williamsb(urg)".
 */
function typos(typed: string, written: string, limit: number): number {
  const n = Math.min(written.length, LONGEST);
  let [last, row, two] = rows;
  for (let j = 0; j <= n; j++) last[j] = j;
  for (let i = 1; i <= typed.length; i++) {
    row[0] = i;
    let least = i;
    for (let j = 1; j <= n; j++) {
      const same = typed[i - 1] === written[j - 1] ? 0 : 1;
      let d = Math.min((last[j - 1] as number) + same, (last[j] as number) + 1, (row[j - 1] as number) + 1);
      if (i > 1 && j > 1 && typed[i - 1] === written[j - 2] && typed[i - 2] === written[j - 1]) {
        d = Math.min(d, (two[j - 2] as number) + 1);
      }
      row[j] = d;
      if (d < least) least = d;
    }
    if (least > limit) return limit + 1;
    [two, last, row] = [last, row, two];
  }
  let best = limit + 1;
  for (let j = 0; j <= n; j++) best = Math.min(best, last[j] as number);
  return best;
}

/** For one typed word, how well it fits each word in the vocabulary. */
type Fit = Float32Array;
const fitAll = (typed: string, fuzzy: boolean, last: boolean): Fit =>
  Float32Array.from(vocabulary, (written) => fits(typed, written, fuzzy, last));

/** 0 when any typed word has nothing to match; about 1 when the name is exactly what was typed. */
function score(typed: Fit[], name: number[]): number {
  let sum = 0;
  let used = 0;
  let inOrder = 0;
  let previous = -1;
  for (const fit of typed) {
    let best = 0;
    let at = -1;
    for (let i = 0; i < name.length; i++) {
      if (used & (1 << i)) continue;
      const value = (fit[name[i] as number] as number) - (i === previous + 1 ? 0 : 0.001);
      if (value > best) {
        best = value;
        at = i;
      }
    }
    if (at < 0 || best < 0.4) return 0;
    used |= 1 << at;
    if (at === previous + 1) inOrder++;
    previous = at;
    sum += best;
  }
  const covered = typed.length / Math.max(name.length, typed.length);
  const starts = used & 1 ? 0.04 : 0;
  return (sum / typed.length) * 0.8 + covered * 0.12 + (inOrder / typed.length) * 0.04 + starts;
}

/** "unionsq", "timessquare", "eastvillage": the same letters without the space. */
function glued(typed: string, name: number[]): number {
  if (name.length < 2) return 0;
  let forms = [''];
  for (const number of name) {
    const word = vocabulary[number] as string;
    const spellings = group.get(word) ?? [word];
    // Drop the ones that already went wrong, so long names stay cheap.
    forms = forms
      .flatMap((form) => spellings.map((spelling) => form + spelling))
      .filter((form) => (form.length < typed.length ? typed.startsWith(form) : form.startsWith(typed)));
    if (!forms.length) return 0;
  }
  return Math.max(...forms.map((form) => (form.startsWith(typed) ? 0.7 + (typed.length / form.length) * 0.25 : 0)));
}

/** "gct" for Grand Central Terminal. */
function initials(typed: string, name: number[]): number {
  if (name.length < typed.length || typed.length < 3) return 0;
  for (let i = 0; i < typed.length; i++) if (vocabulary[name[i] as number]?.[0] !== typed[i]) return 0;
  return name.length === typed.length ? 0.86 : 0.7;
}

function rate({ names, weight }: Entry, typed: Fit[], joined: string): number {
  let best = 0;
  for (let i = 0; i < names.length; i++) {
    const name = names[i] as number[];
    let value = score(typed, name);
    if (typed.length === 1) {
      if (joined.length >= 5) value = Math.max(value, glued(joined, name));
      value = Math.max(value, initials(joined, name));
    }
    // A nickname is as good as the name when it is all there, but not better than something really called that.
    if (i && value) value -= 0.015 + 0.15 * (1 - Math.min(1, typed.length / name.length));
    if (value > best) best = value;
  }
  return best && best + weight * 0.16;
}

const meters = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 111_050, (a.lon - b.lon) * 84_400);

/** What we can answer without a connection. Empty until `loadSearch` has finished. */
export function searchLocal(query: string, limit = 8, near?: LatLon): SearchHit[] {
  const typed = words(query.replace(/([\s,]+(nyc|ny|usa|new york( city)?))+\s*$/i, ''));
  const asked = typed.filter((word) => !FILLER.has(word));
  const names = asked.filter((word) => !STATION_WORDS.has(word));
  const wantsStation = names.length < asked.length;
  if (!names.length) return [];

  // "L train": the stations on that line, nearest first.
  if (wantsStation && names.length === 1 && LINES.has(names[0] as string)) {
    const line = (names[0] as string).toUpperCase();
    const served = entries.filter(({ hit }) => hit.type === 'station' && hit.detail?.split(' ').includes(line));
    if (near) served.sort((a, b) => meters(near, a.hit) - meters(near, b.hit));
    return served.slice(0, limit).map(({ hit }) => hit);
  }

  const found = new Map<SearchHit, number>();
  for (const fuzzy of [false, true]) {
    // "Penn Station" has the word in its name; "Bedford Av station" does not. Try both readings.
    for (const list of wantsStation ? [names, asked] : [names]) {
      const fit = list.map((word, i) => fitAll(word, fuzzy, i === list.length - 1));
      const joined = list.join('');
      for (const item of entries.concat(placeEntries)) {
        let value = rate(item, fit, joined);
        if (!value) continue;
        if (wantsStation && list === names) value += item.hit.type === 'station' ? 0.1 : -0.25;
        // Near things break ties; they never outrank a better match.
        if (near) value += 0.05 * Math.max(0, 1 - meters(near, item.hit) / 12_000);
        if (value > (found.get(item.hit) ?? 0)) found.set(item.hit, value);
      }
    }
    // Guess at typos only when reading it as written found next to nothing.
    if (found.size >= 3 || [...found.values()].some((value) => value > 0.95)) break;
  }
  // The signs in the station say "86 St", not "East 86 St".
  if (!found.size && names.length > 1 && names.some((word) => SIDES.test(word))) {
    return searchLocal(names.filter((word) => !SIDES.test(word)).join(' '), limit, near);
  }
  const best = [...found].sort(([a, x], [b, y]) => y - x || a.label.localeCompare(b.label, 'en', { numeric: true }));
  const floor = (best[0]?.[1] ?? 0) - 0.42;
  return best
    .filter(([, value]) => value > floor)
    .slice(0, limit)
    .map(([hit]) => hit);
}

const ADDRESSES = 'https://geosearch.planninglabs.nyc/v2/autocomplete';
const STREET_WORD = /^(st|street|av|ave|avenue|rd|road|dr|drive|blvd|pl|place)$/;

/** A house number, then a street: "350 5th Ave", "37-24 24th St". Not "14 st", "10003" or "42 st port authority". */
export function looksLikeAddress(query: string): boolean {
  const [number = '', next = '', ...rest] = query
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .split(/[\s,]+/);
  if (!/^\d+[a-z]?(-\d+)?$/.test(number)) return false;
  // "34 st nicholas av" is a house on St. Nicholas Avenue.
  if (STREET_WORD.test(next)) return next === 'st' && STREET_WORD.test(rest.at(-1) ?? '') && rest.length > 1;
  return next.length >= 2 || (next.length === 1 && rest.length > 0);
}

interface AddressFile {
  features: {
    geometry: { coordinates: [lon: number, lat: number] };
    properties: { id: string; name: string; borough?: string; postalcode?: string };
  }[];
}

/** The city writes in capitals: "350 5 AVENUE". */
const calm = (text: string) =>
  text.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase());

/**
 * Asks the city for addresses. Only the typed words are sent: where the person is stays on the phone, so the nearest
 * of several matches is picked here and not there.
 */
async function searchAddresses(query: string, limit: number, near: LatLon | undefined, signal: AbortSignal) {
  const url = new URL(ADDRESSES);
  url.searchParams.set('text', query);
  url.searchParams.set('size', '20');
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) return [];
  const { features } = (await response.json()) as AddressFile;
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  for (const { geometry, properties } of features) {
    const [lon, lat] = geometry.coordinates;
    // One building can have four entries, one for every way its street is spelled.
    const spot = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (seen.has(spot)) continue;
    seen.add(spot);
    hits.push({
      id: `address-${properties.id}`,
      type: 'address',
      label: calm(properties.name),
      detail: [properties.borough, properties.postalcode].filter(Boolean).join(' '),
      lat,
      lon,
    });
  }
  if (near) {
    // There is a 350 5th Ave in Manhattan and one in Brooklyn. The house number still has to be the one typed.
    const number = `${query
      .trim()
      .split(/[\s,]+/)[0]
      ?.toLowerCase()} `;
    const off = (hit: SearchHit) => (hit.label.toLowerCase().startsWith(number) ? 0 : 1e6) + meters(near, hit);
    hits.sort((a, b) => off(a) - off(b));
  }
  return hits.slice(0, limit);
}

let asking: AbortController | null = null;
let calls = 0;

export interface SearchOptions {
  /** Where the person is, to put the nearer of two equal matches first. It never leaves the phone. */
  near?: LatLon;
  /** Called at once with what is known offline, when street addresses are still being asked for. */
  onLocal?: (hits: SearchHit[]) => void;
}

/**
 * Works without a connection for stations, neighborhoods, landmarks and ZIP codes; street addresses need one.
 * Only the newest call asks the network: an older one still waiting settles for what it knows.
 */
export async function search(query: string, limit = 8, { near, onLocal }: SearchOptions = {}): Promise<SearchHit[]> {
  asking?.abort();
  asking = null;
  const call = ++calls;
  if (!query.trim()) return [];
  try {
    await loadSearch();
  } catch {
    // Offline before the list was ever saved: the places the app has can still be found.
  }
  const local = searchLocal(query, limit, near);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (call !== calls || offline || !looksLikeAddress(query)) return local;

  onLocal?.(local);
  const mine = new AbortController();
  asking = mine;
  const tooLong = setTimeout(() => mine.abort(), 2_500);
  try {
    // Wait for a pause in the typing before asking the city.
    await new Promise<void>((resolve, reject) => {
      const pause = setTimeout(resolve, 220);
      mine.signal.addEventListener('abort', () => {
        clearTimeout(pause);
        reject(mine.signal.reason);
      });
    });
    const addresses = await searchAddresses(query, limit, near, mine.signal);
    return [...addresses, ...local.filter((hit) => hit.type !== 'zip')].slice(0, limit);
  } catch {
    return local;
  } finally {
    clearTimeout(tooLong);
    if (asking === mine) asking = null;
  }
}
