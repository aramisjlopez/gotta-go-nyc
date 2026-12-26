/** Writes the numbers in `docs/AUDIT.md`, between its markers. The words around them are written by hand. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Built } from './build.ts';

const DOC = 'docs/AUDIT.md';

export function writeAudit(built: Built): void {
  if (!existsSync(DOC)) return;
  const text = readFileSync(DOC, 'utf8');
  const table = [...built.audit.counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([what, who]) => `| ${what} | ${who.length} |`)
    .join('\n');
  const next = text.replace(
    /(<!-- numbers:start -->\n)[\s\S]*?(<!-- numbers:end -->)/,
    (_, start: string, end: string) => `${start}| What | Places |\n| --- | ---: |\n${table}\n${end}`,
  );
  if (next !== text) writeFileSync(DOC, next);
}
