import { keepLetter, post, sendWaiting } from './outbox.ts';
import type { LatLon, Place, ReportKind, ReportSummary } from './types.ts';

/**
 * What people say about a place: "it was open", "it was closed".
 *
 * There may be no signal, and a copy of this site may have no server at all. Nothing here throws:
 *
 * - `sent`: it arrived, and the next person sees it.
 * - `queued`: it waits on the phone and goes out by itself.
 * - `failed`: it can't be sent from here. Offer `reportLink()` or `suggestionLink()`, a GitHub form that is already filled in.
 */
export type Outcome = 'sent' | 'queued' | 'failed';

const BASE = import.meta.env.BASE_URL;
const REPO = 'https://github.com/aramisjlopez/gotta-go-nyc';

/** Ask again after this long, and not sooner. Requests are limited and other people need them too. */
const FRESH = 5 * 60_000;
/** The server looks back this far. A summary from before a long pause may hold older ones. */
const WINDOW = 48 * 60 * 60_000;

const memo: { at: number; reports: Record<string, ReportSummary> } = { at: 0, reports: {} };
let asking: Promise<Record<string, ReportSummary>> | null = null;
let noServer = false;
let listening = false;

/** Things that waited for a signal leave when there is one. */
function listen(): void {
  if (listening || typeof addEventListener === 'undefined') return;
  listening = true;
  const flush = () => {
    if (navigator.onLine && !noServer) void sendWaiting(BASE).catch(() => {});
  };
  addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && flush());
  flush();
}

const count = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.floor(value) : 0);

function read(value: unknown, now: number): Record<string, ReportSummary> {
  const reports: Record<string, ReportSummary> = {};
  if (typeof value !== 'object' || value === null) return reports;
  for (const [id, row] of Object.entries(value as Record<string, Partial<ReportSummary> | null>)) {
    if (typeof row?.last !== 'string' || !(now - Date.parse(row.last) < WINDOW)) continue;
    const { open, closed, dirty, wrong, last } = row;
    reports[id] = { open: count(open), closed: count(closed), dirty: count(dirty), wrong: count(wrong), last };
  }
  return reports;
}

/**
 * What people reported in the last two days, by place id. Call it as often as you like: it asks the server once in five
 * minutes at most. No signal or no server means an empty list, or the last one.
 */
export async function loadReports(): Promise<Record<string, ReportSummary>> {
  listen();
  if (asking) return asking;
  const now = Date.now();
  if (noServer || now - memo.at < FRESH) return memo.reports;
  asking = (async () => {
    memo.at = now;
    try {
      const response = await fetch(`${BASE}api/reports`, { signal: AbortSignal.timeout(8000) });
      const ours = response.headers.get('content-type')?.includes('json');
      if (response.status === 501 || response.status === 404 || (response.ok && !ours)) noServer = true;
      else if (response.ok) memo.reports = read(await response.json(), now);
    } catch {
      // Underground. Keep what we had.
    }
    return memo.reports;
  })().finally(() => {
    asking = null;
  });
  return asking;
}

async function send(path: 'reports' | 'suggestions', body: Record<string, unknown>): Promise<Outcome> {
  listen();
  if (noServer) return 'failed';
  const letter = { path, body, at: Date.now() };
  const sent = navigator.onLine === false ? 'wait' : await post(letter, BASE);
  if (sent === 'sent') return 'sent';
  if (sent === 'missing') noServer = true;
  if (sent !== 'wait') return 'failed';
  await keepLetter(letter);
  // Phones that can will send it even after the page is closed. The others send it the next time it opens.
  navigator.serviceWorker?.ready
    .then((worker) => (worker as { sync?: { register(tag: string): Promise<void> } }).sync?.register('outbox'))
    .catch(() => {});
  return 'queued';
}

export function sendReport(id: string, kind: ReportKind): Promise<Outcome> {
  return send('reports', { id, kind });
}

export interface Suggestion extends LatLon {
  name: string;
  /** How to find it and how to get in. */
  how: string;
  /** A field no person sees: give the form an input for it that is hidden from everyone. Only programs fill it in. */
  website?: string;
}

export function sendSuggestion({ name, how, lat, lon, website }: Suggestion): Promise<Outcome> {
  return send('suggestions', { name, how, lat, lon, ...(website && { website }) });
}

// ---- the same, on GitHub: for longer stories, and for copies of the site without a server -----------------------------

const SAID: Record<ReportKind, string> = {
  open: 'It was open',
  closed: 'It was closed',
  dirty: 'It was too dirty to use',
  wrong: 'Something about it is wrong',
};

const form = (template: string, fields: Record<string, string>) =>
  `${REPO}/issues/new?${new URLSearchParams({ template, ...fields })}`;

/** The "closed or wrong" form, with the place filled in. */
export function reportLink(place: Pick<Place, 'id' | 'name'>, kind?: ReportKind, at = new Date()): string {
  const when = at.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'full', timeStyle: 'short' });
  return form('2-closed-or-wrong.yml', {
    title: `Fix: ${place.name}`,
    place: place.name,
    place_id: place.id,
    ...(kind && { details: `${SAID[kind]} on ${when}.` }),
  });
}

/** The "add a bathroom" form, with whatever is known filled in. */
export function suggestionLink({ name, how, lat, lon }: Partial<Suggestion> = {}): string {
  return form('1-add-a-bathroom.yml', {
    ...(name && { title: `Add: ${name}`, name }),
    ...(how && { how }),
    ...(lat !== undefined && lon !== undefined && { pin: `${lat.toFixed(5)}, ${lon.toFixed(5)}` }),
  });
}

/** The "something is broken" form. */
export function bugLink(version?: string): string {
  return form('3-bug.yml', { ...(version && { version }) });
}
