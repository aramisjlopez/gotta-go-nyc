/**
 * Once a day: takes what people sent from the app and puts it in one issue for the maintainers.
 *
 * Nothing becomes public by itself. A suggestion is a hint that someone has to check, and the links here open our forms
 * with the details filled in, so checking one ends in a click.
 *
 *   DIGEST_TOKEN=... GH_TOKEN=... node scripts/repo/digest.ts
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Place, PlacesFile } from '../../src/lib/types.ts';
import type { Digest } from '../../workers/reports/src/store.ts';
import { plain, quote, summary, tellMaintainers } from './github.ts';

const SITE = process.env.SITE ?? 'https://gottagonyc.pages.dev';
const FORMS = 'https://github.com/aramisjlopez/gotta-go-nyc/issues/new';

const form = (template: string, fields: Record<string, string>) =>
  `${FORMS}?${new URLSearchParams({ template, ...fields })}`;
const people = (count: number) => (count === 1 ? '1 person' : `${count} people`);

/** The issue, or `null` when there is nothing to say. */
export function write(digest: Digest, places: Pick<Place, 'id' | 'name'>[]): string | null {
  const names = new Map(places.map(({ id, name }) => [id, name]));
  const reports = digest.places
    // The storage only takes ids we know, but a place may have left the list since.
    .filter(({ place }) => names.has(place))
    .sort((a, b) => b.people - a.people)
    .map(({ place, kind, people: count, days, last }) => {
      const name = names.get(place) ?? place;
      const fix = form('2-closed-or-wrong.yml', { title: `Fix: ${name}`, place: name, place_id: place });
      const often = days > 1 ? `${people(count)} on ${days} days` : people(count);
      return `- [ ] **${quote(name)}** ${kind}: ${often}, the last on ${last}. [Page](${SITE}/place/${place}/) · [Open a fix](${fix})`;
    });
  const suggestions = digest.suggestions.map(({ name, how, lat, lon, day }) => {
    const pin = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    const map = `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=19/${lat.toFixed(5)}/${lon.toFixed(5)}`;
    const add = form('1-add-a-bathroom.yml', {
      title: `Add: ${plain(name, 80)}`,
      name: plain(name, 80),
      how: plain(how),
      pin,
    });
    return `- [ ] ${quote(name, 80)}, sent ${day}\n      ${quote(how)}\n      [On the map](${map}) · [Open the form with this filled in](${add})`;
  });
  if (!reports.length && !suggestions.length) return null;
  return [
    'Sent from the app, without an account. **Nothing here has been checked.** Look each one up before you act on it.',
    ...(reports.length ? ['## Closed or wrong', reports.join('\n')] : []),
    ...(suggestions.length ? ['## New places', suggestions.join('\n')] : []),
    'Done with the list? Close this issue. Tomorrow starts a new one.',
  ].join('\n\n');
}

async function main(): Promise<void> {
  const token = process.env.DIGEST_TOKEN;
  if (!token) {
    summary('There is no `DIGEST_TOKEN` here, so there is nothing to collect. That is fine. See docs/HOSTING.md.');
    return;
  }
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const response = await fetch(`${SITE}/api/digest`, { headers, signal: AbortSignal.timeout(20_000) });
  if (response.status === 501 || response.status === 404) {
    summary('The site has no reports storage, so there is nothing to collect.');
    return;
  }
  if (!response.ok) throw new Error(`/api/digest answered ${response.status}. 401 means that the two tokens differ.`);
  const digest = (await response.json()) as Digest;

  const file = new URL('../../public/data/places.json', import.meta.url);
  const body = write(digest, (JSON.parse(readFileSync(file, 'utf8')) as PlacesFile).places);
  if (body) {
    summary(tellMaintainers('digest', 'What people told us in the app', body));
  } else {
    summary('Nothing new.');
  }
  // Only now, so that nothing is lost when the issue could not be written.
  const done = await fetch(`${SITE}/api/digest`, { method: 'POST', headers, body: JSON.stringify(digest) });
  if (!done.ok) throw new Error(`Could not mark these as sent (${done.status}). They will come again tomorrow.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
