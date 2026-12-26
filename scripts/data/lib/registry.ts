/**
 * Ids are part of people's links and saved places, so one that has been published keeps meaning the same door, even
 * when its name or pin is corrected later. `data/ids.json` remembers them. It is written by the build, never by hand.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Draft } from './draft.ts';
import { meters } from './geo.ts';
import { bare, slug } from './text.ts';

export interface Entry {
  name: string;
  lat: number;
  lon: number;
  /** What each source calls it. */
  keys: string[];
  added: string;
  /** The day no source listed it any more. */
  gone?: string;
}

export type Registry = Record<string, Entry>;

export const REGISTRY = 'data/ids.json';

export const readRegistry = (file = REGISTRY): Registry =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Registry) : {};

/** One line per place, so a change reads as one line. */
export const registryText = (registry: Registry): string =>
  `{\n${Object.keys(registry)
    .sort()
    .map((id) => `${JSON.stringify(id)}:${JSON.stringify(registry[id])}`)
    .join(',\n')}\n}\n`;

/**
 * Gives every draft its id: the one it had, found by what its source calls it, then by name nearby, then by standing
 * on the same spot. Only a place never seen before gets a new one, from its name.
 */
export function assignIds<T extends Draft & { hood: string }>(
  drafts: T[],
  registry: Registry,
  today: string,
): Map<string, T> {
  const out = new Map<string, T>();
  const byKey = new Map(Object.entries(registry).flatMap(([id, e]) => e.keys.map((key) => [key, id] as const)));
  const waiting = new Set(drafts);
  const claim = (id: string, draft: T) => {
    if (out.has(id)) return false;
    out.set(id, draft);
    waiting.delete(draft);
    return true;
  };

  for (const draft of [...waiting]) if (draft.id) claim(draft.id, draft);
  for (const draft of [...waiting]) {
    const id = draft.keys.map((key) => byKey.get(key)).find((found) => found && !out.has(found));
    if (id) claim(id, draft);
  }
  const near = (draft: Draft, reach: number, test: (e: Entry) => boolean) =>
    Object.entries(registry)
      .filter(([id, e]) => !out.has(id) && meters(draft, e) <= reach && test(e))
      .sort(([, a], [, b]) => meters(draft, a) - meters(draft, b))[0]?.[0];
  for (const draft of [...waiting]) {
    const id = near(draft, 300, (e) => bare(e.name) === bare(draft.name));
    if (id) claim(id, draft);
  }
  for (const draft of [...waiting]) {
    const prefix = draft.keys[0]?.split(':')[0];
    const id = near(draft, 25, (e) => e.keys.some((key) => key.split(':')[0] === prefix));
    if (id) claim(id, draft);
  }
  for (const draft of [...waiting]) {
    const base = slug(draft.name);
    const free = (id: string) => !out.has(id) && !registry[id];
    const options = [base, `${base}-${slug(draft.hood)}`];
    for (let n = 2; n < 50; n++) options.push(`${base}-${n}`);
    claim(options.find(free) ?? `${base}-${draft.keys[0]}`, draft);
  }

  for (const [id, draft] of out) {
    const { gone: _, ...known } = registry[id] ?? { added: today, keys: [] };
    registry[id] = {
      name: draft.name,
      lat: draft.lat,
      lon: draft.lon,
      keys: [...new Set([...known.keys, ...draft.keys])].sort(),
      added: known.added,
    };
  }
  for (const [id, entry] of Object.entries(registry)) if (!out.has(id)) entry.gone ??= today;
  return out;
}
