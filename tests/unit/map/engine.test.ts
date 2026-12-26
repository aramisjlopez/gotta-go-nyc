import { describe, expect, it } from 'vitest';
import { samePins } from '../../../src/map/engine.ts';
import type { MapPin } from '../../../src/map/index.ts';

const pin = (id: string, state: MapPin['state'] = 'open'): MapPin => ({
  id,
  state,
  kind: 'park',
  lat: 40.7536,
  lon: -73.9832,
  label: id,
});

describe('samePins', () => {
  it('ignores the order, which changes with every step a person takes', () => {
    expect(samePins([pin('a'), pin('b'), pin('c')], [pin('c'), pin('a'), pin('b')])).toBe(true);
  });

  it('notices a door that opened, a place that left and one that came', () => {
    expect(samePins([pin('a'), pin('b')], [pin('a'), pin('b', 'closed')])).toBe(false);
    expect(samePins([pin('a'), pin('b')], [pin('a')])).toBe(false);
    expect(samePins([pin('a'), pin('b')], [pin('a'), pin('c')])).toBe(false);
  });

  it('notices a place that moved or got another name', () => {
    expect(samePins([pin('a')], [{ ...pin('a'), lat: 40.7537 }])).toBe(false);
    expect(samePins([pin('a')], [{ ...pin('a'), label: 'A' }])).toBe(false);
  });
});
