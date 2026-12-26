import { t } from '../i18n/index.ts';
import type { LatLon, Place } from '../lib/types.ts';
import { link } from './router.ts';
import { origin, say } from './store.ts';

export const REPO = 'https://github.com/aramisjlopez/gotta-go-nyc';
export const DATA = 'https://aramisjlopez.github.io/gotta-go-nyc/';

/** Whose work this stands on. The word in front of each line comes from the language files. */
export const CREDITS = {
  map: [
    ['OpenFreeMap', 'https://openfreemap.org'],
    ['OpenMapTiles', 'https://openmaptiles.org'],
    ['© OpenStreetMap contributors (ODbL)', 'https://www.openstreetmap.org/copyright'],
  ],
  libraries: [
    ['New York Public Library', 'https://www.nypl.org/locations'],
    ['Brooklyn Public Library', 'https://www.bklynlibrary.org/locations'],
    ['Queens Public Library', 'https://www.queenslibrary.org/about-us/locations'],
  ],
  landmarks: [['Wikidata', 'https://www.wikidata.org']],
  addresses: [['NYC Planning GeoSearch', 'https://geosearch.planninglabs.nyc']],
  icons: [['Phosphor', 'https://phosphoricons.com']],
  typeface: [['Atkinson Hyperlegible Next, Braille Institute', 'https://www.brailleinstitute.org/freefont/']],
} as const;

export type MapsApp = 'apple' | 'google';

const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

/** The maps app the device came with, and the other one. */
export const mapsApps = (): [MapsApp, MapsApp] => (isApple() ? ['apple', 'google'] : ['google', 'apple']);

export const MAPS_NAMES: Record<MapsApp, string> = { apple: 'Apple Maps', google: 'Google Maps' };

const point = ({ lat, lon }: LatLon) => `${lat.toFixed(6)},${lon.toFixed(6)}`;

/** Walking directions. The start is left to the maps app, unless they chose one here. */
export function directions(place: Place, app: MapsApp = mapsApps()[0]): string {
  const from = origin.value && origin.value.from !== 'phone' ? point(origin.value) : null;
  if (app === 'apple') {
    const start = from ? `saddr=${from}&` : '';
    return `https://maps.apple.com/?${start}daddr=${point(place)}&q=${encodeURIComponent(place.name)}&dirflg=w`;
  }
  const start = from ? `&origin=${from}` : '';
  return `https://www.google.com/maps/dir/?api=1${start}&destination=${point(place)}&travelmode=walking`;
}

export async function share(place: Place): Promise<void> {
  const url = new URL(link({ view: 'place', id: place.id, at: null, map: null }), location.origin).href;
  const text = t().place.shareText(place.name);
  if (navigator.share) {
    // Closing the share sheet rejects too, and needs no comment.
    await navigator.share({ title: place.name, text, url }).catch(() => {});
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    say(t().place.copied);
  } catch {
    prompt(t().place.share, url);
  }
}

const form = (template: string, fields: Record<string, string | null | undefined | false>) => {
  const filled = Object.entries(fields).filter((field): field is [string, string] => Boolean(field[1]));
  return `${REPO}/issues/new?${new URLSearchParams([['template', template], ...filled])}`;
};

/** The project's "closed or wrong" form on GitHub, with the place already filled in. */
export const fixLink = (place: Place) =>
  form('2-closed-or-wrong.yml', { title: `Fix: ${place.name}`, place: place.name, place_id: place.id });

/** The "add a bathroom" form, with whatever they have written so far. */
export const addLink = ({ name, how, pin }: { name: string; how: string; pin: LatLon | null }) =>
  form('1-add-a-bathroom.yml', {
    title: name && `Add: ${name}`,
    name,
    how,
    pin: pin && `${pin.lat.toFixed(5)}, ${pin.lon.toFixed(5)}`,
  });

/** A click the browser should handle itself: new tab, new window, download. */
export function isPlain(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
