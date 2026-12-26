import { describe, expect, it } from 'vitest';
import { CITY } from '../../../src/map/config.ts';
import {
  type Box,
  boroughs,
  claim,
  hoodsIn,
  marksIn,
  type SearchFile,
  stationsIn,
  waters,
} from '../../../src/map/names.ts';
import { namesData } from '../../../src/map/style.ts';

const file: SearchFile = {
  stations: [
    ['1', 'Fulton St', 'A C', 40.7102, -74.0076, 'M'],
    ['2', 'Fulton St', '4 5', 40.7104, -74.0095, 'M'],
    ['3', 'Fulton St', 'G', 40.6871, -73.9754, 'B'],
  ],
  hoods: [
    ['Harlem', 40.8116, -73.9465, 'M', 3],
    ['Inwood', 40.8677, -73.9212, 'M', 2],
    ['Dimes Square', 40.7149, -73.9915, 'M', 1],
  ],
  landmarks: [
    ['Empire State Building', 40.7484, -73.9857, 'M', 9],
    ['Yankee Stadium', 40.8296, -73.9262, 'X', 7],
    ['Joker Stairs', 40.8359, -73.9241, 'X', 5],
    ['Central Park', 40.7826, -73.9656, 'M', 9],
  ],
};

describe('names on the map', () => {
  it('shows the best known neighborhoods first', () => {
    const [harlem, inwood, dimes] = hoodsIn(file);
    expect(harlem?.from).toBeLessThan(inwood?.from ?? 0);
    expect(inwood?.from).toBeLessThan(dimes?.from ?? 0);
  });

  it('keeps to the main landmarks, and leaves parks and stations to their own labels', () => {
    expect(marksIn(file).map(({ name }) => name)).toEqual(['Empire State Building', 'Yankee Stadium']);
  });

  it('puts up one sign for a station with several platforms, but not for two far apart', () => {
    expect(stationsIn(file)).toHaveLength(2);
  });

  it('keeps our own names near the city', () => {
    for (const { name, lat, lon, line } of [...boroughs(), ...waters()]) {
      for (const [x, y] of line ?? [[lon, lat]]) {
        expect(x, name).toBeGreaterThan(CITY.west - 0.1);
        expect(x, name).toBeLessThan(CITY.east + 0.1);
        expect(y, name).toBeGreaterThan(CITY.south - 0.1);
        expect(y, name).toBeLessThan(CITY.north + 0.1);
      }
    }
  });

  it('turns rivers into lines and the rest into points', () => {
    const { features } = namesData(waters());
    expect(new Set(features.map(({ geometry }) => geometry.type))).toEqual(new Set(['LineString', 'Point']));
    expect(features.every(({ properties }) => !('line' in properties))).toBe(true);
  });
});

describe('claim', () => {
  const box = (left: number, top: number): Box => ({ left, top, right: left + 10, bottom: top + 10 });

  it('gives a spot to whoever comes first', () => {
    const placed: Box[] = [];
    expect(claim(placed, box(0, 0))).toBe(true);
    expect(claim(placed, box(5, 5))).toBe(false);
    expect(claim(placed, box(20, 0))).toBe(true);
    expect(placed).toHaveLength(2);
  });
});
