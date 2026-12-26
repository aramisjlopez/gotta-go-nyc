/** The three files people download: JSON for the app, GeoJSON for maps, CSV for spreadsheets. */
import type { Hours, Place, PlacesFile } from '../../../src/lib/types.ts';
import { weekText } from './hours-text.ts';
import { latest, longDate } from './text.ts';

/** The order fields are written in, so that two builds of the same data are the same file. */
const ORDER: (keyof Place)[] = [
  'id',
  'name',
  'kind',
  'lat',
  'lon',
  'borough',
  'hood',
  'address',
  'find',
  'access',
  'accessNote',
  'status',
  'statusNote',
  'hours',
  'stepFree',
  'changing',
  'gender',
  'period',
  'inspection',
  'subway',
  'operator',
  'url',
  'trust',
  'sources',
  'updated',
];

export const inOrder = (place: Place): Place =>
  Object.fromEntries(
    ORDER.filter((key) => place[key] !== undefined).map((key) => [key, place[key]]),
  ) as unknown as Place;

/** One place per line: a change to one bathroom is a change to one line. */
export function placesJson(file: PlacesFile): string {
  const sources = file.sources.map((s) => `  ${JSON.stringify(s)}`).join(',\n');
  const places = file.places.map((p) => JSON.stringify(inOrder(p))).join(',\n');
  return `{"version":${file.version},"generated":${JSON.stringify(file.generated)},\n"sources":[\n${sources}\n],\n"places":[\n${places}\n]}\n`;
}

export function placesGeoJson(file: PlacesFile): string {
  const features = file.places.map((place) => {
    const { lat, lon, ...properties } = inOrder(place);
    return JSON.stringify({
      type: 'Feature',
      id: place.id,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties,
    });
  });
  return `{"type":"FeatureCollection","features":[\n${features.join(',\n')}\n]}\n`;
}

/** Hours in words, for people reading the spreadsheet. */
export function hoursText(hours: Hours | null): string {
  if (!hours) return '';
  const parts = [weekText(hours.week) + (hours.atLeast ? ', later in the warm months' : '')];
  for (const season of hours.seasons ?? []) {
    parts.push(`${longDate(`2000-${season.from}`)} to ${longDate(`2000-${season.to}`)}: ${weekText(season.week)}`);
  }
  const closed = Object.entries(hours.dates ?? {}).filter(([, spans]) => spans.length === 0);
  if (closed.length > 0) parts.push(`Closed ${closed.map(([day]) => day).join(', ')}`);
  return parts.join('. ');
}

const COLUMNS: [string, (place: Place) => string | number | boolean | null | undefined][] = [
  ['id', (p) => p.id],
  ['name', (p) => p.name],
  ['kind', (p) => p.kind],
  ['borough', (p) => p.borough],
  ['neighborhood', (p) => p.hood],
  ['address', (p) => p.address],
  ['find', (p) => p.find],
  ['latitude', (p) => p.lat],
  ['longitude', (p) => p.lon],
  ['access', (p) => p.access],
  ['access_note', (p) => p.accessNote],
  ['status', (p) => p.status],
  ['status_note', (p) => p.statusNote],
  ['hours', (p) => hoursText(p.hours)],
  ['step_free', (p) => p.stepFree],
  ['changing_table', (p) => p.changing],
  ['rooms', (p) => p.gender],
  ['free_period_products', (p) => p.period],
  ['last_inspection', (p) => p.inspection?.date],
  ['inspection_passed', (p) => p.inspection?.pass],
  ['subway', (p) => p.subway?.map((s) => `${s.name} (${s.lines.join(' ')}) ${s.walk} m`).join('; ')],
  ['operator', (p) => p.operator],
  ['website', (p) => p.url],
  ['trust', (p) => p.trust],
  ['sources', (p) => p.sources.map((s) => s.id).join('; ')],
  ['checked', (p) => latest(p.sources.map((s) => s.checked))],
  ['updated', (p) => p.updated],
];

export function placesCsv(file: PlacesFile): string {
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = file.places.map((place) => COLUMNS.map(([, read]) => cell(read(place))).join(','));
  return `${COLUMNS.map(([name]) => name).join(',')}\n${rows.join('\n')}\n`;
}
