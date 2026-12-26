import { downloadJson } from './fetch.ts';
import { type Collection, M_LAT, M_LON } from './shapes.ts';

/**
 * The city as something you can walk through: corners, and the stretches between them. Streets, stairs and the footpaths
 * on the bridges come from NYC Open Data's street centerlines (`inkn-q76z`), without highways, ramps, ferry routes and
 * anything else closed to walkers. Paths through parks and campuses come from OpenStreetMap, which knows many more.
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

/** Meters. How far the end of a footpath may stop short of the street it leads to. */
const GAP = 40;
/** Meters. A path this close to the middle of the street can be entered from it. */
const BESIDE = 16;

/** Cuts a stretch in two and returns the corner in between, or the end that is already there. */
function split(city: Streets, finder: Finder, i: number, along: number): number {
  const { x, y, stretches } = city;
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
}

/** Joins a corner to the nearest stretch, if there is one within reach. */
function tie(city: Streets, finder: Finder, corner: number, within: number, skip: (i: number) => boolean): void {
  const { x, y, stretches } = city;
  const [cx, cy] = [x[corner] as number, y[corner] as number];
  const found = finder.nearest(cx, cy, within, (i) => {
    const { a, b } = stretches[i] as Stretch;
    return a === corner || b === corner || skip(i);
  });
  if (!found) return;
  const to = split(city, finder, found.i, found.along);
  if (to === corner) return;
  const line = [cx, cy, x[to] as number, y[to] as number];
  finder.add(stretches.push({ a: corner, b: to, line, meters: lengthOf(line), name: null, above: false }) - 1);
}

/**
 * Many footpaths end a few steps from the street, or at the same spot but on another level, because they were drawn for
 * maps and not for walking. Tie every such loose end to the nearest street.
 */
function tieLooseEnds(city: Streets): void {
  const { x, stretches } = city;
  const finder = new Finder(stretches);
  const ends = new Uint8Array(x.length);
  const raised = new Uint8Array(x.length);
  for (const { a, b, above } of stretches) {
    for (const corner of [a, b]) {
      ends[corner] = Math.min(2, (ends[corner] as number) + 1);
      if (above) raised[corner] = 1;
    }
  }
  const loose = [...ends.keys()].filter((corner) => ends[corner] === 1);
  // A path that ends under a bridge does not lead onto it.
  for (const corner of loose) {
    tie(city, finder, corner, GAP, (i) => (stretches[i] as Stretch).above && !raised[corner]);
  }
}

const OVERPASS = 'https://overpass-api.de/api/interpreter';
/** South, west, north, east. Small enough to ask for one at a time. */
const QUARTERS = [
  '40.49,-74.26,40.65,-74.03',
  '40.55,-74.05,40.70,-73.92',
  '40.55,-73.92,40.70,-73.70',
  '40.70,-74.03,40.78,-73.92',
  '40.70,-73.92,40.80,-73.70',
  '40.78,-74.00,40.92,-73.90',
  '40.80,-73.90,40.92,-73.75',
];
const paths = (box: string) =>
  '[out:json][timeout:150];' +
  'way[highway~"^(footway|path|pedestrian|steps|track|cycleway|bridleway|corridor|living_street)$"]' +
  '[footway!~"^(sidewalk|crossing|traffic_island|link)$"][access!~"^(private|no|customers|permit)$"]' +
  `[foot!~"^(no|private|use_sidepath)$"][indoor!=yes][area!=yes](${box});out tags geom;`;

interface Path {
  id: number;
  tags: Record<string, string>;
  geometry: { lat: number; lon: number }[];
}

/** Adds the paths no street file knows, and ties them to the streets they pass. */
async function addPaths(city: Streets): Promise<void> {
  const { x, y, stretches } = city;
  const streets = stretches.length;
  const finder = new Finder(stretches);
  const above = (i: number) => (stretches[i] as Stretch).above;
  const ways = new Map<number, { line: number[]; above: boolean }>();
  for (const [i, box] of QUARTERS.entries()) {
    const { elements } = await downloadJson<{ elements: Path[] }>(`paths/${i + 1}.json`, OVERPASS, {
      data: paths(box),
    });
    for (const { id, tags, geometry } of elements) {
      if (ways.has(id) || (tags.level && tags.level !== '0')) continue;
      if (tags.highway === 'cycleway' && tags.foot !== 'designated' && tags.foot !== 'yes') continue;
      const line = geometry.flatMap(({ lat, lon }) => project([lon, lat]));
      // Beside a street all the way: a sidewalk or a bike lane, and the street is already there.
      let apart = false;
      for (let k = 0; k < line.length && !apart; k += 2) {
        apart = !finder.nearest(line[k] as number, line[k + 1] as number, BESIDE, above);
      }
      if (apart) ways.set(id, { line, above: Number(tags.layer ?? 0) > 0 });
    }
  }
  // Two paths meet where they share a point.
  const key = (line: number[], k: number) => `${(line[k] as number).toFixed(1)},${(line[k + 1] as number).toFixed(1)}`;
  const uses = new Map<string, number>();
  for (const { line } of ways.values()) {
    for (let k = 0; k < line.length; k += 2) {
      const end = k === 0 || k === line.length - 2;
      const at = key(line, k);
      uses.set(at, (uses.get(at) ?? 0) + (end ? 2 : 1));
    }
  }
  const corners = new Map<string, number>();
  const corner = (line: number[], k: number) => {
    const at = key(line, k);
    let id = corners.get(at);
    if (id === undefined) {
      id = x.push(line[k] as number) - 1;
      y.push(line[k + 1] as number);
      corners.set(at, id);
    }
    return id;
  };
  for (const { line, above } of ways.values()) {
    let from = 0;
    for (let k = 2; k < line.length; k += 2) {
      if ((uses.get(key(line, k)) as number) < 2) continue;
      const part = line.slice(from, k + 2);
      stretches.push({
        a: corner(line, from),
        b: corner(line, k),
        line: part,
        meters: lengthOf(part),
        name: null,
        above,
      });
      from = k;
    }
  }
  const raised = new Set(stretches.slice(streets).flatMap(({ a, b, above }) => (above ? [a, b] : [])));
  for (const id of corners.values()) if (!raised.has(id)) tie(city, finder, id, BESIDE, above);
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
  await addPaths(city);
  tieLooseEnds(city);
  return city;
}

/** What the phone's copy may leave out, in meters. Measured: see `tests/unit/ways/rank.test.ts`. */
const COARSE = {
  /** Corners. Anything smaller that no street leads to is a leftover of the drawing. */
  piece: 8,
  /** Corners closer than this are one corner. */
  step: 50,
  /** How far a street may stray from the straight line between two points. */
  bend: 50,
  /** A shorter dead end goes: whoever stands there is that far from the street, and that is counted. */
  spur: 300,
  /** A stretch goes when the way around is at most this many times as long, plus `around`. */
  detour: 1.25,
  around: 35,
};

/**
 * The same network with far fewer pieces, for the phone. Every stretch becomes a straight line that remembers its real
 * length, so what is left are the corners, plus a point wherever a street bends noticeably.
 */
export function boilDown(city: Streets, options: Partial<typeof COARSE> = {}): Streets {
  const { piece, step, bend, spur, detour, around } = { ...COARSE, ...options };
  const { size } = piecesOf(city);
  let list = city.stretches.filter(({ a, b }) => a !== b && size(a) >= piece);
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
  for (const { a, b } of list.filter(({ meters }) => meters < step).sort((p, q) => p.meters - q.meters)) {
    const [p, q] = [top(a), top(b)];
    if (p === q || between(p, q) > step) continue;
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
    let far = bend;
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
  list = chains(
    list.map((s) => ({ ...s, a: top(s.a), b: top(s.b) })).filter(({ a, b }) => a !== b),
    spur,
  );
  for (const { a, b, line, above } of list) cut(a, b, line, above, 0, line.length - 2);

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
  for (const { a, b, meters, above } of thin(straight, x.length, detour, around)) {
    const line = [x[a], y[a], x[b], y[b]] as number[];
    small.stretches.push({ a: renumber(a), b: renumber(b), line, meters, name: null, above });
  }
  return small;
}

/** Leaves out every stretch that hardly saves a step: the second side of an avenue, the fourth path across a lawn. */
function thin<T extends Pick<Stretch, 'a' | 'b' | 'meters'>>(
  stretches: T[],
  corners: number,
  detour: number,
  around: number,
): T[] {
  const next: { to: number; meters: number }[][] = Array.from({ length: corners }, () => []);
  const far = new Map<number, number>();
  return stretches
    .filter(({ a, b }) => a !== b)
    .sort((p, q) => p.meters - q.meters)
    .filter(({ a, b, meters }) => {
      const limit = meters * detour + around;
      far.clear();
      far.set(a, 0);
      const open = [a];
      while (open.length) {
        const at = open.shift() as number;
        for (const step of next[at] ?? []) {
          const sum = (far.get(at) as number) + step.meters;
          if (sum > limit || sum >= (far.get(step.to) ?? Number.POSITIVE_INFINITY)) continue;
          if (step.to === b) return false;
          far.set(step.to, sum);
          open.push(step.to);
        }
      }
      next[a]?.push({ to: b, meters });
      next[b]?.push({ to: a, meters });
      return true;
    });
}

/** Drops short dead ends and joins stretches that meet where nothing else does. */
function chains(stretches: Stretch[], spur: number): Stretch[] {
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
      if (one.meters < spur) {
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
