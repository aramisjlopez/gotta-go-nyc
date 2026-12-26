import type { ExpressionSpecification, LayerSpecification, LightSpecification, StyleSpecification } from 'maplibre-gl';
import { GROUP, RISE, TILES } from './config.ts';
import { boroughs, type Label, waters } from './names.ts';
import { type Palette, paletteFor } from './palette.ts';
import { LOOKS, type Look, liftOf } from './pins.ts';

/**
 * The map's look, written from scratch for this app: pale land, white streets, real buildings, dark labels, and nothing
 * that competes with the pins. Layers are listed from the ground up. See docs/MAP.md for how to change it.
 */

/** `full` draws every building, `simple` only the tall ones, `none` keeps the map flat. */
export type Detail = 'full' | 'simple' | 'none';

/** Sources the app fills in while running. */
export const SOURCES = { city: 'city', names: 'names', pins: 'pins', chosen: 'chosen', you: 'you', hint: 'hint' };

type Expr = ExpressionSpecification;
const expr = (value: unknown) => value as Expr;

/**
 * Labels are drawn with the app's own typeface, straight from the page. MapLibre reads the weight from the first name
 * and the letters from the second, and downloads nothing.
 */
const FAMILY = 'Atkinson Hyperlegible Next Variable';
const MEDIUM = ['Map Medium', FAMILY];
const BOLD = ['Map Bold', FAMILY];

const cls = expr(['get', 'class']);
const isIn = (...values: string[]) => expr(['match', cls, values, true, false]);
const LINES = expr(['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]);
const AREAS = expr(['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]);
const isTunnel = expr(['==', ['get', 'brunnel'], 'tunnel']);
const isBridge = expr(['==', ['get', 'brunnel'], 'bridge']);
const all = (...filters: Expr[]) => expr(['all', ...filters]);
const not = (filter: Expr) => expr(['!', filter]);
const zoomed = (...stops: [number, unknown][]) => expr(['interpolate', ['linear'], ['zoom'], ...stops.flat()]);

/** "West 29th Street" as the sign on the corner has it: "W 29th St". */
const SHORT: [string, string][] = [
  [' Street', ' St'],
  [' Avenue', ' Ave'],
  [' Boulevard', ' Blvd'],
  [' Parkway', ' Pkwy'],
  [' Expressway', ' Expy'],
  [' Highway', ' Hwy'],
  [' Place', ' Pl'],
  [' Road', ' Rd'],
  [' Drive', ' Dr'],
  [' Square', ' Sq'],
];
export const shortName = expr([
  'let',
  'name',
  SHORT.reduce<unknown>(
    (name, [long, short]) => ['join', ['split', name, long], short],
    ['to-string', ['get', 'name']],
  ),
  [
    'case',
    ['all', ['==', ['slice', ['var', 'name'], 0, 5], 'West '], ['in', ['slice', ['var', 'name'], 5, 6], '0123456789']],
    ['concat', 'W ', ['slice', ['var', 'name'], 5]],
    ['all', ['==', ['slice', ['var', 'name'], 0, 5], 'East '], ['in', ['slice', ['var', 'name'], 5, 6], '0123456789']],
    ['concat', 'E ', ['slice', ['var', 'name'], 5]],
    ['var', 'name'],
  ],
]);

/**
 * Street widths in pixels. From zoom 15 they follow the real thing (a side street is about 10 meters curb to curb, an
 * avenue about 18), so streets fill the gap between the buildings and leave a sidewalk.
 */
const ROADS = {
  motorway: { 9: 0.9, 11: 1.6, 13: 3.2, 14: 4.6, 15: 8, 16: 14, 18: 52 },
  primary: { 9: 0.4, 11: 0.9, 13: 2.4, 14: 4.2, 15: 8.4, 16: 17, 18: 68 },
  secondary: { 9: 0.2, 11: 0.6, 13: 2.1, 14: 3.7, 15: 7.8, 16: 16, 18: 64 },
  tertiary: { 9: 0, 11: 0.4, 13: 1.5, 14: 2.8, 15: 6.2, 16: 12.4, 18: 50 },
  minor: { 9: 0, 11: 0.2, 13: 1, 14: 2.1, 15: 5, 16: 10.5, 18: 42 },
  service: { 9: 0, 11: 0, 13: 0, 14: 0.9, 15: 2, 16: 4.4, 18: 18 },
} as const;
const STOPS = [9, 11, 13, 14, 15, 16, 18] as const;
const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'busway', 'service'];

/** `edge` is how much wider the outline is than the street, in pixels, per stop. */
function roadWidth(edge?: Record<(typeof STOPS)[number], number>): Expr {
  const at = (stop: (typeof STOPS)[number]) => {
    const plus = edge?.[stop] ?? 0;
    const w = (name: keyof typeof ROADS) => {
      const width = ROADS[name][stop];
      return width ? width + plus : 0;
    };
    return [
      'case',
      ['has', 'ramp'],
      w('tertiary'),
      [
        'match',
        cls,
        ['motorway', 'trunk'],
        w('motorway'),
        'primary',
        w('primary'),
        'secondary',
        w('secondary'),
        'tertiary',
        w('tertiary'),
        'service',
        w('service'),
        w('minor'),
      ],
    ];
  };
  return expr(['interpolate', ['exponential', 1.75], ['zoom'], ...STOPS.flatMap((stop) => [stop, at(stop)])]);
}
const EDGE = { 9: 0, 11: 0.6, 13: 1.1, 14: 1.4, 15: 1.8, 16: 2.2, 18: 3 };
/** Bigger streets over smaller ones where they cross. */
const roadOrder = expr([
  'match',
  cls,
  'service',
  0,
  'minor',
  1,
  'tertiary',
  2,
  'secondary',
  3,
  'primary',
  4,
  ['motorway', 'trunk'],
  5,
  1,
]);

/** Real heights in meters, growing out of the ground as you zoom in. */
const risen = (property: string) =>
  expr([
    'interpolate',
    ['linear'],
    ['zoom'],
    RISE.from,
    0,
    RISE.to,
    ['coalesce', ['get', property], property === 'render_height' ? 8 : 0],
  ]);

/**
 * OpenStreetMap maps the shapes on top of a tower as separate parts. `hide_3d` marks the outline that would otherwise
 * swallow them.
 */
const standing = (detail: Detail) => {
  const solid = expr(['!', ['has', 'hide_3d']]);
  return detail === 'simple' ? all(solid, expr(['>=', ['coalesce', ['get', 'render_height'], 0], 24])) : solid;
};

export const buildingFilter = standing;

/** One kind of name from our own list, from the zoom where it belongs. */
const named = (kind: Label['kind']) =>
  all(expr(['==', ['get', 'kind'], kind]), expr(['>=', ['zoom'], ['get', 'from']]));

const label = (colors: Palette, color: string, halo = 1.5) => ({
  'text-color': color,
  'text-halo-color': colors.halo,
  'text-halo-width': halo,
  'text-halo-blur': 0.4,
});

export function light(colors: Palette): LightSpecification {
  return {
    // Fixed to the ground, so the sunny side of a building stays the sunny side when you turn the map.
    anchor: 'map',
    position: [1.3, 215, 32],
    color: colors.sun,
    intensity: colors.sunIntensity,
    'ambient-color': colors.shade,
    'ambient-intensity': colors.shadeIntensity,
  };
}

const nothing = { type: 'FeatureCollection' as const, features: [] };

export const namesData = (labels: Label[]) => ({
  type: 'FeatureCollection' as const,
  features: labels.map(({ lat, lon, line, ...properties }) => ({
    type: 'Feature' as const,
    properties,
    geometry: line
      ? { type: 'LineString' as const, coordinates: line }
      : { type: 'Point' as const, coordinates: [lon, lat] },
  })),
});

function groundLayers(c: Palette): LayerSpecification[] {
  const city = { source: SOURCES.city };
  return [
    { id: 'land', type: 'background', paint: { 'background-color': c.land } },
    {
      id: 'green',
      type: 'fill',
      ...city,
      'source-layer': 'landcover',
      filter: isIn('grass', 'wood', 'sand', 'wetland'),
      paint: { 'fill-color': expr(['match', cls, 'wood', c.wood, 'sand', c.sand, c.park]) },
    },
    {
      id: 'grounds',
      type: 'fill',
      ...city,
      'source-layer': 'landuse',
      filter: isIn('cemetery', 'pitch', 'track', 'playground', 'stadium', 'zoo'),
      paint: { 'fill-color': expr(['match', cls, 'cemetery', c.cemetery, 'zoo', c.park, c.play]) },
    },
    { id: 'water', type: 'fill', ...city, 'source-layer': 'water', paint: { 'fill-color': c.water } },
    {
      id: 'shore',
      type: 'line',
      ...city,
      'source-layer': 'water',
      minzoom: 12,
      filter: not(isIn('swimming_pool')),
      paint: { 'line-color': c.shore, 'line-width': zoomed([12, 0.5], [16, 1.4]) },
    },
    {
      id: 'surfaces',
      type: 'fill',
      ...city,
      'source-layer': 'transportation',
      minzoom: 12,
      filter: all(AREAS, isIn('pier', 'bridge', 'path'), not(isTunnel)),
      paint: { 'fill-color': expr(['match', cls, 'pier', c.land, 'bridge', c.roadEdge, c.plaza]) },
    },
    {
      id: 'runway',
      type: 'line',
      ...city,
      'source-layer': 'aeroway',
      minzoom: 10,
      filter: LINES,
      layout: { 'line-cap': 'butt' },
      paint: {
        'line-color': c.runway,
        'line-width': expr([
          'interpolate',
          ['exponential', 2],
          ['zoom'],
          10,
          ['match', cls, 'runway', 1, 0.4],
          16,
          ['match', cls, 'runway', 56, 20],
        ]),
      },
    },
    {
      id: 'tunnel',
      type: 'line',
      ...city,
      'source-layer': 'transportation',
      minzoom: 12,
      filter: all(LINES, isTunnel, isIn('motorway', 'trunk', 'primary')),
      paint: { 'line-color': c.tunnel, 'line-width': roadWidth(), 'line-opacity': 0.8 },
    },
    {
      id: 'rail',
      type: 'line',
      ...city,
      'source-layer': 'transportation',
      minzoom: 11,
      filter: all(LINES, isIn('rail', 'transit'), not(expr(['has', 'service']))),
      paint: {
        'line-color': c.rail,
        'line-width': zoomed([11, 0.5], [14, 1], [17, 2.4]),
        'line-opacity': expr(['case', isTunnel, 0.42, 0.95]),
      },
    },
    {
      id: 'path',
      type: 'line',
      ...city,
      'source-layer': 'transportation',
      minzoom: 14,
      filter: all(LINES, isIn('path', 'track'), not(isTunnel), not(expr(['has', 'indoor']))),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.path, 'line-width': zoomed([14, 0.6], [16, 1.8], [18, 5]) },
    },
  ];
}

function roadLayers(c: Palette): LayerSpecification[] {
  const pair = (id: string, filter: Expr, minzoom: number): LayerSpecification[] => [
    {
      id: `${id}-edge`,
      type: 'line',
      source: SOURCES.city,
      'source-layer': 'transportation',
      minzoom: Math.max(minzoom, 11),
      filter,
      layout: { 'line-cap': id === 'road' ? 'round' : 'butt', 'line-join': 'round', 'line-sort-key': roadOrder },
      paint: { 'line-color': c.roadEdge, 'line-width': roadWidth(EDGE) },
    },
    {
      id,
      type: 'line',
      source: SOURCES.city,
      'source-layer': 'transportation',
      minzoom,
      filter,
      layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': roadOrder },
      paint: {
        'line-color': expr(['match', cls, ['motorway', 'trunk', 'primary', 'secondary'], c.roadMain, c.road]),
        'line-width': roadWidth(),
      },
    },
  ];
  const roads = all(LINES, isIn(...ROAD_CLASSES), not(isTunnel));
  return [...pair('road', all(roads, not(isBridge)), 9), ...pair('bridge', all(roads, isBridge), 12)];
}

function buildingLayers(c: Palette, detail: Detail): LayerSpecification[] {
  const shape = { source: SOURCES.city, 'source-layer': 'building' };
  const risesAt = detail === 'none' ? 24 : RISE.from;
  return [
    {
      id: 'footprints',
      type: 'fill',
      ...shape,
      minzoom: 13,
      maxzoom: risesAt,
      paint: { 'fill-color': c.footprint, 'fill-opacity': zoomed([13, 0], [13.5, 1]) },
    },
    {
      id: 'feet',
      type: 'line',
      ...shape,
      minzoom: RISE.from,
      filter: expr(['==', ['coalesce', ['get', 'render_min_height'], 0], 0]),
      layout: { visibility: detail === 'full' ? 'visible' : 'none' },
      paint: {
        'line-color': c.foot,
        'line-width': zoomed([14, 1], [15.5, 5], [18, 16]),
        'line-blur': zoomed([14, 1], [15.5, 5], [18, 16]),
        'line-opacity': zoomed([14, 0], [15.4, 0.55]),
      },
    },
    {
      id: 'accuracy',
      type: 'circle',
      source: SOURCES.you,
      paint: {
        'circle-color': c.you,
        'circle-opacity': 0.12,
        'circle-stroke-color': c.you,
        'circle-stroke-opacity': 0.4,
        'circle-stroke-width': 1,
        'circle-pitch-alignment': 'map',
        'circle-pitch-scale': 'map',
        // `reach` is the circle's size at zoom 0. Doubling with every zoom step keeps it true to the ground.
        'circle-radius': expr([
          'interpolate',
          ['exponential', 2],
          ['zoom'],
          0,
          ['get', 'reach'],
          22,
          ['*', ['get', 'reach'], 2 ** 22],
        ]),
      },
    },
    {
      id: 'buildings',
      type: 'fill-extrusion',
      ...shape,
      minzoom: RISE.from,
      filter: standing(detail),
      layout: { visibility: detail === 'none' ? 'none' : 'visible' },
      paint: {
        'fill-extrusion-color': expr([
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'render_height'], 0],
          8,
          c.building[0],
          70,
          c.building[1],
          260,
          c.building[2],
        ]),
        'fill-extrusion-height': risen('render_height'),
        'fill-extrusion-base': risen('render_min_height'),
        'fill-extrusion-vertical-gradient': true,
        // The dark foot of a wall is in meters, so up close it would grow into soot.
        'fill-extrusion-ambient-occlusion-wall-intensity': zoomed([15, 0.5], [16, 0.38], [17.5, 0.2]),
        'fill-extrusion-ambient-occlusion-wall-radius': zoomed([15.5, 9], [17.5, 4]),
        'fill-extrusion-opacity': 1,
      },
    },
  ];
}

function labelLayers(c: Palette): LayerSpecification[] {
  const city = { source: SOURCES.city };
  const main = isIn('motorway', 'trunk', 'primary', 'secondary');
  return [
    {
      id: 'street-names',
      type: 'symbol',
      ...city,
      'source-layer': 'transportation_name',
      minzoom: 13,
      filter: expr([
        'step',
        ['zoom'],
        main,
        14.4,
        isIn('motorway', 'trunk', 'primary', 'secondary', 'tertiary'),
        15.9,
        isIn('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'),
        16.8,
        isIn('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'),
      ]),
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': zoomed([14, 220], [17, 420]),
        'text-field': shortName,
        'text-font': MEDIUM,
        'text-size': zoomed([13, 10.5], [15, 11.5], [17, 14.5], [19, 17]),
        'text-pitch-alignment': 'viewport',
        'text-rotation-alignment': 'map',
        'text-max-angle': 32,
        'text-padding': 6,
      },
      paint: label(c, c.street, 1.6),
    },
    {
      id: 'river-names',
      type: 'symbol',
      source: SOURCES.names,
      minzoom: 11,
      filter: named('river'),
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 420,
        'text-field': expr(['get', 'name']),
        'text-font': MEDIUM,
        'text-size': zoomed([11, 11.5], [15, 15]),
        'text-letter-spacing': 0.08,
        'text-max-angle': 30,
      },
      paint: { 'text-color': c.waterName, 'text-halo-color': c.water, 'text-halo-width': 1 },
    },
    {
      id: 'water-names',
      type: 'symbol',
      source: SOURCES.names,
      minzoom: 9,
      filter: named('water'),
      layout: {
        'symbol-sort-key': expr(['get', 'from']),
        'text-field': expr(['get', 'name']),
        'text-font': MEDIUM,
        'text-size': zoomed([9, 11.5], [15, 15]),
        'text-max-width': 6,
        'text-letter-spacing': 0.08,
      },
      paint: { 'text-color': c.waterName, 'text-halo-color': c.water, 'text-halo-width': 1 },
    },
    {
      id: 'park-names',
      type: 'symbol',
      ...city,
      'source-layer': 'poi',
      minzoom: 13.5,
      filter: all(
        expr(['==', ['get', 'class'], 'park']),
        expr(['has', 'name']),
        expr(['<=', ['get', 'rank'], ['step', ['zoom'], 1, 14.5, 3, 15.5, 12, 16.5, 100]]),
      ),
      layout: {
        'text-field': expr(['get', 'name']),
        'text-font': MEDIUM,
        'text-size': zoomed([13, 11], [17, 14]),
        'text-max-width': 7,
        'text-padding': 8,
      },
      paint: label(c, c.parkName, 1.4),
    },
    {
      id: 'mark-names',
      type: 'symbol',
      source: SOURCES.names,
      minzoom: 14,
      filter: named('mark'),
      layout: {
        'symbol-sort-key': expr(['get', 'from']),
        'icon-image': 'mark',
        'text-field': expr(['get', 'name']),
        'text-font': MEDIUM,
        'text-size': zoomed([14, 11], [17, 13.5]),
        'text-anchor': 'top',
        'text-offset': [0, 0.45],
        'text-max-width': 7,
        'text-padding': 6,
      },
      paint: label(c, c.landmark, 1.5),
    },
    {
      id: 'hood-names',
      type: 'symbol',
      source: SOURCES.names,
      minzoom: 11,
      maxzoom: 15.9,
      filter: named('hood'),
      layout: {
        'symbol-sort-key': expr(['get', 'from']),
        'text-field': expr(['get', 'name']),
        'text-font': BOLD,
        'text-size': zoomed([11, 11], [13, 12.5], [16, 16]),
        'text-max-width': 7,
        'text-padding': zoomed([11, 6], [14, 14]),
      },
      paint: { ...label(c, c.hood, 1.8), 'text-opacity': zoomed([11, 0], [11.4, 1], [15.3, 1], [15.9, 0]) },
    },
    {
      id: 'town-names',
      type: 'symbol',
      ...city,
      'source-layer': 'place',
      minzoom: 10,
      maxzoom: 14,
      filter: all(isIn('city', 'town'), expr(['!=', ['get', 'name'], 'New York'])),
      layout: {
        'symbol-sort-key': expr(['get', 'rank']),
        'text-field': expr(['get', 'name']),
        'text-font': MEDIUM,
        'text-size': zoomed([10, 11], [14, 13]),
        'text-padding': 12,
      },
      paint: { ...label(c, c.hood, 1.4), 'text-opacity': 0.8 },
    },
    {
      id: 'borough-names',
      type: 'symbol',
      source: SOURCES.names,
      maxzoom: 12.6,
      filter: named('borough'),
      layout: {
        'text-field': expr(['get', 'name']),
        'text-font': BOLD,
        'text-size': zoomed([9, 13.5], [12, 20]),
        'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
        'text-radial-offset': 1.5,
        'text-justify': 'auto',
        'text-padding': 3,
      },
      paint: { ...label(c, c.borough, 1.8), 'text-opacity': zoomed([12.2, 1], [12.6, 0]) },
    },
    {
      id: 'stations',
      type: 'symbol',
      ...city,
      'source-layer': 'poi',
      minzoom: 14,
      filter: all(
        expr(['==', ['get', 'class'], 'railway']),
        expr(['match', ['get', 'subclass'], ['subway', 'station', 'halt', 'tram_stop'], true, false]),
        expr(['<=', ['get', 'rank'], ['step', ['zoom'], 2, 14.8, 5, 15.6, 100]]),
      ),
      layout: {
        'symbol-sort-key': expr(['get', 'rank']),
        'icon-image': 'station',
        'text-field': shortName,
        'text-font': BOLD,
        'text-size': zoomed([14, 11], [17, 13.5]),
        'text-anchor': 'top',
        'text-offset': [0, 0.75],
        'text-max-width': 8,
        'text-optional': true,
        'icon-padding': 2,
        'text-padding': 3,
      },
      paint: label(c, c.station, 1.7),
    },
  ];
}

function appLayers(c: Palette): LayerSpecification[] {
  const dots = (width: number, color: string, id: string): LayerSpecification => ({
    id,
    type: 'line',
    source: SOURCES.hint,
    layout: { 'line-cap': 'round' },
    // Dashes are counted in line widths, so both layers put their dots in the same place.
    paint: { 'line-color': color, 'line-width': width, 'line-dasharray': [0, 11 / width] },
  });
  const single = expr(['!', ['has', 'point_count']]);
  const live = expr(['==', ['get', 'live'], 1]);
  const pin = (id: string, filter: Expr): LayerSpecification => ({
    id,
    type: 'symbol',
    source: SOURCES.pins,
    filter: all(single, filter),
    layout: {
      'icon-image': expr(['concat', 'pin-', ['get', 'state']]),
      'icon-size': zoomed([12, 0.72], [14, 0.86], [15.5, 1]),
      'icon-anchor': 'bottom',
      'icon-offset': expr([
        'match',
        ['get', 'state'],
        ...LOOKS.flatMap((look: Look) => [look, ['literal', [0, liftOf(look)]]]),
        ['literal', [0, 0]],
      ]),
      'icon-overlap': 'always',
      'icon-padding': 0,
      'symbol-z-order': 'viewport-y',
    },
  });
  return [
    dots(7, c.hintEdge, 'hint-edge'),
    dots(4.2, c.hint, 'hint'),
    {
      id: 'spot',
      type: 'circle',
      source: SOURCES.chosen,
      paint: {
        'circle-color': expr(['match', ['get', 'state'], 'closed', c.quiet, c.go]),
        'circle-opacity': 0.4,
        'circle-radius': zoomed([13, 8], [17, 20]),
        'circle-stroke-color': c.ink,
        'circle-stroke-opacity': 0.4,
        'circle-stroke-width': 1,
        'circle-pitch-alignment': 'map',
      },
    },
    pin('pins-quiet', not(live)),
    pin('pins', live),
    {
      id: 'clusters',
      type: 'symbol',
      source: SOURCES.pins,
      filter: expr(['has', 'point_count']),
      layout: {
        'icon-image': expr([
          'concat',
          'cluster-',
          ['step', ['get', 'point_count'], 's', 10, 'm', 50, 'l'],
          ['case', ['>', ['get', 'open'], 0], '-live', ''],
        ]),
        'icon-overlap': 'always',
        'icon-padding': 0,
        'text-field': expr(['to-string', ['get', 'point_count']]),
        'text-font': BOLD,
        'text-size': expr(['step', ['get', 'point_count'], 14, 10, 15, 50, 16]),
        'text-overlap': 'always',
        'text-padding': 0,
      },
      paint: { 'text-color': c.paper },
    },
    {
      id: 'cone',
      type: 'symbol',
      source: SOURCES.you,
      filter: expr(['has', 'heading']),
      layout: {
        'icon-image': 'cone',
        'icon-rotate': expr(['get', 'heading']),
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-overlap': 'always',
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'you',
      type: 'symbol',
      source: SOURCES.you,
      layout: {
        'icon-image': 'you',
        'icon-overlap': 'always',
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'chosen',
      type: 'symbol',
      source: SOURCES.chosen,
      layout: {
        'icon-image': expr(['case', ['==', ['get', 'state'], 'closed'], 'chosen-closed', 'chosen']),
        'icon-anchor': 'bottom',
        'icon-offset': [0, liftOf('chosen')],
        'icon-overlap': 'always',
        'text-field': expr(['get', 'label']),
        'text-font': BOLD,
        'text-size': 16,
        'text-max-width': 9,
        'text-variable-anchor-offset': expr([
          'literal',
          ['left', [1.9, -2.5], 'right', [-1.9, -2.5], 'bottom', [0, -4.6], 'top', [0, 0.7]],
        ]) as never,
        'text-justify': 'auto',
        'text-overlap': 'always',
        'text-optional': true,
        'text-line-height': 1.12,
      },
      paint: label(c, c.halo === '#ffffff' ? c.ink : c.paper, 2.4),
    },
  ];
}

export interface StyleOptions {
  theme: 'light' | 'dark';
  detail: Detail;
}

export function buildStyle({ theme, detail }: StyleOptions): StyleSpecification {
  const c = paletteFor(theme);
  return {
    version: 8,
    name: 'Gotta Go NYC',
    // Changes to colors happen at once: a fade would redraw the whole map a dozen times.
    transition: { duration: 0, delay: 0 },
    light: light(c),
    sources: {
      [SOURCES.city]: { type: 'vector', url: TILES },
      [SOURCES.names]: { type: 'geojson', data: namesData([...boroughs(), ...waters()]) },
      [SOURCES.pins]: {
        type: 'geojson',
        data: nothing,
        cluster: true,
        clusterRadius: GROUP.radius,
        clusterMaxZoom: GROUP.until,
        clusterProperties: { open: ['+', ['get', 'live']] },
      },
      [SOURCES.chosen]: { type: 'geojson', data: nothing },
      [SOURCES.you]: { type: 'geojson', data: nothing },
      [SOURCES.hint]: { type: 'geojson', data: nothing },
    },
    layers: [...groundLayers(c), ...roadLayers(c), ...buildingLayers(c, detail), ...labelLayers(c), ...appLayers(c)],
  };
}
