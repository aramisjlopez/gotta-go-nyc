import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isFixed, mapFile, trim } from '../../../src/sw/tiles.ts';
import { FakeCache } from './fakes.ts';

const TILE = 'https://tiles.openfreemap.org/planet/20261220_080001_pt/14/4825/6157.pbf';
const INDEX = 'https://tiles.openfreemap.org/planet';
const HOUR = 3_600_000;

let cache: FakeCache;
let work: Promise<unknown>[];
let network: ReturnType<typeof vi.fn<(request: Request) => Promise<Response>>>;

beforeEach(() => {
  cache = new FakeCache();
  work = [];
  network = vi.fn(async () => new Response(new Uint8Array(1000)));
});

async function ask(url: string, now = 0): Promise<Response> {
  const response = await mapFile({
    request: new Request(url),
    cache: cache as unknown as Cache,
    fetch: network,
    later: (promise) => work.push(promise),
    now,
  });
  while (work.length) await work.shift();
  return response;
}

const offline = () => Promise.reject(new TypeError('Failed to fetch'));

describe('map tiles', () => {
  it('are asked for once, and are there when the signal is gone', async () => {
    await ask(TILE);
    network.mockImplementation(offline);
    expect((await (await ask(TILE)).arrayBuffer()).byteLength).toBe(1000);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('that failed are not kept', async () => {
    network.mockResolvedValueOnce(new Response('gone', { status: 404 }));
    expect((await ask(TILE)).status).toBe(404);
    expect(cache.entries.size).toBe(0);
    network.mockImplementation(offline);
    await expect(ask(TILE)).rejects.toThrow('Failed to fetch');
  });

  it('make room for new ones, oldest first', async () => {
    for (let i = 0; i < 10; i += 1) await ask(TILE.replace('6157', String(i)));
    expect(await trim(cache as unknown as Cache, 5500, 100)).toBe(5);
    expect([...cache.entries.keys()].map((url) => url.match(/(\d+)\.pbf/)?.[1])).toEqual(['5', '6', '7', '8', '9']);
    expect(await trim(cache as unknown as Cache, 1e9, 2)).toBe(3);
    expect(await trim(cache as unknown as Cache, 1e9, 2)).toBe(0);
  });
});

describe('the list of tiles', () => {
  it('comes from the phone at once and is refreshed behind it', async () => {
    network.mockResolvedValueOnce(Response.json({ week: 1 }));
    await ask(INDEX, 0);
    network.mockResolvedValueOnce(Response.json({ week: 2 }));
    expect(await (await ask(INDEX, HOUR)).json()).toEqual({ week: 1 });
    expect(await (await ask(INDEX, 2 * HOUR)).json()).toEqual({ week: 2 });
  });

  it('is asked for first when it is old: its tiles may be gone', async () => {
    network.mockResolvedValueOnce(Response.json({ week: 1 }));
    await ask(INDEX, 0);
    network.mockResolvedValueOnce(Response.json({ week: 9 }));
    expect(await (await ask(INDEX, 60 * 24 * HOUR)).json()).toEqual({ week: 9 });
  });

  it('is better old than missing', async () => {
    network.mockResolvedValueOnce(Response.json({ week: 1 }));
    await ask(INDEX, 0);
    network.mockImplementation(offline);
    expect(await (await ask(INDEX, 60 * 24 * HOUR)).json()).toEqual({ week: 1 });
    network.mockResolvedValue(new Response('busy', { status: 503 }));
    expect(await (await ask(INDEX, 60 * 24 * HOUR)).json()).toEqual({ week: 1 });
  });
});

describe('isFixed', () => {
  it('knows what never changes from what does', () => {
    expect(isFixed(new URL(TILE))).toBe(true);
    expect(isFixed(new URL('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf'))).toBe(true);
    expect(isFixed(new URL('https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json'))).toBe(true);
    expect(isFixed(new URL(INDEX))).toBe(false);
    expect(isFixed(new URL('https://tiles.openfreemap.org/styles/positron'))).toBe(false);
  });
});
