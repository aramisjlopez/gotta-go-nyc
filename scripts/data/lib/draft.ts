import type { Place } from '../../../src/lib/types.ts';

/** A place on its way to `places.json`: everything the sources say, before it has an id, a neighborhood or a subway stop. */
export interface Draft extends Omit<Place, 'id' | 'borough' | 'hood' | 'subway' | 'updated'> {
  /** What the source calls it, so a corrected name still finds its old id. */
  keys: string[];
  /** The Parks Department's property number, such as `M010-ZN20`. */
  prop?: string;
  /** The city lists it as open for part of the year only. */
  seasonal?: boolean;
  /** Set when the id is decided already: a spot file, named after its place. */
  id?: string;
  /** The name exactly as the source has it, for the audit. */
  raw?: string;
}

/** Everything the audit counts. Each list holds the names of the places concerned, so the numbers can be checked. */
export class Audit {
  readonly counts = new Map<string, string[]>();

  note(what: string, who: string): void {
    const list = this.counts.get(what) ?? [];
    list.push(who);
    this.counts.set(what, list);
  }

  count(what: string): number {
    return this.counts.get(what)?.length ?? 0;
  }

  list(what: string): string[] {
    return [...(this.counts.get(what) ?? [])].sort();
  }
}

export function groupBy<T>(list: Iterable<T>, key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}
