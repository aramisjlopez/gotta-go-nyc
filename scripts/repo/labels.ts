/**
 * Makes the labels on GitHub match `.github/labels.json`. Safe to run again: it updates what is there and removes nothing.
 *
 *   node scripts/repo/labels.ts [owner/repo]
 *
 * Needs the GitHub command line tool, signed in as someone who can edit labels.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

interface Label {
  name: string;
  color: string;
  description: string;
}

const file = new URL('../../.github/labels.json', import.meta.url);
const labels = JSON.parse(readFileSync(file, 'utf8')) as Label[];
const repo = process.argv[2];

let failed = 0;
for (const { name, color, description } of labels) {
  const args = ['label', 'create', name, '--color', color, '--description', description, '--force'];
  if (repo) args.push('--repo', repo);
  const { status, stderr, error } = spawnSync('gh', args, { encoding: 'utf8', windowsHide: true });
  if (error) {
    console.error(`The GitHub command line tool (gh) did not start: ${error.message}`);
    process.exit(1);
  }
  if (status === 0) console.log(`ok      ${name}`);
  else {
    failed += 1;
    console.error(`failed  ${name}: ${stderr.trim()}`);
  }
}
process.exit(failed ? 1 : 0);
