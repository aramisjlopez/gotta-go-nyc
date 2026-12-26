import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const cache = join(import.meta.dirname, '../../.cache/geo');

/**
 * Download once, then read from `.cache/geo` (git ignores it). Pass `--fresh` on the command line to ask again.
 * Requests to one site go one after another, because every caller awaits. With `form` it is sent as a POST.
 */
export async function download(name: string, url: string, form?: Record<string, string>): Promise<string> {
  const file = join(cache, name);
  if (!process.argv.includes('--fresh')) {
    try {
      return await readFile(file, 'utf8');
    } catch {}
  }
  const response = await fetch(url, {
    headers: { 'user-agent': 'gotta-go-nyc-data/2.0', accept: 'application/json' },
    ...(form && { method: 'POST', body: new URLSearchParams(form) }),
  });
  if (!response.ok) throw new Error(`${response.status} from ${url.slice(0, 200)}`);
  const text = await response.text();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  return text;
}

export async function downloadJson<T>(name: string, url: string, form?: Record<string, string>): Promise<T> {
  return JSON.parse(await download(name, url, form)) as T;
}
