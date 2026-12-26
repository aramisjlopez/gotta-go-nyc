import { downloadJson } from './fetch.ts';
import { type Collection, M_LAT, M_LON } from './shapes.ts';

/**
 * The city's streets as something you can walk through: corners, and the stretches between them. From NYC Open Data's
 * street centerlines (`inkn-q76z`), without highways, ramps, ferry routes and anything else closed to walkers. The
 * footpaths on the bridges are in there, each under its own name.
 */

interface Street {
  rw_type: string;
  nonped: string | null;
  full_street_name: string | null;
  boroughcode: string;
  status: string;
  from_level_code: string;
  to_level_code: string;
}

export interface Stretch {
  a: number;
  b: number;
  /** The corners at both ends and the bends in between, `[x, y, x, y, ...]`. */
  line: number[];
  meters: number;
  name: string | null;
  /** A deck over something: nobody standing below it is on it. */
  above: boolean;
}

export interface Streets {
  /** Meters east and north of the south-west corner of the city. */
  x: number[];
  y: number[];
  stretches: Stretch[];
}

const FIELDS =
  'the_geom,rw_type,nonped,full_street_name,boroughcode,status,trafdir,from_level_code,to_level_code,physicalid';
const SOURCE = `https://data.cityofnewyork.us/resource/inkn-q76z.geojson?$select=${FIELDS}&$limit=200000`;

export const WEST = -74.3;
export const SOUTH = 40.48;
export const project = ([lon, lat]: readonly [number, number]) =>
  [(lon - WEST) * M_LON, (lat - SOUTH) * M_LAT] as const;

/** The city numbers its levels; this is the street's. */
const GROUND = 13;

function walkable({ rw_type, nonped, status }: Street): boolean {
  if (status !== '2' || nonped === 'V') return false; // V: vehicles only
  if (rw_type === '14') return false; // ferry routes
  return rw_type !== '9' || nonped === 'D'; // ramps
}

export function lengthOf(line: number[]): number {
  let meters = 0;
  for (let i = 2; i < line.length; i += 2) {
    meters += Math.hypot(
      (line[i] as number) - (line[i - 2] as number),
      (line[i + 1] as number) - (line[i - 1] as number),
    );
  }
  return meters;
}

const CELL = 150;
const cellOf = (x: number, y: number) => Math.floor(y / CELL) * 1000 + Math.floor(x / CELL);

/** Finds the stretch nearest to a spot. */
export class Finder {
  private readonly cells = new Map<number, number[]>();
  private readonly stretches: Stretch[];

  constructor(stretches: Stretch[], usable: (i: number) => boolean = () => true) {
    this.stretches = stretches;
    for (let i = 0; i < stretches.length; i++) if (usable(i)) this.add(i);
  }

  add(i: number): void {
    const { line } = this.stretches[i] as Stretch;
    const seen = new Set<number>();
    for (let k = 2; k < line.length; k += 2) {
      const [ax, ay, bx, by] = [line[k - 2], line[k - 1], line[k], line[k + 1]] as [number, number, number, number];
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)) || 1;
      for (let s = 0; s <= steps; s++) seen.add(cellOf(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps));
    }
    for (const cell of seen) {
      const list = this.cells.get(cell);
      if (list) list.push(i);
      else this.cells.set(cell, [i]);
    }
  }

  /** `along` is how far down the stretch, from corner `a`, the nearest point lies. */
  nearest(x: number, y: number, within: number, skip: (i: number) => boolean = () => false) {
    let best = { i: -1, off: within, along: 0, x, y };
    for (let ring = 0; (ring - 1) * CELL < best.off; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          for (const i of this.cells.get(cellOf(x + dx * CELL, y + dy * CELL)) ?? []) {
            if (skip(i)) continue;
            const { line } = this.stretches[i] as Stretch;
            let run = 0;
            for (let k = 2; k < line.length; k += 2) {
              const [ax, ay, bx, by] = [line[k - 2], line[k - 1], line[k], line[k + 1]] as [
                number,
                number,
                number,
                number,
              ];
              const length = Math.hypot(bx - ax, by - ay);
              if (!length) continue;
              const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length ** 2));
              const [px, py] = [ax + t * (bx - ax), ay + t * (by - ay)];
              const off = Math.hypot(px - x, py - y);
              if (off < best.off) best = { i, off, along: run + t * length, x: px, y: py };
              run += length;
            }
          }
        }
      }
    }
    return best.i < 0 ? null : best;
  }
}

/** Which corners can reach each other. Returns a piece number for every corner and the size of every piece. */
export function piecesOf({ x, stretches }: Streets) {
  const parent = Int32Array.from(x, (_, i) => i);
  const top = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at] as number] as number;
      at = parent[at] as number;
    }
    return at;
  };
  for (const { a, b } of stretches) parent[top(a)] = top(b);
  const size = new Map<number, number>();
  const piece = Int32Array.from(x, (_, i) => top(i));
  for (const p of piece) size.set(p, (size.get(p) ?? 0) + 1);
  return { piece, size: (corner: number) => size.get(piece[corner] as number) as number };
}

/** How far the end of a footpath may stop short of the street it leads to. */
const GAP = 40;

/**
 * Many footpaths end a few steps from the street, or at the same spot but on another level, because they were drawn for
 * maps and not for walking. Tie every such loose end to the nearest street.
 */
function tieLooseEnds(streets: Streets): void {
  const { x, y, stretches } = streets;
  const finder = new Finder(stretches);
  const split = (i: number, along: number): number => {
    const { a, b, line, meters, name, above } = stretches[i] as Stretch;
    if (along < 6) return a;
    if (along > meters - 6) return b;
    let run = 0;
    for (let k = 2; ; k += 2) {
      const [ax, ay, bx, by] = [line[k - 2], line[k - 1], line[k], line[k + 1]] as [number, number, number, number];
      const length = Math.hypot(bx - ax, by - ay);
      if (run + length < along) {
        run += length;
        continue;
      }
      const t = (along - run) / length;
      const middle = x.push(ax + t * (bx - ax)) - 1;
      y.push(ay + t * (by - ay));
      const at = [x[middle] as number, y[middle] as number];
      const rest = [...at, ...line.slice(k)];
      stretches[i] = { a, b: middle, line: [...line.slice(0, k), ...at], meters: along, name, above };
      finder.add(stretches.push({ a: middle, b, line: rest, meters: meters - along, name, above }) - 1);
      return middle;
    }
  };
  const ends = new Uint8Array(x.length);
  const raised = new Uint8Array(x.length);
  for (const { a, b, above } of stretches) {
    for (const corner of [a, b]) {
      ends[corner] = Math.min(2, (ends[corner] as number) + 1);
      if (above) raised[corner] = 1;
    }
  }
  const loose = [...ends.keys()].filter((corner) => ends[corner] === 1);
  for (const corner of loose) {
    const [cx, cy] = [x[corner] as number, y[corner] as number];
    const found = finder.nearest(cx, cy, GAP, (i) => {
      const { a, b, above } = stretches[i] as Stretch;
      // A path that ends under a bridge does not lead onto it.
      return a === corner || b === corner || (above && !raised[corner]);
    });
    if (!found) continue;
    const to = split(found.i, found.along);
    if (to === corner) continue;
    const line = [cx, cy, x[to] as number, y[to] as number];
    finder.add(stretches.push({ a: corner, b: to, line, meters: lengthOf(line), name: null, above: false }) - 1);
  }
}

export async function streets(): Promise<Streets> {
  const { features } = await downloadJson<Collection<Street>>('centerline.geojson', SOURCE);
  const city: Streets = { x: [], y: [], stretches: [] };
  const corners = new Map<string, number>();
  // A bridge and the street below it can share a spot but not a corner, so the level is part of the name.
  const corner = (px: number, py: number, level: string) => {
    const key = `${Math.round(px * 2)},${Math.round(py * 2)},${level}`;
    let id = corners.get(key);
    if (id === undefined) {
      id = city.x.push(px) - 1;
      city.y.push(py);
      corners.set(key, id);
    }
    return id;
  };
  for (const { geometry, properties } of features) {
    if (!geometry || !walkable(properties)) continue;
    // The shared GeoJSON type only knows areas; these are lines.
    const lines = geometry.coordinates as unknown as [number, number][][];
    for (const points of lines) {
      const line = points.flatMap(project);
      if (line.length < 4) continue;
      city.stretches.push({
        a: corner(line[0] as number, line[1] as number, properties.from_level_code),
        b: corner(line.at(-2) as number, line.at(-1) as number, properties.to_level_code),
        line,
        meters: lengthOf(line),
        name: properties.full_street_name,
        above: Math.min(Number(properties.from_level_code), Number(properties.to_level_code)) > GROUND,
      });
    }
  }
  tieLooseEnds(city);
  return city;
}

/** Corners. Anything smaller that no street leads to is a leftover of the drawing. */
const SMALLEST_PIECE = 8;
/** Meters. Corners closer than this are one corner. */
const STEP = 24;
/** Meters a street may stray from the straight line between two points. */
const BEND = 25;
/** Meters. A shorter dead end is left out: whoever stands there is that far from the street, and that is counted. */
const SPUR = 130;

/**
 * The same network with far fewer pieces, for the phone. Every stretch becomes a straight line that remembers its real
 * length, so what is left are the corners, plus a point wherever a street bends noticeably.
 */
export function boilDown(city: Streets): Streets {
  const { size } = piecesOf(city);
  let list = city.stretches.filter(({ a, b }) => a !== b && size(a) >= SMALLEST_PIECE);
  const x = city.x.slice();
  const y = city.y.slice();
  const between = (a: number, b: number) =>
    Math.hypot((x[a] as number) - (x[b] as number), (y[a] as number) - (y[b] as number));

  // Corners a few steps apart are one corner: both sides of a wide avenue, a traffic island.
  const parent = Int32Array.from(x, (_, i) => i);
  const top = (i: number): number => {
    let at = i;
    while (parent[at] !== at) at = parent[at] as number;
    return at;
  };
  const weight = new Float64Array(x.length).fill(1);
  for (const { a, b } of list.filter(({ meters }) => meters < STEP).sort((p, q) => p.meters - q.meters)) {
    const [p, q] = [top(a), top(b)];
    if (p === q || between(p, q) > STEP) continue;
    const [wp, wq] = [weight[p] as number, weight[q] as number];
    x[p] = ((x[p] as number) * wp + (x[q] as number) * wq) / (wp + wq);
    y[p] = ((y[p] as number) * wp + (y[q] as number) * wq) / (wp + wq);
    weight[p] = wp + wq;
    parent[q] = p;
  }

  // Bends that matter become points of their own.
  type Straight = Pick<Stretch, 'a' | 'b' | 'meters' | 'above'>;
  const straight: Straight[] = [];
  const cut = (a: number, b: number, line: number[], above: boolean, from: number, to: number) => {
    const [ax, ay, bx, by] = [x[a], y[a], x[b], y[b]] as [number, number, number, number];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1;
    let far = BEND;
    for (let k = from + 2; k < to; k += 2) {
      const [px, py] = [line[k] as number, line[k + 1] as number];
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length ** 2));
      const off = Math.hypot(ax + t * (bx - ax) - px, ay + t * (by - ay) - py);
      if (off > far) {
        far = off;
        worst = k;
      }
    }
    if (worst < 0) {
      straight.push({ a, b, above, meters: Math.max(lengthOf(line.slice(from, to + 2)), between(a, b)) });
      return;
    }
    const middle = x.push(line[worst] as number) - 1;
    y.push(line[worst + 1] as number);
    cut(a, middle, line, above, from, worst);
    cut(middle, b, line, above, worst, to);
  };
  list = chains(list.map((s) => ({ ...s, a: top(s.a), b: top(s.b) })).filter(({ a, b }) => a !== b));
  for (const { a, b, line, above } of list) cut(a, b, line, above, 0, line.length - 2);

  // Keep the shorter of two ways between the same corners, and number what is left.
  const shortest = new Map<string, Straight>();
  for (const s of straight) {
    if (s.a === s.b) continue;
    const key = s.a < s.b ? `${s.a},${s.b}` : `${s.b},${s.a}`;
    const other = shortest.get(key);
    if (!other || other.meters > s.meters) shortest.set(key, s);
  }
  const number = new Map<number, number>();
  const small: Streets = { x: [], y: [], stretches: [] };
  const renumber = (corner: number) => {
    let id = number.get(corner);
    if (id === undefined) {
      id = small.x.push(x[corner] as number) - 1;
      small.y.push(y[corner] as number);
      number.set(corner, id);
    }
    return id;
  };
  for (const { a, b, meters, above } of shortest.values()) {
    const line = [x[a], y[a], x[b], y[b]] as number[];
    small.stretches.push({ a: renumber(a), b: renumber(b), line, meters, name: null, above });
  }
  return small;
}

/** Drops short dead ends and joins stretches that meet where nothing else does. */
function chains(stretches: Stretch[]): Stretch[] {
  const at = new Map<number, Set<Stretch>>();
  const add = (s: Stretch) => {
    for (const corner of [s.a, s.b]) {
      const set = at.get(corner);
      if (set) set.add(s);
      else at.set(corner, new Set([s]));
    }
  };
  const drop = (s: Stretch) => {
    at.get(s.a)?.delete(s);
    at.get(s.b)?.delete(s);
  };
  for (const s of stretches) add(s);
  const flip = (s: Stretch): Stretch => {
    const line: number[] = [];
    for (let k = s.line.length - 2; k >= 0; k -= 2) line.push(s.line[k] as number, s.line[k + 1] as number);
    return { ...s, a: s.b, b: s.a, line };
  };
  const queue = [...at.keys()];
  while (queue.length) {
    const corner = queue.pop() as number;
    const [one, two, more] = at.get(corner) ?? [];
    if (!one || more) continue;
    if (!two) {
      if (one.meters < SPUR) {
        drop(one);
        queue.push(one.a === corner ? one.b : one.a);
      }
      continue;
    }
    const first = one.b === corner ? one : flip(one);
    const second = two.a === corner ? two : flip(two);
    if (first.a === second.b || first.a === corner || second.b === corner) continue;
    if (first.above !== second.above) continue;
    drop(one);
    drop(two);
    add({
      a: first.a,
      b: second.b,
      line: [...first.line, ...second.line],
      meters: first.meters + second.meters,
      name: first.name,
      above: first.above,
    });
  }
  const kept = new Set<Stretch>();
  for (const set of at.values()) for (const s of set) kept.add(s);
  return [...kept];
}
