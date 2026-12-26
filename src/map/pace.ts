/**
 * Keeps the map from working harder than the device can manage. It watches real frame times while a person moves the map
 * and, when they stay slow, gives something up: sharpness first, then small buildings, then all of them.
 *
 * It only ever steps down, one step at a time, and only after two slow stretches in a row. So it can't flip back and
 * forth, and one hiccup while tiles load changes nothing.
 */

export type Level = 0 | 1 | 2 | 3;

export const SLOW = 30;
const STRETCH = 24;
const SETTLE = 900;

export interface Pace {
  /** A person started moving the map. */
  start(): void;
  /** One frame was drawn, at this time in milliseconds. */
  frame(at: number): void;
  readonly level: Level;
}

export function watchPace(level: Level, stepDown: (level: Level) => void): Pace {
  let last = 0;
  let times: number[] = [];
  let slowStretches = 0;
  let quietUntil = 0;

  return {
    get level() {
      return level;
    },
    start() {
      last = 0;
    },
    frame(at) {
      const time = at - last;
      const first = last === 0;
      last = at;
      // A long gap is a pause or a hidden tab, not a slow frame.
      if (first || time > 400 || at < quietUntil || level === 3) return;
      times.push(time);
      if (times.length < STRETCH) return;
      const middle = times.sort((a, b) => a - b)[STRETCH >> 1] ?? 0;
      times = [];
      slowStretches = middle > SLOW ? slowStretches + 1 : 0;
      if (slowStretches < 2) return;
      slowStretches = 0;
      quietUntil = at + SETTLE;
      level = (level + 1) as Level;
      stepDown(level);
    },
  };
}

const KEY = 'map-level';

/** Remembered until the tab closes, so the next page of the visit starts at the right level. */
export function savedLevel(): Level {
  try {
    const saved = Number(sessionStorage.getItem(KEY));
    return saved === 1 || saved === 2 || saved === 3 ? saved : 0;
  } catch {
    return 0;
  }
}

export function saveLevel(level: Level) {
  try {
    sessionStorage.setItem(KEY, String(level));
  } catch {
    // Private windows may refuse. The map then finds the level again.
  }
}

/** The most pixels worth drawing at each level. A 1280 by 800 window is one million. */
const BUDGET: Record<Level, number> = { 0: 3_600_000, 1: 1_500_000, 2: 1_300_000, 3: 1_500_000 };
const SHARPEST: Record<Level, number> = { 0: 2, 1: 1.25, 2: 1.25, 3: 1.5 };

/** Sharp on small screens, and never more than the budget on a big one. */
export function pixelRatio(level: Level, width: number, height: number, screen: number): number {
  const fits = Math.sqrt(BUDGET[level] / Math.max(1, width * height));
  const ratio = Math.min(screen, SHARPEST[level], fits);
  // Under 1 the labels fall apart.
  return Math.max(Math.min(1, screen), Math.round(ratio * 100) / 100);
}
