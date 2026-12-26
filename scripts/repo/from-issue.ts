/**
 * Turns an approved data form into a pull request with one small file: `data/spots/<id>.json` for a new place,
 * `data/fixes/<id>.json` for a correction. `docs/DATA.md` describes both.
 *
 * A maintainer has read the form by the time this runs (they put the label on), and reads the file once more in the pull
 * request. What can't be turned into a field with certainty is left out and said so, never guessed.
 *
 *   GITHUB_EVENT_PATH=event.json GH_TOKEN=... node scripts/repo/from-issue.ts
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slug } from '../../src/lib/links.ts';
import type { Place, PlacesFile } from '../../src/lib/types.ts';
import { ADD_FIELDS, FIX_FIELDS, readForm, ticked, whichForm } from './forms.ts';
import { asRobot, codeBlock, gh, git, plain, quote, REPO, summary, textFile } from './github.ts';

export interface Issue {
  number: number;
  body: string | null;
  created_at: string;
  user: { login: string; id: number } | null;
}

export type Result =
  | {
      ok: true;
      /** Path from the root of the repo. */
      file: string;
      data: Record<string, unknown>;
      title: string;
      /** For the reviewer: what to look at twice. */
      notes: string[];
    }
  | { ok: false; why: string; file?: string; data?: Record<string, unknown> };

/** Whether the data scripts can read these hours. They take hours the way people write them, or refuse. */
export type HoursReader = (text: string) => boolean;

const KINDS: Record<string, Place['kind']> = {
  'Park, playground or beach': 'park',
  Library: 'library',
  'Public plaza': 'plaza',
  'Station or terminal': 'transit',
  'Public building, museum or visitor center': 'civic',
  'Mall, market or store': 'store',
  'Unit on the street': 'kiosk',
};

const ACCESS: Record<string, Place['access']> = {
  'Just walk in': 'walk-in',
  'Ask staff, or ask for a key': 'ask',
  'Unlock it with a phone': 'phone',
  'Go through a security check': 'bag-check',
  'Be inside the turnstiles': 'fare',
};

const FACTS: Record<string, Record<string, unknown>> = {
  'Step-free from the street': { stepFree: 'yes' },
  'Changing table': { changing: 'yes' },
  'All-gender restroom': { gender: 'all-gender' },
  'Free pads or tampons': { period: true },
};

/** Two numbers that are a point in the city, in either order: maps disagree about which comes first. */
export function readPin(text: string): { lat: number; lon: number } | null {
  const numbers = [...text.matchAll(/-?\d{2,3}\.\d{2,}/g)].map(([number]) => Number(number));
  const inside = (lat = 0, lon = 0) => lat > 40.47 && lat < 40.93 && lon > -74.27 && lon < -73.68;
  const [a, b] = numbers;
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  if (a === undefined || b === undefined) return null;
  if (inside(a, b)) return { lat: round(a), lon: round(b) };
  return inside(b, a) ? { lat: round(b), lon: round(a) } : null;
}

/** Whole sentences that fit, or whole words when even the first sentence is too long. */
export function shorten(text: string, most: number): string {
  const line = plain(text.replace(/<[^<>]*>/g, ''), 2000);
  if (line.length <= most) return line;
  const start = line.slice(0, most);
  const sentence = Math.max(start.lastIndexOf('. '), start.lastIndexOf('! '), start.lastIndexOf('? '));
  if (sentence > most / 3) return start.slice(0, sentence + 1);
  return start.slice(0, start.lastIndexOf(' ')).replace(/[,;:\s]+$/, '');
}

const linkIn = (text: string) => text.match(/https?:\/\/[^\s<>()"'`]+[^\s<>()"'`.,;:!?]/)?.[0];

function evidence(issue: Issue, proof: string): Record<string, unknown> {
  const url = linkIn(proof);
  const says = shorten(proof, 140);
  const words = says.replace(/\(link\)/g, '').trim();
  return {
    type: url ? 'other' : 'visit',
    ...(url && { url }),
    checked: issue.created_at.slice(0, 10),
    ...(words && { says: words }),
  };
}

function hoursFrom(answer: string, readable: HoursReader): { hours?: string; note?: string } {
  const text = plain(answer.replace(/\s*\n\s*/g, '; '), 300);
  if (!text || /^(not sure|don'?t know|unknown|n\/a|\?)\W*$/i.test(text)) {
    return { note: 'The hours are not known, so the page will say "Hours not published".' };
  }
  if (readable(text)) return { hours: text };
  return { note: `These hours could not be read, so they were left out. Write them in by hand: ${quote(text)}` };
}

function meters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.hypot((b.lon - a.lon) * 84_390, (b.lat - a.lat) * 111_050);
}

function add(issue: Issue, body: string, places: Place[], readable: HoursReader): Result {
  const form = readForm(body, ADD_FIELDS);
  const notes: string[] = [];
  const name = plain(form.name, 80);
  let id = slug(name);
  if (!id) return { ok: false, why: 'The form has no name in it.' };
  if (places.some((place) => place.id === id)) {
    notes.push(`There is already a place called ${quote(name)}: \`${id}\`. Is this another one?`);
    id = `${id}-2`;
  }
  const file = `data/spots/${id}.json`;
  const pin = readPin(form.pin) ?? readPin(form.where);
  const { hours, note } = hoursFrom(form.hours, readable);
  if (note) notes.push(note);
  const find = shorten(form.how, 180);
  if (find !== plain(form.how, 2000)) notes.push('The directions inside were too long and have been shortened.');
  const source = evidence(issue, form.proof);
  if (source.url) {
    notes.push('If the link is the place\'s own page, change `"type": "other"` to `"type": "website"`.');
  }
  // Some people put the pin where the address goes.
  const address = shorten(form.where.replace(/-?\d{2}\.\d{3,}[\s,]*/g, ''), 120).replace(/^[\s,;]+|[\s,;]+$/g, '');
  const data = {
    $schema: '../schema/spot.schema.json',
    name,
    kind: KINDS[form.kind],
    lat: pin?.lat,
    lon: pin?.lon,
    ...(/[a-z]/i.test(address) && { address }),
    ...(find && { find }),
    access: ACCESS[form.access],
    ...(hours && { hours }),
    ...Object.assign({}, ...ticked(form.facts).map((label) => FACTS[label])),
    source,
  };
  if (!pin) {
    return {
      ok: false,
      why: 'The form has no pin. Edit the issue, put the latitude and longitude under "Latitude and longitude", and set the label again.',
      file,
      data,
    };
  }
  if (!data.kind || !data.access) {
    return { ok: false, why: 'The kind of place or the way in is missing from the form.', file, data };
  }
  const near = places
    .filter((place) => place.status !== 'gone' && meters(place, pin) < 60)
    .map((place) => `${quote(place.name)} (\`${place.id}\`)`);
  if (near.length) notes.push(`Within 60 m there is already ${near.join(', ')}. Is it the same bathroom?`);
  if (!ticked(form.free).length) notes.push('The box "Anyone can use it without buying anything" was not ticked.');
  return { ok: true, file, data, title: `Add ${name}`, notes };
}

function fix(issue: Issue, body: string, places: Place[], readable: HoursReader): Result {
  const form = readForm(body, FIX_FIELDS);
  const wanted = plain(form.place_id).toLowerCase();
  const named = slug(plain(form.place));
  const matches = places.filter(({ id }) => id === wanted);
  if (!matches.length) matches.push(...places.filter(({ id, name }) => id === named || slug(name) === named));
  const [place] = matches;
  if (!place || matches.length > 1) {
    return {
      ok: false,
      why: `It is not clear which place this is about: ${quote(form.place)} matches ${matches.length} places. Edit the issue, put the last part of the page's address under "Place ID", and set the label again.`,
    };
  }

  const set: Record<string, unknown> = {};
  let why = '';
  const said = plain(form.correct, 2000);
  const pin = readPin(form.correct);
  switch (form.problem) {
    case 'It is closed for now':
      set.status = 'closed';
      break;
    case 'It is gone for good':
      set.status = 'gone';
      break;
    case 'It needs a purchase, a fee or a ticket':
      set.status = 'gone';
      set.statusNote = 'It is not free to use';
      break;
    case 'The hours are wrong': {
      const { hours } = hoursFrom(form.correct, readable);
      if (hours) set.hours = hours;
      else
        why = said
          ? `The new hours could not be read: ${quote(said)}`
          : 'The form does not say what the right hours are.';
      break;
    }
    case 'The pin is in the wrong spot':
      if (pin) Object.assign(set, pin);
      else why = 'The form does not have the latitude and longitude of the right spot.';
      break;
    case 'How to get in is wrong':
      if (said) set.accessNote = shorten(said, 180);
      else why = 'The form does not say how to get in.';
      break;
    default:
      why = 'Which field to change is for a person to decide.';
  }

  const file = `data/fixes/${place.id}.json`;
  // "closed" alone says too little in a file. Then the answer they picked says it.
  const details = shorten(form.details, 200);
  const reason = details.length < 12 ? [form.problem, details].filter(Boolean).join('. ') : details;
  const data = {
    $schema: '../schema/fix.schema.json',
    reason,
    source: evidence(issue, form.proof || form.details),
    set,
  };
  if (why) return { ok: false, why, file, data };
  const notes: string[] = [];
  if (form.problem === 'How to get in is wrong') notes.push(`Does \`"access": "${place.access}"\` still fit?`);
  if (form.problem === 'It is closed for now') {
    notes.push('If there is an end date, add `"until": "YEAR-MONTH-DAY"`. The fix then ends by itself.');
  }
  if (form.problem === 'It needs a purchase, a fee or a ticket') notes.push('This takes the place off the map.');
  return { ok: true, file, data, title: `Fix ${place.name}`, notes };
}

export function convert(issue: Issue, places: Place[], readable: HoursReader): Result {
  const body = issue.body ?? '';
  const which = whichForm(body);
  if (which === 'add') return add(issue, body, places, readable);
  if (which === 'fix') return fix(issue, body, places, readable);
  return { ok: false, why: 'This issue was not made with one of the two data forms.' };
}

const pretty = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;

/** GitHub's own "new file" page, with the start of the file in it. */
function byHand(result: Extract<Result, { ok: false }>): string {
  if (!result.file) return '';
  const query = new URLSearchParams({ filename: result.file, value: pretty(result.data) });
  return `\n\n[Write the file by hand](https://github.com/${REPO}/new/main?${query}). It opens with what the form says.`;
}

async function main(): Promise<void> {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? 'event.json', 'utf8')) as { issue: Issue };
  const { issue } = event;
  const number = String(issue.number);
  const { places } = JSON.parse(readFileSync('public/data/places.json', 'utf8')) as PlacesFile;
  const { parseHours } = (await import(new URL('../data/lib/hours-text.ts', import.meta.url).href)) as {
    parseHours: (text: string) => { ok: boolean };
  };
  const result = convert(issue, places, (text) => parseHours(text).ok);

  if (!result.ok) {
    summary(`No pull request: ${result.why}`);
    const text = `This one needs a person. ${result.why}${byHand(result)}`;
    gh(['issue', 'comment', number, '--repo', REPO, '--body-file', textFile(text)]);
    gh(['issue', 'edit', number, '--repo', REPO, '--remove-label', 'approved']);
    return;
  }

  const branch = `data/issue-${number}`;
  asRobot();
  git('checkout', '-B', branch);
  mkdirSync(dirname(result.file), { recursive: true });
  if (existsSync(result.file)) {
    // A second correction of the same place builds on the first.
    const old = JSON.parse(readFileSync(result.file, 'utf8')) as { set?: object };
    if (old.set) result.data = { ...old, ...result.data, set: { ...old.set, ...(result.data.set as object) } };
  }
  writeFileSync(result.file, pretty(result.data));
  const check = spawnSync('npm', ['run', '--silent', 'data:check'], { encoding: 'utf8' });
  const passed = check.status === 0;

  const credit =
    issue.user && /^[a-z\d-]+$/i.test(issue.user.login)
      ? `\n\nCo-authored-by: ${issue.user.login} <${issue.user.id}+${issue.user.login}@users.noreply.github.com>`
      : '';
  git('add', '--', result.file);
  git('commit', '--file', textFile(`${result.title}\n\nFrom issue #${number}.${credit}\n`));
  git('push', '--force', 'origin', `HEAD:refs/heads/${branch}`);

  const body = [
    `Closes #${number}. The file was written from the form there.`,
    ...(result.notes.length
      ? [`**Look at these twice**\n\n${result.notes.map((note) => `- ${note}`).join('\n')}`]
      : []),
    passed
      ? 'The data check passed.'
      : `**The data check did not pass.** Edit the file in this branch.\n\n${codeBlock(`${check.stdout}${check.stderr}`, 30)}`,
    'After the merge it takes a few minutes to reach the app.',
  ].join('\n\n');
  const open = JSON.parse(gh(['pr', 'list', '--repo', REPO, '--head', branch, '--state', 'open', '--json', 'url'])) as {
    url: string;
  }[];
  const file = textFile(body);
  let url = open[0]?.url;
  if (url) {
    gh(['pr', 'edit', url, '--body-file', file]);
  } else {
    url = gh([
      ...['pr', 'create', '--repo', REPO, '--base', 'main', '--head', branch],
      ...['--title', result.title, '--body-file', file, '--label', 'data'],
    ]);
    const thanks = `Thank you! This is on its way into the list: ${url}`;
    gh(['issue', 'comment', number, '--repo', REPO, '--body-file', textFile(thanks)]);
  }
  summary(`${result.title}: ${url}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
