import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { write } from '../../../scripts/geo/streets.ts';
import {
  haveStreets,
  loadStreets,
  numbers,
  reachFrom,
  type StreetsFile,
  setStreets,
} from '../../../src/lib/streets.ts';

const file = JSON.parse(readFileSync('public/data/streets.json', 'utf8')) as StreetsFile;

describe('numbers as text', () => {
  it('come back the way they went in', () => {
    const plain = [0, 1, 79, 80, 170, 171, 989, 990, 991, 9_270, 9_271, 60_000, 754_560];
    expect([...numbers(write(plain))]).toEqual(plain);
    const signed = [0, -1, 1, -40, 40, 41, -495, 495, -30_000, 30_000];
    expect([...numbers(write(signed, true), true)]).toEqual(signed);
  });
  it('need nothing that JSON has to escape', () => {
    const text = write(Array.from({ length: 3_000 }, (_, i) => i * 7));
    expect(JSON.stringify(text)).toHaveLength(text.length + 2);
  });
});

describe('the street file', () => {
  it('holds as many links as lengths, and stays small enough for a phone', () => {
    const links = numbers(file.links);
    expect(numbers(file.x, true)).toHaveLength(file.corners);
    expect(numbers(file.y, true)).toHaveLength(file.corners);
    expect(numbers(file.extra)).toHaveLength(links.length - file.corners);
    expect(JSON.stringify(file).length).toBeLessThan(400_000);
  });
});

describe('reach', () => {
  beforeAll(() => setStreets(file));
  afterAll(() => setStreets(null));
  const timesSquare = { lat: 40.7559, lon: -73.9871 };
  const bryantPark = { lat: 40.7539, lon: -73.9837 };

  it('looks no farther than it is asked to, and picks up where it stopped', () => {
    const reach = reachFrom(timesSquare);
    reach?.look(150);
    expect(reach?.to(bryantPark)).toBeNull();
    reach?.look(1_000);
    const way = reach?.to(bryantPark);
    expect(way?.meters).toBeGreaterThan(350);
    expect(way?.meters).toBeLessThan(600);
    expect(way?.water).toBe(false);
  });
  it('is remembered while they stand still', () => {
    expect(reachFrom({ ...timesSquare })).toBe(reachFrom({ ...timesSquare }));
    expect(reachFrom(bryantPark)).not.toBe(reachFrom(timesSquare));
  });
  it('knows no way from the middle of the sea', () => {
    expect(reachFrom({ lat: 40.5, lon: -73.85 })).toBeNull();
  });
  it('gives the same distance there and back', () => {
    const there = reachFrom(timesSquare);
    there?.look(2_000);
    const out = there?.to(bryantPark)?.meters ?? 0;
    const back = reachFrom(bryantPark);
    back?.look(2_000);
    expect(back?.to(timesSquare)?.meters).toBeCloseTo(out, -1);
  });
});

describe('loadStreets', () => {
  it('asks once, and again only after it failed', async () => {
    const fetches = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetches);
    try {
      fetches.mockRejectedValueOnce(new TypeError('offline'));
      await expect(loadStreets()).rejects.toThrow('offline');
      expect(haveStreets()).toBe(false);
      fetches.mockResolvedValueOnce(new Response(JSON.stringify(file)));
      await Promise.all([loadStreets(), loadStreets()]);
      expect(haveStreets()).toBe(true);
      expect(fetches).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      setStreets(null);
    }
  });
});
