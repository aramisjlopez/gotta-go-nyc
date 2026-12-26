import type { LatLon } from './types.ts';

export type Fix = LatLon & { accuracy: number; heading?: number };
export type LocateProblem = 'denied' | 'unavailable' | 'timeout' | 'outside';

/** Stand-in: one reading. The real one starts rough, sharpens, and keeps watching. */
export function locate(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject('unavailable' satisfies LocateProblem);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }),
      (error) =>
        reject((error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable') satisfies LocateProblem),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  });
}

/** Follow the person. Returns a function that stops. */
export function watch(_onFix: (fix: Fix) => void): () => void {
  return () => {};
}

/** Which way the phone points, degrees from north. Must be called from a tap: iPhones ask first. */
export async function watchHeading(_onHeading: (degrees: number) => void): Promise<(() => void) | null> {
  return null;
}
