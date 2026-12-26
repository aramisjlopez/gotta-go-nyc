import type { LatLon } from '../lib/types.ts';
import type { MapHandle, MapOptions, MapPin, Padding } from './index.ts';

export type UserFix = LatLon & { accuracy?: number; heading?: number };

/** What both maps, the full one and the simple one, can do. `index.ts` decides which one is on screen. */
export type Engine = Omit<MapHandle, 'setMode'>;

export interface EngineOptions extends Omit<MapOptions, 'mode' | 'onStatus'> {
  /** Where to start. */
  view: LatLon & { zoom: number };
}

/** Somewhere the app asked the map to go. */
export type Goal = { type: 'focus'; at: LatLon; zoom?: number } | { type: 'fit'; points: LatLon[] };

/** What a screen reader says when it reaches the map. */
export const LABEL = 'Map of free bathrooms. The list has the same places.';

export const samePadding = (a: Padding, b: Padding) =>
  a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

/** Same pins in the same state: nothing to redraw. */
export function samePins(a: MapPin[], b: MapPin[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((pin, i) => {
    const other = b[i];
    return (
      other !== undefined &&
      pin.id === other.id &&
      pin.state === other.state &&
      pin.lat === other.lat &&
      pin.lon === other.lon &&
      pin.label === other.label
    );
  });
}
