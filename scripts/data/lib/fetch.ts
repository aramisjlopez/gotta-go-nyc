/**
 * Polite downloads. Every answer is kept under `.cache/data/`, so a second run costs the sources nothing, and no
 * site ever gets more than one request at a time from us.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { todayInNewYork } from './text.ts';

const USER_AGENT = 'gotta-go-nyc-data/2.0';
const CACHE = join(import.meta.dirname, '..', '..', '..', '.cache', 'data');

export class SourceError extends Error {
  override name = 'SourceError';
}

/** `--refresh` asks every source again. Without it, whatever is in the cache is used. */
export const settings = { refresh: false };

const lastCall = new Map<string, Promise<unknown>>();

/** One request at a time per site, with a short breath in between. */
function inTurn<T>(host: string, job: () => Promise<T>): Promise<T> {
  const before = lastCall.get(host) ?? Promise.resolve();
  const mine = before.then(job, job);
  lastCall.set(
    host,
    mine.then(
      () => pause(150),
      () => pause(150),
    ),
  );
  return mine;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Download {
  text: string;
  /** `YYYY-MM-DD`: the day we asked. */
  day: string;
}

export async function download(
  name: string,
  url: string,
  init?: { body?: string; timeout?: number },
): Promise<Download> {
  const file = join(CACHE, name);
  const note = `${file}.meta.json`;
  if (!settings.refresh) {
    try {
      const meta = JSON.parse(await readFile(note, 'utf8')) as { url: string; body?: string; day: string };
      if (meta.url === url && meta.body === init?.body) return { text: await readFile(file, 'utf8'), day: meta.day };
    } catch {
      // Not in the cache yet.
    }
  }
  const text = await inTurn(new URL(url).host, () => ask(name, url, init));
  const day = todayInNewYork();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  await writeFile(note, JSON.stringify({ url, body: init?.body, day }));
  return { text, day };
}

async function ask(name: string, url: string, init?: { body?: string; timeout?: number }): Promise<string> {
  let reason = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) await pause(attempt * attempt * 1500);
    try {
      const response = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json, text/html;q=0.9, */*;q=0.5' },
        signal: AbortSignal.timeout(init?.timeout ?? 60_000),
        ...(init?.body !== undefined && { method: 'POST', body: init.body }),
      });
      if (response.ok) return await response.text();
      reason = `it answered ${response.status}`;
      // A site that says no means no: asking again would only be rude.
      if (response.status === 401 || response.status === 403) break;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
  }
  throw new SourceError(`${name}: could not read ${url} (${reason}).`);
}

export async function downloadJson<T>(
  name: string,
  url: string,
  init?: { body?: string; timeout?: number },
): Promise<{ data: T; day: string }> {
  const { text, day } = await download(name, url, init);
  try {
    return { data: JSON.parse(text) as T, day };
  } catch {
    throw new SourceError(`${name}: ${url} did not send JSON. It starts with: ${text.slice(0, 80)}`);
  }
}

/** Rows of a Socrata dataset (NYC Open Data, data.ny.gov) plus the day its owner last changed it. */
export async function dataset<T>(
  site: 'data.cityofnewyork.us' | 'data.ny.gov',
  id: string,
  query: Record<string, string> = {},
): Promise<{ rows: T[]; updated: string }> {
  const search = new URLSearchParams({ $limit: '200000', ...query });
  const key = Object.keys(query).length ? `-${hash(search.toString())}` : '';
  const [{ data: rows }, { data: about }] = await Promise.all([
    downloadJson<T[]>(`${id}${key}.json`, `https://${site}/resource/${id}.json?${search}`, { timeout: 120_000 }),
    downloadJson<{ rowsUpdatedAt: number }>(`${id}-about.json`, `https://${site}/api/views/${id}.json`),
  ]);
  return { rows, updated: new Date(about.rowsUpdatedAt * 1000).toISOString().slice(0, 10) };
}

export function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (h * 33) ^ text.charCodeAt(i);
  return (h >>> 0).toString(36);
}
