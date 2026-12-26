import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_ORIGINS } from '../../../scripts/site/worker.ts';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const workflows = readdirSync(new URL('.github/workflows', root)).map((name) => ({
  name,
  text: read(`.github/workflows/${name}`),
}));

describe('workflows', () => {
  it.each(workflows)('$name uses actions by commit, with the version beside it', ({ text }) => {
    const used = [...text.matchAll(/^\s*-?\s*uses: (.+)$/gm)].map((match) => match[1] as string);
    expect(used.length).toBeGreaterThan(0);
    for (const action of used) {
      if (!action.startsWith('./')) expect(action).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    }
  });

  it.each(workflows)('$name says what it may do', ({ text }) => {
    expect(text).toMatch(/^permissions:( \{\}|\n {2}contents: read)$/m);
    expect(text).not.toContain('write-all');
    expect(text).not.toContain('pull_request_target');
  });

  it.each(workflows)('$name never puts words from strangers into a command', ({ text }) => {
    for (const [, inside] of text.matchAll(/\$\{\{(.+?)\}\}/g)) {
      expect(inside).not.toMatch(/\.(title|body|head_ref|head\.ref|message|login|name)\b(?!\s*==)/);
    }
    // Commands read what they need from the environment, so nothing is pasted into them.
    for (const [, command] of text.matchAll(/^\s*(?:- )?run: (?!\|)(.+)$/gm)) expect(command).not.toContain('${{');
  });
});

describe('the security headers', () => {
  const headers = read('public/_headers');
  const policy = headers.match(/Content-Security-Policy: (.+)/)?.[1] ?? '';
  const part = (name: string) => policy.match(new RegExp(`${name} ([^;]+)`))?.[1]?.split(' ') ?? [];

  it('let the map load, and no scripts from anywhere else', () => {
    for (const origin of MAP_ORIGINS) {
      expect(part('connect-src')).toContain(origin);
      expect(part('img-src')).toContain(origin);
    }
    expect(part('script-src')).toEqual(["'self'", 'INLINE_SCRIPT_HASH']);
    expect(part('default-src')).toEqual(["'none'"]);
    expect(policy).not.toContain('unsafe');
    expect(policy).not.toContain('*');
  });

  it('let the data feed and the address search through', () => {
    const allowed = part('connect-src');
    const data = read('src/lib/data.ts').match(/https:\/\/[^/']+/g) ?? [];
    expect(data.length).toBeGreaterThan(0);
    for (const origin of data) expect(allowed).toContain(origin);
    expect(allowed).toContain('https://geosearch.planninglabs.nyc');
  });

  it('run code on the server for the API only', () => {
    expect(JSON.parse(read('public/_routes.json'))).toEqual({ version: 1, include: ['/api/*'], exclude: [] });
  });
});

describe('the app manifest', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
    icons: { src: string; sizes: string }[];
    shortcuts: { url: string; icons: { src: string; sizes: string }[] }[];
  };

  it('names pictures that exist and have the size it says', () => {
    const icons = [...manifest.icons, ...manifest.shortcuts.flatMap((shortcut) => shortcut.icons)];
    for (const { src, sizes } of icons) {
      const file = readFileSync(new URL(`public/${src}`, root));
      if (!src.endsWith('.png')) continue;
      expect(`${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`, src).toBe(sizes);
    }
    expect(manifest.shortcuts[0]?.url).toBe('./?now');
  });
});
