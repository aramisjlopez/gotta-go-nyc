/**
 * Where reports are kept: one Durable Object with a small SQLite database, for the whole city.
 *
 * It has no public address. The only way in is through the site's own API (`functions/api/`), which throws out bad requests
 * before they get here. The rules live in `store.ts`.
 */
import { DurableObject } from 'cloudflare:workers';
import { type Answer, type Digest, type NewReport, type NewSuggestion, Store } from './store.ts';

const CLEAN_EVERY = 12 * 3_600_000;

export class Reports extends DurableObject {
  readonly #store: Store;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as Cloudflare.Env);
    this.#store = new Store(ctx.storage.sql as unknown as ConstructorParameters<typeof Store>[0]);
  }

  async report(report: NewReport): Promise<Answer> {
    const answer = await this.#store.report(report, Date.now());
    await this.#cleanLater();
    return answer;
  }

  async suggest(suggestion: NewSuggestion): Promise<Answer> {
    const answer = await this.#store.suggest(suggestion, Date.now());
    await this.#cleanLater();
    return answer;
  }

  summary(): string {
    return JSON.stringify(this.#store.summary(Date.now()));
  }

  digest(): Digest {
    return this.#store.digest(Date.now());
  }

  settle(digest: Parameters<Store['settle']>[0]): void {
    this.#store.settle(digest);
  }

  /** An alarm and not a schedule: when nobody reports anything, nothing runs. */
  async #cleanLater(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + CLEAN_EVERY);
  }

  override async alarm(): Promise<void> {
    if (this.#store.clean(Date.now())) await this.ctx.storage.setAlarm(Date.now() + CLEAN_EVERY);
  }
}

export default {
  fetch: () => new Response('Not found', { status: 404 }),
};
