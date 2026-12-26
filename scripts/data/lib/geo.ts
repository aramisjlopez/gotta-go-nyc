/** Flat-earth geometry. New York is small enough that the error is centimeters. */
export interface Point {
  lat: number;
  lon: number;
}

export type Ring = [lon: number, lat: number][];
export interface MultiPolygon {
  type: 'MultiPolygon';
  coordinates: Ring[][];
}

const LAT_METERS = 111_132;
const LON_METERS = 111_320 * Math.cos((40.72 * Math.PI) / 180);

export function meters(a: Point, b: Point): number {
  return Math.hypot((a.lat - b.lat) * LAT_METERS, (a.lon - b.lon) * LON_METERS);
}

export function nearest<T extends Point>(to: Point, all: Iterable<T>): { item: T; away: number } | null {
  let best: T | null = null;
  let away = Number.POSITIVE_INFINITY;
  for (const item of all) {
    const d = meters(to, item);
    if (d < away) {
      best = item;
      away = d;
    }
  }
  return best && { item: best, away };
}

/** The middle of a building's outline. */
export function centroid(shape: MultiPolygon): Point {
  let area = 0;
  let x = 0;
  let y = 0;
  const [firstLon, firstLat] = shape.coordinates[0]?.[0]?.[0] ?? [0, 0];
  for (const [outer] of shape.coordinates) {
    if (!outer) continue;
    for (let i = 1; i < outer.length; i++) {
      // Measured from the first corner, because the sums lose precision far from zero.
      const ax = (outer[i - 1]?.[0] ?? 0) - firstLon;
      const ay = (outer[i - 1]?.[1] ?? 0) - firstLat;
      const bx = (outer[i]?.[0] ?? 0) - firstLon;
      const by = (outer[i]?.[1] ?? 0) - firstLat;
      const cross = ax * by - bx * ay;
      area += cross;
      x += (ax + bx) * cross;
      y += (ay + by) * cross;
    }
  }
  if (area === 0) return { lat: firstLat, lon: firstLon };
  return { lat: firstLat + y / (3 * area), lon: firstLon + x / (3 * area) };
}

export function inside(point: Point, shape: MultiPolygon): boolean {
  for (const rings of shape.coordinates) {
    let hit = false;
    // Holes flip the answer back, so every ring counts.
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i] ?? [0, 0];
        const [xj, yj] = ring[j] ?? [0, 0];
        if (yi > point.lat !== yj > point.lat && point.lon < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi)
          hit = !hit;
      }
    }
    if (hit) return true;
  }
  return false;
}

/** Meters from a point to the nearest edge of a shape: for piers and waterfronts that fall just outside. */
export function edgeDistance(point: Point, shape: MultiPolygon): number {
  let best = Number.POSITIVE_INFINITY;
  for (const rings of shape.coordinates) {
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1] ?? [0, 0];
        const [bx, by] = ring[i] ?? [0, 0];
        const px = (point.lon - ax) * LON_METERS;
        const py = (point.lat - ay) * LAT_METERS;
        const dx = (bx - ax) * LON_METERS;
        const dy = (by - ay) * LAT_METERS;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(px - t * dx, py - t * dy));
      }
    }
  }
  return best;
}

/** Five decimals is about a meter: enough for a door, short enough for a readable file. */
export const round5 = (n: number) => Math.round(n * 1e5) / 1e5;
