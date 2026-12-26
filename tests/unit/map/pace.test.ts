import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Level, pixelRatio, savedLevel, saveLevel, watchPace } from '../../../src/map/pace.ts';

/** Moves the map for `frames` frames that take `time` milliseconds each. */
function drive(pace: ReturnType<typeof watchPace>, from: number, frames: number, time: number) {
  pace.start();
  let at = from;
  for (let i = 0; i < frames; i++) {
    pace.frame(at);
    at += time;
  }
  return at + 1000;
}

describe('stepping down', () => {
  it('leaves a fast device alone', () => {
    const down = vi.fn();
    const pace = watchPace(0, down);
    drive(pace, 1000, 2000, 16.7);
    drive(pace, 60_000, 2000, 25);
    expect(down).not.toHaveBeenCalled();
    expect(pace.level).toBe(0);
  });

  it('gives up one thing at a time on a slow one, and then stops', () => {
    const steps: Level[] = [];
    const pace = watchPace(0, (level) => steps.push(level));
    let at = 1000;
    for (let i = 0; i < 20; i++) at = drive(pace, at, 60, 48);
    expect(steps).toEqual([1, 2, 3]);
    expect(pace.level).toBe(3);
  });

  it('never steps back up, so it cannot flip', () => {
    const steps: Level[] = [];
    const pace = watchPace(0, (level) => steps.push(level));
    let at = drive(pace, 1000, 60, 48);
    for (let i = 0; i < 10; i++) at = drive(pace, at, 400, 8);
    expect(steps).toEqual([1]);
    expect(pace.level).toBe(1);
  });

  it('forgives one bad moment', () => {
    const down = vi.fn();
    const pace = watchPace(0, down);
    let at = drive(pace, 1000, 26, 60);
    at = drive(pace, at, 100, 16);
    drive(pace, at, 26, 60);
    expect(down).not.toHaveBeenCalled();
  });

  it('does not mistake a pause for a slow frame', () => {
    const down = vi.fn();
    const pace = watchPace(0, down);
    pace.start();
    for (let i = 0; i < 200; i++) pace.frame(1000 + i * 600);
    expect(down).not.toHaveBeenCalled();
  });
});

describe('sharpness', () => {
  it('matches the screen of a phone and is capped at twice', () => {
    expect(pixelRatio(0, 390, 844, 2)).toBe(2);
    expect(pixelRatio(0, 390, 844, 3)).toBe(2);
    expect(pixelRatio(0, 1280, 800, 1)).toBe(1);
  });

  it('draws less on a big dense screen', () => {
    const ratio = pixelRatio(0, 2560, 1440, 2);
    expect(ratio).toBeLessThan(1.05);
    expect(ratio).toBeGreaterThanOrEqual(1);
  });

  it('gets cheaper with every step down to simple buildings', () => {
    const pixels = ([0, 1, 2] as Level[]).map((level) => pixelRatio(level, 390, 844, 3));
    expect(pixels[1]).toBeLessThan(pixels[0] as number);
    expect(pixels[2]).toBeLessThanOrEqual(pixels[1] as number);
  });

  it('never goes under the screen of an old monitor', () => {
    for (const level of [0, 1, 2, 3] as Level[]) expect(pixelRatio(level, 3840, 2160, 1)).toBe(1);
  });
});

describe('memory', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lasts for the visit', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    expect(savedLevel()).toBe(0);
    saveLevel(2);
    expect(savedLevel()).toBe(2);
    store.clear();
    store.set('map-level', 'nonsense');
    expect(savedLevel()).toBe(0);
  });

  it('is not needed', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => saveLevel(1)).not.toThrow();
    expect(savedLevel()).toBe(0);
  });
});
