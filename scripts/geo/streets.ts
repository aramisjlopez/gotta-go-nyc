/**
 * Builds `public/data/streets.json`: every street, path and footbridge in the city, boiled down to what a phone needs
 * to work out a walking distance by itself.
 *
 *   node scripts/geo/streets.ts
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { StreetsFile } from '../../src/lib/streets.ts';
import { boilDown, SOUTH, type Streets, streets, WEST } from './network.ts';
import { inside, M_LAT, M_LON, type Point, type Ring } from './shapes.ts';

const root = join(import.meta.dirname, '../..');
/** Meters in one step. Finer than anyone can aim. */
const UNIT = 10;
const SOURCE = 'NYC Open Data, NYC Street Centerline (inkn-q76z); paths © OpenStreetMap contributors, ODbL';

/** The other half of `numbers` in `src/lib/streets.ts`. */
export function write(values: Iterable<number>, signed = false): string {
  const letter = (value: number) => String.fromCharCode(value + 35 + (value + 35 >= 92 ? 1 : 0));
  let text = '';
  for (const raw of values) {
    const value = signed ? (raw < 0 ? -2 * raw - 1 : 2 * raw) : raw;
    if (value < 80) text += letter(value);
    else if (value < 990) text += letter(80 + Math.floor((value - 80) / 91)) + letter((value - 80) % 91);
    else {
      const rest = value - 990;
      text += letter(90) + letter(Math.floor(rest / 8281)) + letter(Math.floor(rest / 91) % 91) + letter(rest % 91);
    }
  }
  return text;
}

/** Position along a Hilbert curve: corners that are close on the map come out close in the list. */
function along(x: number, y: number): number {
  let [cx, cy] = [Math.floor(x), Math.floor(y)];
  let sum = 0;
  for (let size = 512; size > 0; size >>= 1) {
    const rx = cx & size ? 1 : 0;
    const ry = cy & size ? 1 : 0;
    sum += size * size * ((3 * rx) ^ ry);
    if (!ry) {
      if (rx) [cx, cy] = [1023 - cx, 1023 - cy];
      [cx, cy] = [cy, cx];
    }
  }
  return sum;
}

/** Meters of open water in a row that make a bridge. Less is a shore path drawn a little off. */
const OPEN = 60;

function crosses(line: number[], isLand: (point: Point) => boolean): boolean {
  const [ax, ay, bx, by] = [line[0], line[1], line.at(-2), line.at(-1)] as [number, number, number, number];
  const length = Math.hypot(bx - ax, by - ay);
  const wet = (t: number) => !isLand([(ax + (bx - ax) * t) / M_LON + WEST, (ay + (by - ay) * t) / M_LAT + SOUTH]);
  // A quick look first: nearly every street is dry.
  const glances = Math.ceil(length / OPEN);
  let any = false;
  for (let i = 1; i < glances && !any; i++) any = wet(i / glances);
  if (!any) return false;
  const steps = Math.ceil(length / 10);
  let run = 0;
  for (let i = 1; i < steps; i++) {
    run = wet(i / steps) ? run + length / steps : 0;
    if (run >= OPEN) return true;
  }
  return false;
}

export function pack(net: Streets, isLand: (point: Point) => boolean, unit = UNIT): StreetsFile {
  const order = net.x
    .map((x, i) => ({ i, at: along(x / 60, (net.y[i] as number) / 60) }))
    .sort((p, q) => p.at - q.at)
    .map(({ i }) => i);
  const rank = new Uint32Array(order.length);
  order.forEach((corner, i) => {
    rank[corner] = i;
  });
  const steps = (values: number[]) => {
    let last = 0;
    return order.map((corner) => {
      const at = Math.round((values[corner] as number) / unit);
      const step = at - last;
      last = at;
      return step;
    });
  };
  const x = steps(net.x);
  const y = steps(net.y);
  const place = (list: number[]) => {
    let sum = 0;
    return list.map((step) => {
      sum += step * unit;
      return sum;
    });
  };
  const [px, py] = [place(x), place(y)];

  const earlier: { back: number; meters: number; water: boolean; above: boolean }[][] = order.map(() => []);
  for (const { a, b, meters, line, above } of net.stretches) {
    const [low, high] = [rank[a] as number, rank[b] as number].sort((p, q) => p - q) as [number, number];
    earlier[high]?.push({ back: high - low, meters, water: crosses(line, isLand), above });
  }
  const links: number[] = [];
  const extra: number[] = [];
  const [water, decks]: [number[], number[]] = [[], []];
  earlier.forEach((list, corner) => {
    for (const { back, meters, water: wet, above } of list.sort((p, q) => p.back - q.back)) {
      links.push(back);
      const other = corner - back;
      const straight = Math.hypot(
        (px[corner] as number) - (px[other] as number),
        (py[corner] as number) - (py[other] as number),
      );
      if (wet) water.push(extra.length);
      if (above) decks.push(extra.length);
      extra.push(Math.max(0, Math.round((meters - straight) / unit)));
    }
    links.push(0);
  });
  const gaps = (list: number[]) => list.map((at, i) => at - (list[i - 1] ?? -1) - 1);
  return {
    version: 1,
    source: SOURCE,
    west: WEST,
    south: SOUTH,
    unit,
    corners: order.length,
    x: write(x, true),
    y: write(y, true),
    links: write(links),
    extra: write(extra),
    water: write(gaps(water)),
    above: write(gaps(decks)),
  };
}

if (import.meta.main) {
  const { land } = JSON.parse(await readFile(join(root, 'public/data/land.json'), 'utf8')) as {
    land: { rings: number[][] }[];
  };
  const shores = land.flatMap(({ rings }) =>
    rings.map((flat) => {
      const ring: Ring = [];
      for (let i = 0; i < flat.length; i += 2) ring.push([flat[i] as number, flat[i + 1] as number]);
      ring.push(ring[0] as Point);
      const lons = ring.map(([lon]) => lon);
      const lats = ring.map(([, lat]) => lat);
      return { ring, box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] as const };
    }),
  );
  const isLand = (point: Point) =>
    shores.some(
      ({ ring, box: [w, s, e, n] }) =>
        point[0] >= w && point[0] <= e && point[1] >= s && point[1] <= n && inside(ring, point),
    );
  const file = pack(boilDown(await streets()), isLand);
  const text = JSON.stringify(file);
  await writeFile(join(root, 'public/data/streets.json'), text);
  const part = (key: 'x' | 'y' | 'links' | 'extra' | 'water' | 'above') =>
    `${key} ${(gzipSync(file[key], { level: 9 }).length / 1024).toFixed(1)}`;
  console.log(
    `streets.json: ${file.corners} corners, ${file.extra.length} links, ${(gzipSync(text, { level: 9 }).length / 1024).toFixed(1)} KB gzip (${(['x', 'y', 'links', 'extra', 'water', 'above'] as const).map(part).join(', ')})`,
  );
}
