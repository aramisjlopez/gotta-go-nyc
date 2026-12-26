import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { headingFrom, locate, nearCity, watch, watchHeading } from '../../../src/lib/device.ts';

type Answer = { lat?: number; lon?: number; accuracy?: number; speed?: number; heading?: number; error?: number };

const position = ({ lat = 40.7359, lon = -73.9906, accuracy = 20, speed, heading }: Answer, timestamp = Date.now()) =>
  ({
    coords: { latitude: lat, longitude: lon, accuracy, speed: speed ?? null, heading: heading ?? null },
    timestamp,
  }) as GeolocationPosition;

/** A phone that answers the quick question and the sharp one after the given delays. */
function phone(quick: [ms: number, Answer], sharp: [ms: number, Answer]) {
  return {
    getCurrentPosition(found: PositionCallback, failed: PositionErrorCallback, options: PositionOptions): void {
      const [ms, answer] = options.enableHighAccuracy ? sharp : quick;
      setTimeout(() => {
        if (answer.error) failed({ code: answer.error } as GeolocationPositionError);
        else found(position(answer));
      }, ms);
    },
  };
}

/** Lets the fake clock run and says what the promise came to, if anything. */
function outcome(promise: Promise<unknown>) {
  let result: unknown = 'waiting';
  const settle = (value: unknown) => {
    result = value;
  };
  promise.then(settle, settle);
  return async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    return result;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('locate', () => {
  it('takes a sharp quick answer at once', async () => {
    vi.stubGlobal('navigator', { geolocation: phone([80, { accuracy: 35 }], [4_000, { accuracy: 8 }]) });
    const check = outcome(locate());
    expect(await check(100)).toMatchObject({ accuracy: 35, lat: 40.7359 });
  });

  it('gives a rough answer a moment to improve, then goes with it', async () => {
    vi.stubGlobal('navigator', { geolocation: phone([100, { accuracy: 900 }], [9_000, { accuracy: 8 }]) });
    const check = outcome(locate());
    expect(await check(1_000)).toBe('waiting');
    expect(await check(400)).toMatchObject({ accuracy: 900 });
  });

  it('prefers the sharper of two', async () => {
    vi.stubGlobal('navigator', { geolocation: phone([100, { accuracy: 900 }], [600, { accuracy: 12 }]) });
    const check = outcome(locate());
    expect(await check(700)).toMatchObject({ accuracy: 12 });
  });

  it('waits past a useless answer for a real one', async () => {
    vi.stubGlobal('navigator', { geolocation: phone([100, { accuracy: 12_000 }], [5_000, { accuracy: 30 }]) });
    const check = outcome(locate());
    expect(await check(3_000)).toBe('waiting');
    expect(await check(2_100)).toMatchObject({ accuracy: 30 });
  });

  it.each<[string, string, Answer, Answer]>([
    ['the person said no', 'denied', { error: 1 }, { error: 1 }],
    ['the phone took too long', 'timeout', { error: 2 }, { error: 3 }],
    ['the phone does not know', 'unavailable', { error: 2 }, { error: 2 }],
    ['Precise Location is off', 'unavailable', { accuracy: 12_000 }, { accuracy: 12_000 }],
    ['they are in Chicago', 'outside', { lat: 41.8781, lon: -87.6298 }, { error: 3 }],
  ])('when %s: %s', async (_, problem, quick, sharp) => {
    vi.stubGlobal('navigator', { geolocation: phone([10, quick], [20, sharp]) });
    const check = outcome(locate());
    expect(await check(30)).toBe(problem);
  });

  it('says unavailable without geolocation', async () => {
    vi.stubGlobal('navigator', {});
    await expect(locate()).rejects.toBe('unavailable');
  });
});

describe('nearCity', () => {
  it.each([
    ['Union Square', 40.7359, -73.9906, true],
    ['Tottenville', 40.512, -74.2519, true],
    ['Far Rockaway', 40.6034, -73.755, true],
    ['Wakefield', 40.9032, -73.8507, true],
    ['Glen Oaks', 40.7472, -73.7118, true],
    ['Breezy Point', 40.5566, -73.9263, true],
    ['Riverdale', 40.9122, -73.9108, true],
    ['Hoboken Terminal', 40.7349, -74.0291, true],
    ['Newark', 40.7357, -74.1724, false],
    ['Hempstead', 40.7062, -73.6187, false],
    ['White Plains', 41.034, -73.7629, false],
    ['Philadelphia', 39.9526, -75.1652, false],
  ])('%s', (_, lat, lon, expected) => {
    expect(nearCity({ lat, lon })).toBe(expected);
  });
});

/** Just enough of a page and a phone for the watcher. */
function page() {
  const document = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', document);
  let found: PositionCallback | null = null;
  vi.stubGlobal('navigator', {
    geolocation: {
      watchPosition(callback: PositionCallback) {
        found = callback;
        return 7;
      },
      clearWatch() {
        found = null;
      },
    },
  });
  return {
    watching: () => found !== null,
    say: (answer: Answer, timestamp: number) => found?.(position(answer, timestamp)),
    show(visible: boolean) {
      document.hidden = !visible;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

describe('watch', () => {
  it('does not pass on the jitter of someone standing still', () => {
    const fake = page();
    const fixes: number[][] = [];
    const stop = watch(({ lat, lon }) => fixes.push([lat, lon]));
    // A minute at Union Square with the phone wandering up to about 15 m.
    for (let i = 0; i < 60; i++) {
      const wander = (n: number) => (Math.sin(i * n) * 15) / 111_050;
      fake.say({ lat: 40.7359 + wander(1.3), lon: -73.9906 + wander(2.1), accuracy: 20 }, i * 1_000);
    }
    expect(fixes.length).toBeLessThan(12);
    for (const [lat = 0, lon = 0] of fixes.slice(3)) {
      expect(Math.hypot((lat - 40.7359) * 111_050, (lon + 73.9906) * 84_400)).toBeLessThan(12);
    }
    stop();
    expect(fake.watching()).toBe(false);
  });

  it('keeps up with someone walking', () => {
    const fake = page();
    let last = { lat: 0, lon: 0 };
    const stop = watch((fix) => {
      last = fix;
    });
    // North at 1.5 meters a second for two minutes.
    for (let i = 0; i <= 120; i++) fake.say({ lat: 40.7359 + (i * 1.5) / 111_050, accuracy: 10 }, i * 1_000);
    const behind = (40.7359 + 180 / 111_050 - last.lat) * 111_050;
    expect(Math.abs(behind)).toBeLessThan(12);
    stop();
  });

  it('rests while the page is hidden and starts fresh after', () => {
    const fake = page();
    let last = { lat: 0, lon: 0 };
    const stop = watch((fix) => {
      last = fix;
    });
    fake.say({ accuracy: 5 }, 0);
    fake.show(false);
    expect(fake.watching()).toBe(false);
    fake.show(true);
    expect(fake.watching()).toBe(true);
    fake.say({ lat: 40.8448, lon: -73.8648, accuracy: 60 }, 600_000);
    expect(last).toMatchObject({ lat: 40.8448, lon: -73.8648 });
    stop();
    fake.show(true);
    expect(fake.watching()).toBe(false);
  });

  it('passes on the direction of travel only while moving', () => {
    const fake = page();
    const headings: (number | undefined)[] = [];
    const stop = watch((fix) => headings.push(fix.heading));
    fake.say({ heading: 29, speed: 1.4 }, 0);
    fake.say({ heading: 29, speed: 0.1 }, 1_000);
    expect(headings).toEqual([29, undefined]);
    stop();
  });
});

describe('headingFrom', () => {
  it('reads a phone lying flat from its top edge', () => {
    expect(headingFrom(0, 0, 0)).toBeCloseTo(0);
    expect(headingFrom(90, 0, 0)).toBeCloseTo(270); // alpha turns the other way
    expect(headingFrom(330, 0, 0)).toBeCloseTo(30);
  });

  it('does not care how far the phone is tilted up', () => {
    for (const beta of [0, 20, 45, 70, 89, 100, 120]) expect(headingFrom(330, beta, 0)).toBeCloseTo(30);
  });

  it('follows the screen when the phone is turned sideways', () => {
    // Flat, the top edge north, and the picture turned so its top is the phone's right side: they look east.
    expect(headingFrom(0, 0, 0, 90)).toBeCloseTo(90);
    expect(headingFrom(0, 0, 0, 270)).toBeCloseTo(270);
    // The same, held up at 60 degrees: turned to the left, the phone's right side rises.
    expect(headingFrom(0, 0, -60, 90)).toBeCloseTo(90);
  });
});

describe('watchHeading', () => {
  /** A phone's compass. Returns a function that turns it. */
  function compass(type: 'deviceorientation' | 'deviceorientationabsolute', permission?: string) {
    const target = new EventTarget();
    if (type === 'deviceorientationabsolute') Object.assign(target, { ondeviceorientationabsolute: null });
    vi.stubGlobal('window', target);
    vi.stubGlobal('screen', { orientation: { angle: 0 } });
    vi.stubGlobal('DeviceOrientationEvent', permission ? { requestPermission: async () => permission } : {});
    return (values: object) => target.dispatchEvent(Object.assign(new Event(type), values));
  }

  it('is null when there is no compass', async () => {
    compass('deviceorientationabsolute');
    const check = outcome(watchHeading(() => {}));
    expect(await check(1_600)).toBe(null);
  });

  it('is null when an iPhone owner says no', async () => {
    compass('deviceorientation', 'denied');
    await expect(watchHeading(() => {})).resolves.toBe(null);
  });

  it('turns an iPhone compass into true north', async () => {
    const turn = compass('deviceorientation', 'granted');
    const seen: number[] = [];
    const started = watchHeading((degrees) => seen.push(degrees));
    await vi.advanceTimersByTimeAsync(1);
    turn({ webkitCompassHeading: 40, webkitCompassAccuracy: -1 }); // not calibrated: ignored
    turn({ webkitCompassHeading: 5, webkitCompassAccuracy: 10 });
    const stop = await started;
    expect(seen).toEqual([expect.closeTo(352.5, 3)]);
    stop?.();
    await vi.advanceTimersByTimeAsync(500);
    turn({ webkitCompassHeading: 90, webkitCompassAccuracy: 10 });
    expect(seen).toHaveLength(1);
  });

  it('turns the short way past north on Android', async () => {
    const turn = compass('deviceorientationabsolute');
    const seen: number[] = [];
    const started = watchHeading((degrees) => seen.push(degrees));
    const face = (degrees: number) => turn({ absolute: true, alpha: 360 - (degrees + 12.5), beta: 40, gamma: 0 });
    face(350);
    const stop = await started;
    for (let i = 0; i < 40; i++) {
      await vi.advanceTimersByTimeAsync(33);
      face(10);
    }
    expect(seen.length).toBeGreaterThan(3);
    for (const degrees of seen) expect(degrees >= 349.9 || degrees <= 10.1).toBe(true);
    expect(seen.at(-1)).toBeGreaterThan(6);
    stop?.();
  });
});
