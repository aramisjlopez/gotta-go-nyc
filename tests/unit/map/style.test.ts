import { readFileSync } from 'node:fs';
import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { DAY, NIGHT, type Palette } from '../../../src/map/palette.ts';
import { clusterSize, isLive, LOOKS, liftOf, MARK, PIN_SCALE } from '../../../src/map/pins.ts';
import { buildStyle, type Detail, shortName } from '../../../src/map/style.ts';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const themes = ['light', 'dark'] as const;
const details: Detail[] = ['full', 'simple', 'none'];

describe('the style', () => {
  for (const theme of themes) {
    for (const detail of details) {
      it(`is valid: ${theme}, ${detail} buildings`, () => {
        const problems = validateStyleMin(buildStyle({ theme, detail }));
        expect(problems.map(({ message }) => message)).toEqual([]);
      });
    }
  }

  it('has the same layers day and night, so a switch only changes colors', () => {
    const [day, night] = themes.map((theme) =>
      buildStyle({ theme, detail: 'full' }).layers.map(({ paint: _, ...rest }) => rest),
    );
    expect(night).toEqual(day);
  });

  it('keeps yellow for the way to the bathroom', () => {
    for (const [theme, colors] of [
      ['light', DAY],
      ['dark', NIGHT],
    ] as const) {
      const yellow = buildStyle({ theme, detail: 'full' }).layers.filter((layer) =>
        JSON.stringify(layer.paint ?? {}).includes(colors.go),
      );
      expect(yellow.map(({ id }) => id)).toEqual(['spot']);
    }
  });

  it('draws the pins, the person and the chosen place over the buildings', () => {
    const ids = buildStyle({ theme: 'light', detail: 'full' }).layers.map(({ id }) => id);
    for (const id of ['hint', 'spot', 'pins-quiet', 'pins', 'clusters', 'you', 'chosen']) {
      expect(ids.indexOf(id)).toBeGreaterThan(ids.indexOf('buildings'));
    }
    expect(ids.at(-1)).toBe('chosen');
  });

  it('asks nobody else for fonts or pictures', () => {
    const style = buildStyle({ theme: 'light', detail: 'full' });
    expect(style.glyphs).toBeUndefined();
    expect(style.sprite).toBeUndefined();
  });
});

describe('street names', () => {
  const made = createExpression(shortName, 'layers[0].layout.text-field');
  const short = (name: string) => {
    if (made.result === 'error') throw new Error(made.value.map(({ message }) => message).join());
    return made.value.evaluate({ zoom: 16 }, { type: 'LineString', properties: { name } } as never);
  };

  it.each([
    ['West 29th Street', 'W 29th St'],
    ['East 116th Street', 'E 116th St'],
    ['5th Avenue', '5th Ave'],
    ['Avenue of the Americas', 'Avenue of the Americas'],
    ['East Broadway', 'East Broadway'],
    ['West End Avenue', 'West End Ave'],
    ['Queens Boulevard', 'Queens Blvd'],
    ['Broadway', 'Broadway'],
    ['34th Street–Penn Station', '34th St–Penn Station'],
  ])('%s becomes %s', (long, expected) => {
    expect(short(long)).toBe(expected);
  });
});

describe('the pin', () => {
  it('has the shape of the brand mark', () => {
    const small = read('public/brand/mark-small.svg');
    const full = read('public/brand/mark.svg');
    expect(small).toContain(`d="${MARK.drop}${MARK.hole}"`);
    expect(full).toContain(`d="${MARK.roll}"`);
    expect(full).toContain(`d="${MARK.sheet}"`);
  });

  it('is bigger when you can use the place', () => {
    expect(PIN_SCALE.open).toBeGreaterThan(PIN_SCALE.closed);
    expect(PIN_SCALE.chosen).toBeGreaterThan(PIN_SCALE.open);
    for (const look of LOOKS) expect(liftOf(look)).toBeGreaterThan(0);
  });

  it('knows which places someone could walk into', () => {
    expect(LOOKS.filter(isLive)).toEqual(['open', 'closing', 'maybe']);
  });

  it('comes in three group sizes', () => {
    expect([2, 9, 10, 49, 50, 400].map(clusterSize)).toEqual(['s', 's', 'm', 'm', 'l', 'l']);
  });
});

describe('colors', () => {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const value = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [high, low] = [light(a), light(b)].sort((x, y) => y - x) as [number, number];
    return (high + 0.05) / (low + 0.05);
  };

  for (const [name, colors] of [
    ['day', DAY],
    ['night', NIGHT],
  ] as [string, Palette][]) {
    it(`labels can be read on their halo and on the land by ${name}`, () => {
      for (const label of ['street', 'hood', 'borough', 'parkName', 'station'] as const) {
        expect(contrast(colors[label], colors.halo), label).toBeGreaterThan(4.5);
        expect(contrast(colors[label], colors.land), label).toBeGreaterThan(4.5);
      }
    });
  }

  it('match the interface', () => {
    const tokens = read('src/styles/tokens.css');
    const [day = '', night = ''] = tokens.split(':root[data-theme="dark"]');
    expect(day).toContain(`--go: ${DAY.go};`);
    expect(day).toContain(`--you: ${DAY.you};`);
    expect(day).toContain(`--ink: ${DAY.ink};`);
    expect(night).toContain(`--go: ${NIGHT.go};`);
    expect(night).toContain(`--you: ${NIGHT.you};`);
  });
});
