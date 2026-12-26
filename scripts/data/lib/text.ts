/** Turning the way a database writes things into the way a New Yorker would. */

export function slug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

const LONG_FORMS: [RegExp, string][] = [
  [/\bPlgds?\b\.?/gi, 'Playground'],
  [/\bPlygrnd\b\.?/gi, 'Playground'],
  [/\bPk\b\.?/g, 'Park'],
  [/\bRec\b\.? (?=Center|Area)/gi, 'Recreation '],
  [/\bBch\b\.?/gi, 'Beach'],
  [/\bCtr\b\.?/gi, 'Center'],
  [/\bGdn\b\.?/gi, 'Garden'],
  [/\bPlygd\b\.?/gi, 'Playground'],
  [/\bSt\.? ?(?=(Nicholas|James|Mary|Albans|George|Agnes|John|Andrew|Catherine|Michael|Vartan)\b)/g, 'St. '],
  [/ And /g, ' and '],
  // The Parks Department writes some numbers twice: "Playground Sixty Two LXII".
  [/(?<=^Playground .*) [CLXVI]{3,}$/, ''],
  [/ (Public )?Restrooms?$/i, ''],
  [/ (Public )?Restroom\(s\)$/i, ''],
];

/** A place name without abbreviations, doubled words, library initials or the word "restroom". */
export function tidyName(raw: string): string {
  let name = collapse(raw).replace(/,? \(?(NYPL|QPL|BPL)\)?$/, '');
  for (const [pattern, replacement] of LONG_FORMS) name = name.replace(pattern, replacement);
  // "Playground Playground"
  name = name.replace(/\b(\w{4,}) \1\b/gi, '$1');
  if (name === name.toUpperCase() && /[A-Z]{4}/.test(name)) name = titleCase(name);
  return collapse(name);
}

export function titleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[\s\-/(])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\b(Of|The|And|At|In|To|Between|Near)\b/g, (word, _w, at: number) =>
      at === 0 ? word : word.toLowerCase(),
    );
}

/** "E. 101st St. bet. 2nd Ave. and 3rd Ave." becomes "E 101st St between 2nd Ave and 3rd Ave". */
export function tidyAddress(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  // Notes to gardeners: "BF's S/o Treeline (Zone 1), N/o Path".
  if (
    /\b[NSEW]\/[osOB]\b|Btwn|Complex|Ballfields|Independence A$|\((?:[nsew]{1,2}|Zone)|\bZone\b|\+|\bFr \d|Lawn|Upp\b/.test(
      raw,
    )
  )
    return undefined;
  const text = collapse(raw)
    .replace(/\*$/, '')
    .replace(/,\s*(?:Manhattan|New York|Brooklyn|Queens|(?:The )?Bronx|Staten Island)?,?\s*\d{5},?\s*NY$/i, '')
    .replace(/ ?& ?/g, ' and ')
    .replace(/ (To|From|And|At|Near|Along|Of) /g, (word) => word.toLowerCase())
    .replace(/ (To|From|And|At|Near|Along|Of) /g, (word) => word.toLowerCase())
    .replace(/\bAv(?:e|enue)? of (?:the )?Americas\b/gi, '6th Ave')
    .replace(/,? ?\bbet(?:w|ween)?\.? /gi, ' between ')
    .replace(/\bb\/w /gi, 'between ')
    .replace(/\bStreets\b/g, 'Sts')
    .replace(/\bStreet\b/gi, 'St')
    .replace(/\bAvenues\b/g, 'Aves')
    .replace(/\bAv\b/g, 'Ave')
    .replace(/\bAvenue\b(?! (?:of|[A-Z]\b))/gi, 'Ave')
    .replace(/\bBoulevard\b/gi, 'Blvd')
    .replace(/\bParkway\b/gi, 'Pkwy')
    .replace(/\bRoad\b/gi, 'Rd')
    .replace(/\bPlace\b(?!s)/g, 'Pl')
    .replace(/\bDrive\b/g, 'Dr')
    .replace(/\bEast (?=\d)/g, 'E ')
    .replace(/\bWest (?=\d)/g, 'W ')
    .replace(/\b(Blvd|St|Ave|Aves|Sts|Rd|Pl|Pkwy|Dr|Ln|Ct|Sq|Ft|Expwy|Tpke|Hwy|E|W|N|S|btw|Bet)\./g, '$1')
    .replace(/\bbtw\b/g, 'between')
    .replace(/\s+,/g, ',')
    .replace(/[.,;\s]+$/, '');
  return text || undefined;
}

/** The letters and digits only, for comparing names. */
export const bare = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bplayground\b|\bpublic restrooms?\b|\brestrooms?\b|\bthe\b|\bpark\b|\blibrary\b/g, '')
    .replace(/[^a-z0-9]/g, '');

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-12-18" becomes "December 18". */
export function longDate(ymd: string): string {
  return `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${Number(ymd.slice(8, 10))}`;
}

/** Days from one `YYYY-MM-DD` to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** New York's date, wherever this runs. */
export function todayInNewYork(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
}

/** The last of some `YYYY-MM-DD` dates. */
export const latest = (days: string[], otherwise = '') => [...days].sort().at(-1) || otherwise;
