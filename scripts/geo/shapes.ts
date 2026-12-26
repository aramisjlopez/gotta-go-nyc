/** `[lon, lat]`, as in GeoJSON. A ring is closed: its last point repeats its first. */
export type Point = [lon: number, lat: number];
export type Ring = Point[];

export interface Feature<P> {
  properties: P;
  geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] } | null;
}
export interface Collection<P> {
  features: Feature<P>[];
}

/** Meters in one degree at New York's latitude. Good to a tenth of a percent anywhere in the city. */
export const M_LAT = 111_050;
export const M_LON = 84_400;

export function polygonsOf(feature: Feature<unknown>): Ring[][] {
  if (!feature.geometry) return [];
  return feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
}

/** Square meters; positive when the ring runs counterclockwise. */
export function area(ring: Ring): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1] as Point;
    const [x2, y2] = ring[i] as Point;
    sum += x1 * y2 - x2 * y1;
  }
  return (sum / 2) * M_LAT * M_LON;
}

export function inside(ring: Ring, [x, y]: Point): boolean {
  let odd = false;
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1] as Point;
    const [x2, y2] = ring[i] as Point;
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) odd = !odd;
  }
  return odd;
}

/**
 * Merge polygons that touch: an edge walked in both directions is an inner border, so it goes, and what is left
 * is stitched back into rings. Works because the city's files repeat the same corner points on both sides.
 */
export function dissolve(rings: Ring[]): Ring[] {
  const key = ([x, y]: Point) => `${x.toFixed(7)},${y.toFixed(7)}`;
  const points = new Map<string, Point>();
  const edges = new Map<string, Set<string>>();
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = key(ring[i - 1] as Point);
      const b = key(ring[i] as Point);
      if (a === b) continue;
      points.set(a, ring[i - 1] as Point);
      points.set(b, ring[i] as Point);
      if (edges.get(b)?.delete(a)) continue;
      const out = edges.get(a);
      if (out) out.add(b);
      else edges.set(a, new Set([b]));
    }
  }
  const merged: Ring[] = [];
  for (const [start, out] of edges) {
    while (out.size) {
      const ring: Ring = [points.get(start) as Point];
      let at = start;
      do {
        const next = edges.get(at);
        const [to] = next ?? [];
        if (!next || to === undefined) break;
        next.delete(to);
        ring.push(points.get(to) as Point);
        at = to;
      } while (at !== start);
      if (at === start && ring.length > 3) merged.push(ring);
    }
  }
  return merged;
}

/**
 * Visvalingam: keep dropping the corner that changes the shape least, until every corner left would cost more than
 * `tolerance` square meters. Keeps piers and straight streets crisp where a distance rule rounds them off.
 */
export function simplify(ring: Ring, tolerance: number): Ring {
  const n = ring.length - 1;
  if (n < 4) return ring;
  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  const cost = new Float64Array(n);
  const p = (i: number) => ring[i] as Point;
  const triangle = (i: number) => {
    const [ax, ay] = p(prev[i] as number);
    const [bx, by] = p(i);
    const [cx, cy] = p(next[i] as number);
    return (Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2) * M_LAT * M_LON;
  };
  for (let i = 0; i < n; i++) {
    prev[i] = (i + n - 1) % n;
    next[i] = (i + 1) % n;
  }
  // A binary heap of corner numbers, cheapest first. Stale entries are skipped when they come out.
  const heap: { i: number; c: number }[] = [];
  const push = (i: number, c: number) => {
    let at = heap.push({ i, c }) - 1;
    while (at > 0) {
      const up = (at - 1) >> 1;
      if ((heap[up] as { c: number }).c <= c) break;
      heap[at] = heap[up] as { i: number; c: number };
      at = up;
    }
    heap[at] = { i, c };
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (!top || !last || !heap.length) return top;
    let at = 0;
    for (;;) {
      let child = at * 2 + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && (heap[child + 1] as { c: number }).c < (heap[child] as { c: number }).c) child++;
      if ((heap[child] as { c: number }).c >= last.c) break;
      heap[at] = heap[child] as { i: number; c: number };
      at = child;
    }
    heap[at] = last;
    return top;
  };
  const gone = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    cost[i] = triangle(i);
    push(i, cost[i] as number);
  }
  let left = n;
  while (left > 3) {
    const top = pop();
    if (!top) break;
    if (gone[top.i] || cost[top.i] !== top.c) continue;
    if (top.c > tolerance) break;
    gone[top.i] = 1;
    left--;
    const a = prev[top.i] as number;
    const b = next[top.i] as number;
    next[a] = b;
    prev[b] = a;
    for (const i of [a, b]) {
      // Never cheaper than what was just dropped, or a long smooth curve would unravel all at once.
      cost[i] = Math.max(triangle(i), top.c);
      push(i, cost[i] as number);
    }
  }
  const kept = ring.slice(0, n).filter((_, i) => !gone[i]);
  return [...kept, kept[0] as Point];
}

/** `[lon, lat, lon, lat, ...]` with 5 decimals (about a meter), first point not repeated. */
export function flat(ring: Ring): number[] {
  const out: number[] = [];
  for (const [x, y] of ring.slice(0, -1)) out.push(Number(x.toFixed(5)), Number(y.toFixed(5)));
  return out;
}
