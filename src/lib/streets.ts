import type { LatLon } from './types.ts';

/**
 * Walking distances along the real streets, worked out on the phone. `public/data/streets.json` is the whole city boiled
 * down to its corners and the stretches between them (`scripts/geo/streets.ts` builds it from the city's own street
 * map), so nobody has to be asked how far it is, and nobody learns where the person is.
 */

export interface StreetsFile {
  version: 1;
  source: string;
  /** Degrees. The first corner counts from here. */
  west: number;
  south: number;
  /** Meters in one step of `x`, `y` and `extra`. */
  unit: number;
  corners: number;
  /** Steps east and north of the corner before. */
  x: string;
  y: string;
  /** For every corner, how many corners back each of its earlier neighbors is; 0 ends the list. */
  links: string;
  /** For every link, how much longer the walk is than a straight line. */
  extra: string;
  /** The links that cross water, each counted from the one before. */
  water: string;
  /** The same for bridge decks and other raised paths. */
  above: string;
}

/** Meters in one degree at New York's latitude. */
const M_LAT = 111_050;
const M_LON = 84_400;

/**
 * Numbers as text: one character up to 79, two up to 989, four after that. `signed` ones count 0, -1, 1, -2, 2...
 * Plain characters squeeze better on the way to the phone than packed bits do.
 */
const FIRST = 35;
const BACKSLASH = 92;
const LETTERS = 91;
export function numbers(text: string, signed = false): Int32Array {
  const list = new Int32Array(text.length);
  let at = 0;
  let found = 0;
  const next = () => {
    const code = text.charCodeAt(at++);
    return code - FIRST - (code > BACKSLASH ? 1 : 0);
  };
  while (at < text.length) {
    let value = next();
    if (value === 90) value = 990 + (next() * LETTERS + next()) * LETTERS + next();
    else if (value >= 80) value = 80 + (value - 80) * LETTERS + next();
    list[found++] = signed ? (value >> 1) ^ -(value & 1) : value;
  }
  return list.subarray(0, found);
}

interface Net {
  west: number;
  south: number;
  /** Meters east and north of `west`, `south`. */
  x: Float32Array;
  y: Float32Array;
  /** Links by corner: those of corner `c` are `first[c]` up to `first[c + 1]`. Every link is in there twice. */
  first: Uint32Array;
  to: Uint32Array;
  meters: Float32Array;
  water: Uint8Array;
  /** Links by square of `CELL` meters, to find the nearest one. */
  cells: Uint32Array;
  inCell: Uint32Array;
  wide: number;
  high: number;
  a: Uint32Array;
  b: Uint32Array;
  length: Float32Array;
  above: Uint8Array;
}

/** Adds one and returns what was there before. */
function count(list: Uint32Array, i: number): number {
  const before = list[i] as number;
  list[i] = before + 1;
  return before;
}
function addUp(list: Uint32Array): void {
  for (let i = 1; i < list.length; i++) list[i] = (list[i] as number) + (list[i - 1] as number);
}

const CELL = 250;
/** Farther than this from any street, we do not know the way. */
const OFF_ROAD = 450;
/** Meters. Under a bridge, the street next to it is where they are, unless it is this much farther than the deck. */
const DECK = 70;

let net: Net | null = null;
let loading: Promise<void> | null = null;
let version = 0;

/** Fetch the streets. Until then, and without a connection the first time, distances are a rough guess. */
export function loadStreets(): Promise<void> {
  loading ??= fetch(`${import.meta.env.BASE_URL}data/streets.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`streets.json: ${response.status}`);
      return response.json() as Promise<StreetsFile>;
    })
    .then(setStreets)
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

export const haveStreets = () => net !== null;

/** For tests, and for anyone who already has the file. `null` forgets the streets. */
export function setStreets(file: StreetsFile | null): void {
  version++;
  if (!file) {
    net = null;
    loading = null;
    return;
  }
  const n = file.corners;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  for (const [values, text] of [
    [x, file.x],
    [y, file.y],
  ] as const) {
    let sum = 0;
    let i = 0;
    for (const step of numbers(text, true)) {
      sum += step * file.unit;
      values[i++] = sum;
    }
  }

  const links = numbers(file.links);
  const m = links.length - n;
  const a = new Uint32Array(m);
  const b = new Uint32Array(m);
  const length = new Float32Array(m);
  let corner = 0;
  let found = 0;
  for (const back of links) {
    if (back === 0) corner++;
    else {
      a[found] = corner - back;
      b[found++] = corner;
    }
  }
  const extra = numbers(file.extra);
  for (let i = 0; i < m; i++) {
    const dx = (x[a[i] as number] as number) - (x[b[i] as number] as number);
    const dy = (y[a[i] as number] as number) - (y[b[i] as number] as number);
    length[i] = Math.sqrt(dx * dx + dy * dy) + (extra[i] as number) * file.unit;
  }
  const marked = (text: string) => {
    const marks = new Uint8Array(m);
    let at = -1;
    for (const step of numbers(text)) {
      at += step + 1;
      marks[at] = 1;
    }
    return marks;
  };
  const wet = marked(file.water);

  const first = new Uint32Array(n + 1);
  for (const end of a) count(first, end + 1);
  for (const end of b) count(first, end + 1);
  addUp(first);
  const fill = first.slice();
  const to = new Uint32Array(2 * m);
  const meters = new Float32Array(2 * m);
  const water = new Uint8Array(2 * m);
  const add = (from: number, other: number, i: number) => {
    const k = count(fill, from);
    to[k] = other;
    meters[k] = length[i] as number;
    water[k] = wet[i] as number;
  };
  for (let i = 0; i < m; i++) {
    add(a[i] as number, b[i] as number, i);
    add(b[i] as number, a[i] as number, i);
  }

  let wide = 1;
  let high = 1;
  for (let i = 0; i < n; i++) {
    wide = Math.max(wide, Math.floor((x[i] as number) / CELL) + 1);
    high = Math.max(high, Math.floor((y[i] as number) / CELL) + 1);
  }
  // Two rounds over the squares each link passes: count, then fill.
  const cells = new Uint32Array(wide * high + 1);
  const pass = (visit: (cell: number, link: number) => void) => {
    for (let i = 0; i < m; i++) {
      const ax = x[a[i] as number] as number;
      const ay = y[a[i] as number] as number;
      const dx = (x[b[i] as number] as number) - ax;
      const dy = (y[b[i] as number] as number) - ay;
      const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (CELL / 2)) || 1;
      let last = -1;
      for (let s = 0; s <= steps; s++) {
        const cell = Math.floor((ay + (dy * s) / steps) / CELL) * wide + Math.floor((ax + (dx * s) / steps) / CELL);
        if (cell !== last) visit(cell, i);
        last = cell;
      }
    }
  };
  pass((cell) => {
    count(cells, cell + 1);
  });
  addUp(cells);
  const free = cells.slice();
  const inCell = new Uint32Array(cells[wide * high] as number);
  pass((cell, i) => {
    inCell[count(free, cell)] = i;
  });

  net = {
    west: file.west,
    south: file.south,
    x,
    y,
    first,
    to,
    meters,
    water,
    cells,
    inCell,
    wide,
    high,
    a,
    b,
    length,
    above: marked(file.above),
  };
}

/** Where a spot touches the network: `along` meters down `link` from its corner `a`, and `off` meters to the side. */
interface Touch {
  link: number;
  along: number;
  /** Signed: which side of the street. */
  off: number;
}

function touch(net: Net, at: LatLon): Touch | null {
  const { west, south, x, y, cells, inCell, wide, high, a, b, length, above } = net;
  const px = (at.lon - west) * M_LON;
  const py = (at.lat - south) * M_LAT;
  const column = Math.floor(px / CELL);
  const row = Math.floor(py / CELL);
  let best: Touch | null = null;
  let near = OFF_ROAD;
  for (let ring = 0; (ring - 1) * CELL < near; ring++) {
    for (let r = row - ring; r <= row + ring; r++) {
      if (r < 0 || r >= high) continue;
      const edge = r === row - ring || r === row + ring;
      for (let c = column - ring; c <= column + ring; c += edge ? 1 : 2 * ring) {
        if (c < 0 || c >= wide) continue;
        const cell = r * wide + c;
        for (let k = cells[cell] as number; k < (cells[cell + 1] as number); k++) {
          const link = inCell[k] as number;
          const ax = x[a[link] as number] as number;
          const ay = y[a[link] as number] as number;
          const dx = (x[b[link] as number] as number) - ax;
          const dy = (y[b[link] as number] as number) - ay;
          const square = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / square));
          const east = ax + t * dx - px;
          const north = ay + t * dy - py;
          const off = Math.sqrt(east * east + north * north);
          const counts = off + (above[link] ? DECK : 0);
          if (counts < near) {
            near = counts;
            const side = dx * (py - ay) - dy * (px - ax) < 0 ? -1 : 1;
            best = { link, along: t * (length[link] as number), off: off * side };
          }
        }
        if (ring === 0) break;
      }
    }
  }
  return best;
}

/** Places do not move, so where they touch the network is looked up once. */
let touches = new WeakMap<LatLon, Touch | null>();
let touchesOf = 0;

export interface Way {
  meters: number;
  /** The way leads over water. */
  water: boolean;
}

/**
 * Everything within reach of one spot, nearest first (Dijkstra). It looks only as far as it is asked to, and picks up
 * where it stopped when asked to look farther.
 */
export class Reach {
  /** How far it has looked, in meters. */
  limit = 0;
  private readonly net: Net;
  private readonly start: Touch;
  private readonly far: Float32Array;
  private readonly wet: Uint8Array;
  private readonly heapFar: number[] = [];
  private readonly heapCorner: number[] = [];

  constructor(net: Net, start: Touch) {
    this.net = net;
    this.start = start;
    this.far = new Float32Array(net.x.length).fill(Number.POSITIVE_INFINITY);
    this.wet = new Uint8Array(net.x.length);
    const { a, b, length } = net;
    const off = Math.abs(start.off);
    this.offer(a[start.link] as number, off + start.along, 0);
    this.offer(b[start.link] as number, off + (length[start.link] as number) - start.along, 0);
  }

  private offer(corner: number, sum: number, wet: number): void {
    // As short as the list stores it, or the two would not compare as equal later.
    const meters = Math.fround(sum);
    if (meters >= (this.far[corner] as number)) return;
    this.far[corner] = meters;
    this.wet[corner] = wet;
    const { heapFar, heapCorner } = this;
    let i = heapFar.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if ((heapFar[up] as number) <= meters) break;
      heapFar[i] = heapFar[up] as number;
      heapCorner[i] = heapCorner[up] as number;
      i = up;
    }
    heapFar[i] = meters;
    heapCorner[i] = corner;
  }

  private drop(): void {
    const { heapFar, heapCorner } = this;
    const meters = heapFar.pop() as number;
    const corner = heapCorner.pop() as number;
    const size = heapFar.length;
    if (!size) return;
    let i = 0;
    for (;;) {
      let down = 2 * i + 1;
      if (down >= size) break;
      if (down + 1 < size && (heapFar[down + 1] as number) < (heapFar[down] as number)) down++;
      if ((heapFar[down] as number) >= meters) break;
      heapFar[i] = heapFar[down] as number;
      heapCorner[i] = heapCorner[down] as number;
      i = down;
    }
    heapFar[i] = meters;
    heapCorner[i] = corner;
  }

  /** Look out to `limit` meters. */
  look(limit: number): void {
    const { net, far, wet, heapFar, heapCorner } = this;
    while (heapFar.length && (heapFar[0] as number) <= limit) {
      const meters = heapFar[0] as number;
      const corner = heapCorner[0] as number;
      this.drop();
      if (meters > (far[corner] as number)) continue;
      for (let k = net.first[corner] as number; k < (net.first[corner + 1] as number); k++) {
        this.offer(
          net.to[k] as number,
          meters + (net.meters[k] as number),
          (wet[corner] as number) | (net.water[k] as number),
        );
      }
    }
    this.limit = Math.max(this.limit, limit);
  }

  /** `null` when the way there is longer than `limit`, or there is none. */
  to(place: LatLon): Way | null {
    const { net, start, far, wet } = this;
    if (touchesOf !== version) {
      touches = new WeakMap();
      touchesOf = version;
    }
    let end = touches.get(place);
    if (end === undefined) {
      end = touch(net, place);
      touches.set(place, end);
    }
    if (!end) return null;
    // Two spots on the same side of the same street: nobody walks to the middle of the road and back.
    if (end.link === start.link) {
      return { meters: Math.abs(end.along - start.along) + Math.abs(end.off - start.off), water: false };
    }
    const off = Math.abs(end.off);
    const [a, b] = [net.a[end.link] as number, net.b[end.link] as number];
    const viaA = (far[a] as number) + end.along;
    const viaB = (far[b] as number) + (net.length[end.link] as number) - end.along;
    const meters = Math.min(viaA, viaB) + off;
    if (meters > this.limit && this.heapFar.length) return null;
    return meters < Number.POSITIVE_INFINITY ? { meters, water: wet[viaA < viaB ? a : b] === 1 } : null;
  }
}

let last: { lat: number; lon: number; version: number; reach: Reach | null } | null = null;

/** `null` until the streets are here, or when there is no street anywhere near. Asking twice for a spot is free. */
export function reachFrom({ lat, lon }: LatLon): Reach | null {
  if (!net) return null;
  if (last?.lat !== lat || last.lon !== lon || last.version !== version) {
    const start = touch(net, { lat, lon });
    last = { lat, lon, version, reach: start && new Reach(net, start) };
  }
  return last.reach;
}
