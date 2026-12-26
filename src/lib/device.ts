import type { LatLon } from './types.ts';

/** Where the phone is and which way it points. Nothing here leaves the phone. */

export type Fix = LatLon & { accuracy: number; heading?: number };
export type LocateProblem = 'denied' | 'unavailable' | 'timeout' | 'outside';

/** Good enough to name the nearest place: about a block. */
const SHARP = 100;
/** Worse than this, "nearest" would be a guess. An iPhone with Precise Location off says 1 to 20 km. */
const USELESS = 3_000;
/** How long a rough answer waits for a better one. */
const PATIENCE = 1_200;

/** The city and about two kilometers around it, so nobody at a ferry landing or a border street is turned away. */
const AROUND: [lat: number, lon: number][] = [
  [40.93, -73.94],
  [40.93, -73.82],
  [40.9, -73.76],
  [40.82, -73.71],
  [40.76, -73.68],
  [40.71, -73.7],
  [40.65, -73.7],
  [40.58, -73.71],
  [40.53, -73.94],
  [40.55, -74.05],
  [40.48, -74.18],
  [40.48, -74.28],
  [40.56, -74.28],
  [40.66, -74.23],
  [40.67, -74.1],
  [40.74, -74.07],
  [40.82, -74.0],
];

/** In New York City or right next to it. */
export function nearCity({ lat, lon }: LatLon): boolean {
  let inside = false;
  let [lastLat, lastLon] = AROUND.at(-1) as [number, number];
  for (const [nextLat, nextLon] of AROUND) {
    if (nextLat > lat !== lastLat > lat) {
      const crossing = nextLon + ((lat - nextLat) / (lastLat - nextLat)) * (lastLon - nextLon);
      if (lon < crossing) inside = !inside;
    }
    lastLat = nextLat;
    lastLon = nextLon;
  }
  return inside;
}

function toFix({ coords }: GeolocationPosition): Fix {
  const fix: Fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
  // Standing still, the course of the last few steps means nothing.
  if (coords.heading !== null && !Number.isNaN(coords.heading) && (coords.speed ?? 0) > 0.8)
    fix.heading = coords.heading;
  return fix;
}

/**
 * Where the person is. Asks twice at once: for whatever the phone already knows, and for a sharp reading. A reading good
 * to about a block wins right away; a rougher one is given a moment to improve. `watch` takes it from there.
 * Rejects with a `LocateProblem`.
 */
export function locate(): Promise<Fix> {
  return new Promise((resolve, reject: (problem: LocateProblem) => void) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return reject('unavailable');
    let best: Fix | null = null;
    let waiting = 2;
    let problem: LocateProblem = 'unavailable';
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = () => {
      clearTimeout(timer);
      if (!best) reject(problem);
      else if (!nearCity(best)) reject('outside');
      else if (best.accuracy > USELESS) reject('unavailable');
      else resolve(best);
    };
    const found = (position: GeolocationPosition) => {
      waiting--;
      const fix = toFix(position);
      if (!best || fix.accuracy < best.accuracy) best = fix;
      if (!waiting || best.accuracy <= SHARP) settle();
      // A useless reading is worth no answer at all, so keep hoping for the other one.
      else if (best.accuracy <= USELESS) timer ??= setTimeout(settle, PATIENCE);
    };
    const failed = (error: GeolocationPositionError) => {
      waiting--;
      if (error.code === 1) problem = 'denied';
      else if (error.code === 3 && problem !== 'denied') problem = 'timeout';
      if (!waiting || problem === 'denied') settle();
    };
    navigator.geolocation.getCurrentPosition(found, failed, {
      enableHighAccuracy: false,
      maximumAge: 60_000,
      timeout: 6_000,
    });
    navigator.geolocation.getCurrentPosition(found, failed, {
      enableHighAccuracy: true,
      maximumAge: 5_000,
      timeout: 12_000,
    });
  });
}

/** Meters. Plenty for the few blocks between two readings. */
const apart = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 111_050, (a.lon - b.lon) * 84_400);

/**
 * Follow the person. Each reading is weighed against where they were by how sure the phone is, so the dot walks instead
 * of hopping between buildings. Rests while the page is hidden. Returns a function that stops.
 */
export function watch(onFix: (fix: Fix) => void): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return () => {};
  let id: number | null = null;
  let at: Fix | null = null;
  let when = 0;
  let told: Fix | null = null;

  const found = (position: GeolocationPosition) => {
    const fix = toFix(position);
    const seconds = Math.max(0, (position.timestamp - when) / 1000);
    when = position.timestamp;
    if (at) {
      // A brisk walk adds about two meters of doubt every second.
      const doubt = at.accuracy ** 2 + seconds * 2 ** 2;
      const trust = doubt / (doubt + fix.accuracy ** 2);
      fix.lat = at.lat + trust * (fix.lat - at.lat);
      fix.lon = at.lon + trust * (fix.lon - at.lon);
      fix.accuracy = Math.sqrt((1 - trust) * doubt);
    }
    at = fix;
    const news = !told || apart(told, fix) > 4 || fix.accuracy < told.accuracy * 0.7 || fix.heading !== told.heading;
    if (!news) return;
    told = fix;
    onFix({ ...fix });
  };
  const start = () => {
    id ??= navigator.geolocation.watchPosition(found, (error) => error.code === 1 && stop(), {
      enableHighAccuracy: true,
      maximumAge: 2_000,
    });
  };
  const rest = () => {
    if (id !== null) navigator.geolocation.clearWatch(id);
    id = null;
  };
  const seen = () => {
    if (document.hidden) rest();
    else {
      // They may have taken the train meanwhile: start over from the next reading.
      at = null;
      start();
    }
  };
  const stop = () => {
    rest();
    document.removeEventListener('visibilitychange', seen);
  };
  document.addEventListener('visibilitychange', seen);
  if (!document.hidden) start();
  return stop;
}

/** In New York a compass points this far west of true north (World Magnetic Model 2025, for December 2026). */
const DECLINATION = -12.5;
const RAD = Math.PI / 180;

/**
 * Degrees from north toward which someone is looking, from the angles a phone reports. Flat on the hand that is the top
 * edge of the screen; held up like a camera it is the back of the phone; in between, both agree, so their sum does.
 * `turned` is the screen's rotation, so it works sideways too.
 */
export function headingFrom(alpha: number, beta: number, gamma: number, turned = 0): number {
  const [sa, ca] = [Math.sin(alpha * RAD), Math.cos(alpha * RAD)];
  const [sb, cb] = [Math.sin(beta * RAD), Math.cos(beta * RAD)];
  const [sg, cg] = [Math.sin(gamma * RAD), Math.cos(gamma * RAD)];
  const [st, ct] = [Math.sin(turned * RAD), Math.cos(turned * RAD)];
  // The screen's up direction and the direction out of its back, as [east, north].
  const up = [-sa * cb * ct + (ca * cg - sa * sb * sg) * st, ca * cb * ct + (sa * cg + ca * sb * sg) * st] as const;
  const back = [-ca * sg - sa * sb * cg, -sa * sg + ca * sb * cg] as const;
  return (Math.atan2(up[0] + back[0], up[1] + back[1]) / RAD + 360) % 360;
}

type CompassEvent = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

function reading(event: CompassEvent): number | null {
  const turned = globalThis.screen?.orientation?.angle ?? 0;
  if (typeof event.webkitCompassHeading === 'number') {
    if ((event.webkitCompassAccuracy ?? 0) < 0) return null; // not calibrated yet
    return event.webkitCompassHeading + turned + DECLINATION;
  }
  if (!event.absolute || event.alpha === null || event.beta === null || event.gamma === null) return null;
  return headingFrom(event.alpha, event.beta, event.gamma, turned) + DECLINATION;
}

/**
 * Which way the phone points, degrees from true north. Must be called from a tap: iPhones ask first.
 * `null` when they say no, or when there is no compass. Otherwise a function that stops.
 */
export async function watchHeading(onHeading: (degrees: number) => void): Promise<(() => void) | null> {
  const Orientation = globalThis.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState> })
    | undefined;
  if (!Orientation) return null;
  if (Orientation.requestPermission) {
    try {
      if ((await Orientation.requestPermission()) !== 'granted') return null;
    } catch {
      return null;
    }
  }
  const type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  return new Promise((resolve) => {
    // Averaging the direction as an arrow, not as a number, is what keeps 359 and 0 next to each other.
    let east = 0;
    let north = 0;
    let last = 0;
    let told: number | null = null;
    let toldAt = 0;

    const turn = (event: Event) => {
      const degrees = reading(event as CompassEvent);
      if (degrees === null) return;
      const now = performance.now();
      const pull = told === null ? 1 : 1 - Math.exp((last - now) / 140);
      last = now;
      east += pull * (Math.sin(degrees * RAD) - east);
      north += pull * (Math.cos(degrees * RAD) - north);
      const smooth = (Math.atan2(east, north) / RAD + 360) % 360;
      if (told === null) {
        clearTimeout(none);
        resolve(stop);
      } else {
        const change = Math.abs(((smooth - told + 540) % 360) - 180);
        if (change < 2 || now - toldAt < 60) return;
      }
      told = smooth;
      toldAt = now;
      onHeading(smooth);
    };
    const stop = () => window.removeEventListener(type, turn);
    // Laptops have the event but never send it.
    const none = setTimeout(() => {
      stop();
      resolve(null);
    }, 1_500);
    window.addEventListener(type, turn);
  });
}
