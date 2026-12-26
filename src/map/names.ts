import type { LatLon } from '../lib/types.ts';
import { BOROUGHS } from './config.ts';

/**
 * Names we put on the map ourselves. The tiles only know neighborhoods from zoom 14, call some of them by names nobody
 * uses, and can't tell a landmark from a shop. The search box has a better list, so both maps use that one.
 */
export interface Label extends LatLon {
  name: string;
  kind: 'borough' | 'hood' | 'mark' | 'park' | 'river' | 'station' | 'water';
  /** The zoom where it first shows. Lower is more important. */
  from: number;
  /** The way the name runs, for a river. */
  line?: [lon: number, lat: number][];
}

type Row = [name: string, lat: number, lon: number, borough: string, weight: number, ...rest: unknown[]];
/** The part of `public/data/search.json` the map needs. */
export interface SearchFile {
  stations: [id: string, name: string, lines: string, lat: number, lon: number, ...rest: unknown[]][];
  hoods: Row[];
  landmarks: Row[];
}

/** Weight in the search file to the zoom where the name appears. */
const HOODS: Record<number, number> = { 3: 11, 2: 13, 1: 14 };
const MARKS: Record<number, number> = { 9: 14, 8: 15, 7: 16 };
/** Parks and stations have labels of their own. */
const ELSEWHERE = /\b(Park|Station|Terminal|Zoo|Beach|Bridge)$/;

export const boroughs = (): Label[] => BOROUGHS.map((borough) => ({ ...borough, kind: 'borough', from: 8 }));

const BAYS: [name: string, lat: number, lon: number, from: number][] = [
  ['Atlantic Ocean', 40.515, -73.86, 9],
  ['Lower Bay', 40.545, -74.058, 10],
  ['Upper Bay', 40.664, -74.046, 10.5],
  ['Jamaica Bay', 40.6165, -73.838, 10.5],
  ['Raritan Bay', 40.485, -74.19, 10.5],
  ['Long Island Sound', 40.868, -73.742, 10.5],
  ['Newark Bay', 40.673, -74.133, 11.5],
  ['Eastchester Bay', 40.838, -73.8, 12],
  ['Gravesend Bay', 40.5885, -74.0145, 12],
  ['Flushing Bay', 40.7735, -73.8555, 12.5],
];
/** Down the middle of each river, bridge by bridge. */
const RIVERS: [name: string, line: [lon: number, lat: number][]][] = [
  [
    'Hudson River',
    [
      [-74.0255, 40.706],
      [-74.0215, 40.722],
      [-74.018, 40.74],
      [-74.01, 40.761],
      [-73.997, 40.776],
      [-73.984, 40.796],
      [-73.969, 40.817],
      [-73.957, 40.838],
      [-73.953, 40.8515],
      [-73.936, 40.876],
      [-73.922, 40.9],
    ],
  ],
  [
    'East River',
    [
      [-73.9969, 40.7061],
      [-73.9908, 40.7075],
      [-73.9775, 40.7085],
      [-73.9715, 40.7138],
      [-73.9685, 40.723],
      [-73.9685, 40.732],
      [-73.9655, 40.742],
      [-73.9615, 40.7492],
      [-73.958, 40.756],
      [-73.9525, 40.7625],
      [-73.945, 40.7695],
      [-73.94, 40.776],
    ],
  ],
  [
    'East River',
    [
      [-73.868, 40.8],
      [-73.85, 40.8],
      [-73.829, 40.8015],
      [-73.795, 40.804],
    ],
  ],
  [
    'Harlem River',
    [
      [-73.929, 40.802],
      [-73.9325, 40.8075],
      [-73.9341, 40.8141],
      [-73.9331, 40.8197],
      [-73.9337, 40.8281],
      [-73.932, 40.836],
      [-73.9301, 40.8423],
      [-73.9277, 40.8451],
      [-73.9215, 40.854],
      [-73.9148, 40.8628],
      [-73.911, 40.87],
    ],
  ],
];
/** The big waters. The tiles name every cove, but not the East River. */
export const waters = (): Label[] => [
  ...BAYS.map(([name, lat, lon, from]) => ({ name, lat, lon, kind: 'water' as const, from })),
  ...RIVERS.map(([name, line]) => {
    const [lon, lat] = line[line.length >> 1] as [number, number];
    return { name, lat, lon, kind: 'river' as const, from: 11, line };
  }),
];

function rows(kind: Label['kind'], list: Row[], levels: Record<number, number>): Label[] {
  return list.flatMap(([name, lat, lon, , weight]) => {
    const from = levels[weight];
    return from === undefined || ELSEWHERE.test(name) ? [] : [{ name, lat, lon, kind, from }];
  });
}

export const hoodsIn = (file: SearchFile) => rows('hood', file.hoods, HOODS);
export const marksIn = (file: SearchFile) => rows('mark', file.landmarks, MARKS);

/** Stations with several platforms are listed once for each. One sign is enough. */
export function stationsIn(file: SearchFile): Label[] {
  const seen = new Set<string>();
  return file.stations.flatMap(([, name, , lat, lon]) => {
    const key = `${name} ${lat.toFixed(2)} ${lon.toFixed(2)}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ name, lat, lon, kind: 'station' as const, from: 14 }];
  });
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** True, and remembered, when the box doesn't touch any box that was placed before it. */
export function claim(placed: Box[], box: Box): boolean {
  const free = placed.every(
    (other) => box.right < other.left || box.left > other.right || box.bottom < other.top || box.top > other.bottom,
  );
  if (free) placed.push(box);
  return free;
}
