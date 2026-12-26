/** Everything about the map you may want to change without reading the rest. Colors are in `palette.ts`. */

/**
 * Where the streets come from: OpenFreeMap, free and without a key. Any source with the OpenMapTiles layers works.
 * This is the TileJSON, not a tile path: tile paths carry a date and stop working after a few weeks.
 */
export const TILES = 'https://tiles.openfreemap.org/planet';

/** The credit the data asks for. Shown on the map at all times. */
export const CREDITS = [
  { name: 'OpenFreeMap', url: 'https://openfreemap.org' },
  { name: 'OpenMapTiles', url: 'https://openmaptiles.org' },
  { name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
];

/** The middle of the map can't leave the city. The edges can, so the shore is never stuck to the side of the screen. */
export const CITY = { west: -74.27, south: 40.48, east: -73.68, north: 40.93 };

export const ZOOM = {
  min: 8.8,
  max: 19,
  /** First view: Midtown and its neighbors, still on the light tiles. */
  start: 12.9,
  /** How close `focus` goes when nobody says. */
  focus: 16,
  /** `fit` stops here, so that the streets and the other places around stay in view. */
  fit: 16.2,
  /** Only for places so close together that their pins would cover each other. */
  near: 17.5,
};

export const START = { lat: 40.7527, lon: -73.9822 };

/** Degrees from straight down, and the zoom levels between which the map leans over. */
export const TILT = { from: 13.2, to: 16.2, degrees: 50, max: 62 };

/** Buildings rise between these zooms. Below the first one the tiles don't carry heights. */
export const RISE = { from: 14, to: 15.4 };

/** Pins closer together than `radius` pixels become one with a number, up to this zoom. */
export const GROUP = { radius: 46, until: 13 };

/** How big a finger is. */
export const TAP = 48;

/** Milliseconds. */
export const FLIGHT = { near: 520, far: 1300, zoom: 220, padding: 260 };

/** Give up waiting for the full map after this long and settle for the simple one. It keeps trying in the background. */
export const PATIENCE = 7000;

/** The five names you see from far out. The tiles only have them from zoom 11, and the simple map has no tiles. */
export const BOROUGHS = [
  { name: 'Manhattan', lat: 40.7794, lon: -73.9659 },
  { name: 'Brooklyn', lat: 40.6446, lon: -73.9475 },
  { name: 'Queens', lat: 40.7135, lon: -73.8076 },
  { name: 'The Bronx', lat: 40.8518, lon: -73.8716 },
  { name: 'Staten Island', lat: 40.5795, lon: -74.1502 },
];
