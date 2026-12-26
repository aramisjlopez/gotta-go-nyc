/**
 * The daily refresh, as GitHub Actions runs it: read the sources again, check the result, and commit it when it is news.
 *
 * When the checks refuse the result, the old list stays and one issue asks a person to look. A list that is a day old
 * helps more than a broken one.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { PlacesFile } from '../../src/lib/types.ts';
import { compare } from './changes.ts';
import { asRobot, codeBlock, gh, git, output, REPO, summary, tellMaintainers, textFile } from './github.ts';

const LIST = 'public/data/places.json';
const LABEL = 'data refresh';
/** With nothing new, commit the newer dates this often. The app shows when a place was last checked, and that should be true. */
const DATES_EVERY = 7 * 24 * 60 * 60_000;

const read = () => JSON.parse(readFileSync(LIST, 'utf8')) as PlacesFile;

function run(...args: string[]): { ok: boolean; log: string } {
  console.log(`\n> npm ${args.join(' ')}`);
  const { status, stdout, stderr } = spawnSync('npm', args, { encoding: 'utf8', timeout: 20 * 60_000 });
  const log = `${stdout ?? ''}${stderr ?? ''}`;
  console.log(log);
  return { ok: status === 0, log };
}

const before = read();
const runPage = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID ?? ''}`;

let refused: { what: string; log: string } | null = null;
for (const [what, args] of [
  ['Reading the sources', ['run', 'data', '--', '--refresh']],
  ['Checking the result', ['run', 'data:check']],
] as const) {
  const { ok, log } = run(...args);
  if (ok) continue;
  refused = { what, log };
  break;
}

if (refused) {
  summary(`${refused.what} failed. The list was not changed.\n\n${codeBlock(refused.log, 40)}`);
  tellMaintainers(
    LABEL,
    'The daily refresh stopped',
    [
      `${refused.what} failed, so the list stays as it was. People still see the last good one.`,
      codeBlock(refused.log),
      `[The whole run](${runPage}). To try it yourself: \`npm run data -- --refresh\`, then \`npm run data:check\`.`,
      'This issue closes by itself when a refresh works again.',
    ].join('\n\n'),
  );
  output('committed', 'no');
  process.exit(1);
}

const after = read();
const changes = compare(before, after);
summary(`### ${changes.title}\n\n${changes.body}`);

const old = Date.now() - Date.parse(before.generated) > DATES_EVERY;
const worth = changes.size === 'real' || (changes.size === 'dates' && old);
if (worth) {
  asRobot();
  git('add', '--all', '--', 'public/data', 'data');
  git('commit', '--file', textFile(`${changes.title}\n\n${changes.body}\n`));
  try {
    git('push');
  } catch {
    // Someone merged while we were reading. Their change and ours are in different files, or this fails and says so.
    git('pull', '--rebase');
    git('push');
  }
}
output('committed', worth ? 'yes' : 'no');

for (const { number } of JSON.parse(
  gh(['issue', 'list', '--repo', REPO, '--state', 'open', '--label', LABEL, '--json', 'number']),
) as { number: number }[]) {
  gh(['issue', 'close', String(number), '--repo', REPO, '--comment', `It works again: ${runPage}`]);
}
