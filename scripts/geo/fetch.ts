import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const cache = join(import.meta.dirname, '../../.cache/geo');

/**
 * Download once, then read from `.cache/geo` (git ignores it). Pass `--fresh` on the command line to ask again.
 * Requests to one site go one after another, because every caller awaits.
 */
export async function download(name: string, url: string): Promise<string> {
  const file = join(cache, name);
  if (!process.argv.includes('--fresh')) {
    try {
      return await readFile(file, 'utf8');
    } catch {}
  }
  const response = await fetch(url, { headers: { 'user-agent': 'gotta-go-nyc-data/2.0' } });
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  const text = await response.text();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  return text;
}

export async function downloadJson<T>(name: string, url: string): Promise<T> {
  return JSON.parse(await download(name, url)) as T;
}
