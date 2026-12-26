/**
 * Everything people report, and the rules that decide what the next person sees.
 *
 * This is plain code over a tiny SQL interface, so the tests and the local preview run exactly what runs in production.
 *
 * ## When a "closed" counts
 *
 * Someone in front of a locked door taps once, and the next person should know. But one bored person must not be able to
 * close the city. So:
 *
 * 1. **Two people** who say "closed" on the same day count, always.
 * 2. **One person** counts for 12 hours, and only while they have said it about at most 3 places that day. From the fourth
 *    on, everything that person said alone is dropped, the first three as well.
 * 3. **When more than 30 places** were called closed by one person each within 6 hours, single voices stop counting until it
 *    is calm again.
 * 4. **The newest wins.** When someone got in after a "closed", the older "closed" no longer counts, and the other way round.
 *
 * The same goes for "open", "dirty" and "wrong", so nobody can paint the city green either. `closed: 1` is a hint and
 * `closed: 2` is worth believing.
 *
 * ## Who is "one person"?
 *
 * We never store an address. It is scrambled with a random key that is made new every day (UTC) and deleted after two, so
 * after that nobody can turn it back, us included. It also means that the same person tomorrow looks like someone new. That
 * is why rule 1 asks for two people on the same day.
 */
import type { ReportKind, ReportSummary } from '../../../src/lib/types.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const LIMITS = {
  /** What the summary looks back on. */
  window: 48 * HOUR,
  /** The same person can speak about the same place again after this long. Before that, a new answer replaces the old one. */
  repeat: 3 * HOUR,
  /** Reports from one person in a day. */
  person: 12,
  /** Reports from everybody in a day. The free plan is shared, and this keeps a flood away from it. */
  everybody: 2000,
  /** Rule 2: how long one voice counts, and how many places it may speak about. */
  alone: 12 * HOUR,
  quiet: 3,
  /** Rule 3. */
  storm: 30,
  stormWindow: 6 * HOUR,
  /** Suggestions from one person, and from everybody, in a day. */
  suggestions: 5,
  allSuggestions: 100,
};

type SqlValue = string | number | null;

/** The part of a Durable Object's `ctx.storage.sql` that we use. */
export interface Sql {
  exec(query: string, ...bindings: SqlValue[]): { toArray(): Record<string, unknown>[] };
}

export interface NewReport {
  place: string;
  kind: ReportKind;
  /** The network address. Scrambled here and then forgotten. */
  address: string;
  /** Minutes since the tap, for reports that waited for a signal. */
  ago?: number;
}

export interface NewSuggestion {
  name: string;
  how: string;
  lat: number;
  lon: number;
  address: string;
}

export type Answer = 'ok' | 'again' | 'limit' | 'full';

export interface Digest {
  suggestions: { id: number; name: string; how: string; lat: number; lon: number; day: string }[];
  /** Places that more than one person, or the same news on more than one day, says are closed or wrong. */
  places: { place: string; kind: ReportKind; people: number; days: number; last: string }[];
}

interface Row {
  place: string;
  kind: ReportKind;
  who: string;
  at: number;
  day: string;
}

const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** One phone changes the second half of its IPv6 address all day long. The first half is the household or the carrier's. */
export function household(address: string): string {
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const front = head ? head.split(':') : [];
  const back = tail ? tail.split(':') : [];
  const missing = tail === undefined ? 0 : Math.max(0, 8 - front.length - back.length);
  return [...front, ...Array<string>(missing).fill('0'), ...back]
    .slice(0, 4)
    .map((part) => part.replace(/^0+(?=.)/, ''))
    .join(':');
}

const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export class Store {
  readonly #sql: Sql;
  /** The last summary, good until something new comes in or a minute passes. */
  #memo: { at: number; summary: Record<string, ReportSummary> } | null = null;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS days (
        day TEXT PRIMARY KEY, salt TEXT NOT NULL, reports INTEGER NOT NULL DEFAULT 0, suggestions INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY, day TEXT NOT NULL, who TEXT NOT NULL, place TEXT NOT NULL, kind TEXT NOT NULL,
        at INTEGER NOT NULL, times INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS reports_who ON reports (day, who);
      CREATE INDEX IF NOT EXISTS reports_at ON reports (at);
      CREATE TABLE IF NOT EXISTS tally (
        day TEXT NOT NULL, place TEXT NOT NULL, kind TEXT NOT NULL, people INTEGER NOT NULL, PRIMARY KEY (day, place, kind)
      );
      CREATE TABLE IF NOT EXISTS suggestions (
        id INTEGER PRIMARY KEY, day TEXT NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL, how TEXT NOT NULL,
        lat REAL NOT NULL, lon REAL NOT NULL
      );
    `);
  }

  #rows<T>(query: string, ...bindings: SqlValue[]): T[] {
    return this.#sql.exec(query, ...bindings).toArray() as T[];
  }

  #today(day: string): { salt: string; reports: number; suggestions: number } {
    const salt = hex(crypto.getRandomValues(new Uint8Array(32)));
    this.#sql.exec('INSERT INTO days (day, salt) VALUES (?, ?) ON CONFLICT (day) DO NOTHING', day, salt);
    return this.#rows<{ salt: string; reports: number; suggestions: number }>(
      'SELECT salt, reports, suggestions FROM days WHERE day = ?',
      day,
    )[0] as { salt: string; reports: number; suggestions: number };
  }

  async #scramble(address: string, salt: string): Promise<string> {
    const text = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', text.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
    ]);
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(household(address))))).slice(0, 20);
  }

  async report({ place, kind, address, ago = 0 }: NewReport, now: number): Promise<Answer> {
    const at = now - Math.max(0, ago) * 60_000;
    const day = dayOf(now);
    const who = await this.#scramble(address, this.#today(day).salt);

    // Nothing below waits for anything, so two taps at the same moment can't slip past the limits together.
    const { reports } = this.#today(day);
    const mine = this.#rows<{ id: number; place: string; kind: string; at: number; times: number }>(
      'SELECT id, place, kind, at, times FROM reports WHERE day = ? AND who = ?',
      day,
      who,
    );
    const before = mine.find((row) => row.place === place && now - row.at < LIMITS.repeat);
    if (before && (before.kind === kind || before.at > at)) return 'again';
    if (mine.reduce((sum, row) => sum + row.times, 0) >= LIMITS.person) return 'limit';
    if (reports >= LIMITS.everybody) return 'full';

    if (before) {
      this.#sql.exec('UPDATE reports SET kind = ?, at = ?, times = times + 1 WHERE id = ?', kind, at, before.id);
      this.#sql.exec(
        'UPDATE tally SET people = people - 1 WHERE day = ? AND place = ? AND kind = ? AND people > 0',
        day,
        place,
        before.kind,
      );
    } else {
      this.#sql.exec(
        'INSERT INTO reports (day, who, place, kind, at) VALUES (?, ?, ?, ?, ?)',
        day,
        who,
        place,
        kind,
        at,
      );
    }
    this.#sql.exec(
      'INSERT INTO tally (day, place, kind, people) VALUES (?, ?, ?, 1) ON CONFLICT (day, place, kind) DO UPDATE SET people = people + 1',
      day,
      place,
      kind,
    );
    this.#sql.exec('UPDATE days SET reports = reports + 1 WHERE day = ?', day);
    this.#memo = null;
    return 'ok';
  }

  async suggest({ name, how, lat, lon, address }: NewSuggestion, now: number): Promise<Answer> {
    const day = dayOf(now);
    const who = await this.#scramble(address, this.#today(day).salt);
    const { suggestions } = this.#today(day);
    const mine = this.#rows<{ name: string }>('SELECT name FROM suggestions WHERE day = ? AND who = ?', day, who);
    if (mine.some((row) => row.name === name)) return 'again';
    if (mine.length >= LIMITS.suggestions) return 'limit';
    if (suggestions >= LIMITS.allSuggestions) return 'full';
    this.#sql.exec(
      'INSERT INTO suggestions (day, who, name, how, lat, lon) VALUES (?, ?, ?, ?, ?, ?)',
      day,
      who,
      name,
      how,
      lat,
      lon,
    );
    this.#sql.exec('UPDATE days SET suggestions = suggestions + 1 WHERE day = ?', day);
    return 'ok';
  }

  /** What the next person sees, by place id. The rules are at the top of this file. */
  summary(now: number): Record<string, ReportSummary> {
    if (this.#memo && now - this.#memo.at < 60_000) return this.#memo.summary;
    const rows = this.#rows<Row>(
      'SELECT place, kind, who, at, day FROM reports WHERE at > ? ORDER BY at',
      now - LIMITS.window,
    );
    const summary = summarize(rows, now);
    this.#memo = { at: now, summary };
    return summary;
  }

  /** What a maintainer should look at. Nothing in it says who reported it. */
  digest(now: number): Digest {
    return {
      suggestions: this.#rows('SELECT id, name, how, lat, lon, day FROM suggestions ORDER BY id LIMIT 200'),
      places: this.#rows(
        `SELECT place, kind, sum(people) AS people, count(*) AS days, max(day) AS last FROM tally
         WHERE day > ? AND people > 0 AND kind IN ('closed', 'wrong')
         GROUP BY place, kind HAVING sum(people) >= 2 ORDER BY people DESC, place LIMIT 100`,
        dayOf(now - 14 * DAY),
      ),
    };
  }

  /** The digest reached a maintainer: forget what was in it, so tomorrow's holds only news. */
  settle(digest: Pick<Digest, 'places'> & { suggestions: number[] }): void {
    for (const id of digest.suggestions) this.#sql.exec('DELETE FROM suggestions WHERE id = ?', id);
    for (const { place, kind, last } of digest.places) {
      this.#sql.exec('DELETE FROM tally WHERE place = ? AND kind = ? AND day <= ?', place, kind, last);
    }
  }

  /** Throws away what is too old to use. `false` when there is nothing left to come back for. */
  clean(now: number): boolean {
    this.#memo = null;
    this.#sql.exec('DELETE FROM reports WHERE at <= ?', now - LIMITS.window);
    this.#sql.exec('DELETE FROM days WHERE day < ?', dayOf(now - DAY));
    this.#sql.exec('DELETE FROM tally WHERE day < ?', dayOf(now - 30 * DAY));
    this.#sql.exec('DELETE FROM suggestions WHERE day < ?', dayOf(now - 60 * DAY));
    const [left] = this.#rows<{ n: number }>(
      `SELECT (SELECT count(*) FROM days) + (SELECT count(*) FROM reports) + (SELECT count(*) FROM tally)
        + (SELECT count(*) FROM suggestions) AS n`,
    );
    return (left?.n ?? 0) > 0;
  }
}

/** The rules at the top of this file. `rows` are sorted, oldest first. */
export function summarize(rows: Row[], now: number): Record<string, ReportSummary> {
  // Rule 2: how many places has each person called closed (or open, or dirty) today?
  const spoken = new Map<string, Set<string>>();
  for (const { day, who, kind, place } of rows) {
    const key = `${day} ${who} ${kind}`;
    spoken.set(key, (spoken.get(key) ?? new Set()).add(place));
  }
  const isQuiet = ({ day, who, kind }: Row) => (spoken.get(`${day} ${who} ${kind}`)?.size ?? 0) <= LIMITS.quiet;

  const byPlace = new Map<string, Row[]>();
  for (const row of rows) byPlace.set(row.place, [...(byPlace.get(row.place) ?? []), row]);

  /** Different people on the same day, on the day most of them spoke. */
  const voices = (list: Row[]) => {
    const days = new Map<string, Set<string>>();
    for (const { day, who } of list) days.set(day, (days.get(day) ?? new Set()).add(who));
    return Math.max(0, ...[...days.values()].map((people) => people.size));
  };

  // Rule 3.
  let alone = 0;
  for (const list of byPlace.values()) {
    const fresh = list.filter((row) => row.kind === 'closed' && now - row.at < LIMITS.stormWindow);
    if (voices(fresh) === 1) alone += 1;
  }
  const storm = alone > LIMITS.storm;

  const summary: Record<string, ReportSummary> = {};
  for (const [place, all] of byPlace) {
    const count = (list: Row[]) => {
      const people = voices(list);
      if (people >= 2) return { people, list };
      const good = storm ? [] : list.filter((row) => now - row.at < LIMITS.alone && isQuiet(row));
      return { people: voices(good), list: good };
    };
    // Rule 4: "open" and "closed" can't both be true, so the last one that counts wins. One that does not count, from
    // someone who says "open" everywhere, can't wipe out anything either.
    const last = (kind: ReportKind) => count(all.filter((row) => row.kind === kind)).list.at(-1)?.at ?? 0;
    const [lastOpen, lastClosed] = [last('open'), last('closed')];
    const current = (kind: ReportKind) =>
      count(
        all.filter(
          (row) =>
            row.kind === kind && !(kind === 'closed' && row.at < lastOpen) && !(kind === 'open' && row.at < lastClosed),
        ),
      );
    const open = current('open');
    const closed = current('closed');
    const dirty = current('dirty');
    const wrong = current('wrong');
    const counted = [open, closed, dirty, wrong].flatMap(({ list }) => list);
    if (!counted.length) continue;
    summary[place] = {
      open: open.people,
      closed: closed.people,
      dirty: dirty.people,
      wrong: wrong.people,
      last: new Date(Math.max(...counted.map(({ at }) => at))).toISOString(),
    };
  }
  return summary;
}
