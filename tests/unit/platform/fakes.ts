import type { Place, PlacesFile } from '../../../src/lib/types.ts';

/** A Cache in memory, in the order things were put in, like the real one. */
export class FakeCache {
  readonly entries = new Map<string, Response>();

  #url(request: RequestInfo | URL): string {
    return new URL(typeof request === 'string' ? request : 'url' in request ? request.url : request.href, ORIGIN).href;
  }
  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    return this.entries.get(this.#url(request))?.clone();
  }
  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    this.entries.set(this.#url(request), response);
  }
  async delete(request: RequestInfo | URL): Promise<boolean> {
    return this.entries.delete(this.#url(request));
  }
  async keys(): Promise<Request[]> {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
}

export const ORIGIN = 'https://gottagonyc.pages.dev';

export function fakeCaches(): CacheStorage & { stores: Map<string, FakeCache> } {
  const stores = new Map<string, FakeCache>();
  return {
    stores,
    async open(name: string) {
      const store = stores.get(name) ?? new FakeCache();
      stores.set(name, store);
      return store;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  } as unknown as CacheStorage & { stores: Map<string, FakeCache> };
}

export function place(id: string, more: Partial<Place> = {}): Place {
  return {
    id,
    name: id,
    kind: 'park',
    lat: 40.7536,
    lon: -73.9832,
    borough: 'Manhattan',
    hood: 'Midtown',
    access: 'walk-in',
    status: 'open',
    hours: null,
    stepFree: null,
    changing: null,
    gender: null,
    period: null,
    trust: 'official',
    sources: [{ id: 'nyc-restrooms', url: 'https://data.cityofnewyork.us/d/i7jb-7jku', checked: '2026-11-04' }],
    updated: '2026-11-04',
    ...more,
  };
}

export function placesFile(generated: string, places: Place[]): PlacesFile {
  return { version: 1, generated, sources: [], places };
}
