/**
 * Small helpers for the scripts that run in GitHub Actions.
 *
 * Much of what they handle was typed by strangers. So commands are started without a shell, and strangers' words only
 * enter an issue through `quote()`.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const REPO = process.env.GITHUB_REPOSITORY ?? 'aramisjlopez/gotta-go-nyc';

/** One line, no control or invisible characters, and nothing that points at a person or another site. */
export function plain(text: string, most = 300): string {
  const line = text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]+/gu, ' ')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '(link)')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '(email)')
    .replace(/(?<!\d)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}(?!\d)/g, '(phone)')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
}

/** Someone's words as inline code. In there GitHub makes no links, no mentions, no references and no formatting. */
export function quote(text: string, most?: number): string {
  const line = plain(text, most).replaceAll('`', "'");
  return line ? `\`${line}\`` : '(nothing)';
}

/** The end of a program's output, in a block that its own text cannot close. */
export function codeBlock(text: string, lines = 60): string {
  const tail = text.replaceAll('\r', '').trimEnd().split('\n').slice(-lines).join('\n').replaceAll('```', "'''");
  return `\`\`\`text\n${tail}\n\`\`\``;
}

export function gh(args: string[]): string {
  return execFileSync('gh', args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

export function git(...args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

/** Long text travels in a file, never on the command line. */
export function textFile(text: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'gotta-go-')), 'text.md');
  writeFileSync(file, text);
  return file;
}

/** A result for the next steps of the workflow. Our own words only: one line, no surprises. */
export function output(name: string, value: string): void {
  const line = `${name}=${value.replace(/[\r\n]+/g, ' ')}`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
  else console.log(line);
}

/** What a person sees at the top of the run. */
export function summary(markdown: string): void {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

/** Commits as the workflow itself, not as the person who happened to press a button. */
export function asRobot(): void {
  git('config', 'user.name', 'github-actions[bot]');
  git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
}

/**
 * Keeps one open issue per label instead of a new one every day: the first time it opens one, after that it adds a
 * comment. Returns the address.
 */
export function tellMaintainers(label: string, title: string, body: string): string {
  const open = JSON.parse(
    gh(['issue', 'list', '--repo', REPO, '--state', 'open', '--label', label, '--limit', '1', '--json', 'number']),
  ) as { number: number }[];
  const file = textFile(body);
  const first = open[0];
  return first
    ? gh(['issue', 'comment', String(first.number), '--repo', REPO, '--body-file', file])
    : gh(['issue', 'create', '--repo', REPO, '--title', title, '--label', label, '--body-file', file]);
}
