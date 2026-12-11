// The test Worker of the ledger engine: the production Worker, and three
// routes on a set of books with the operator token. A journey uses `sql` only
// to prove that a trigger refuses a change, `migrate` to run two test
// migration steps after the released ones, and `clock` to fix the time of the
// books, such as 07:00 in Tokyo on the first day of a month. Its R2 list waits a
// little, as a slow network does, so that a journey can send a request in
// the middle of an erase. No deployment builds this file.
import {
  LedgerBooksDO as ProductionBooksDO,
  json,
  type LedgerEnv,
} from "../../src/books-object.ts";
import type { LedgerBucket } from "../../src/documents.ts";
import {
  LEDGER_MIGRATIONS,
  migrateBooks,
  type LedgerMigration,
} from "../../src/migrations.ts";
import { LEDGER_BASELINE_VERSION } from "../../src/schema.ts";
import production from "../../src/worker.ts";
import { sameSecret, bearerToken } from "../../src/access.ts";

const TEST_ROUTE =
  /^\/__test\/books\/([a-z0-9][a-z0-9_.-]{0,63})\/(sql|migrate|clock)$/u;

const NEXT = (LEDGER_MIGRATIONS.at(-1)?.version ?? LEDGER_BASELINE_VERSION) + 1;

/** A step that adds a column to the posted lines and fills it. */
const NOTE_STEP: LedgerMigration = {
  version: NEXT,
  name: "test_line_note",
  run(sql, tools) {
    sql.exec(
      "ALTER TABLE ledger_line ADD COLUMN test_note TEXT NOT NULL DEFAULT ''",
    );
    tools.backfill(
      "ledger_line",
      "UPDATE ledger_line SET test_note = account_code || ':' || amount",
    );
  },
};

/** A step that fails after it changed posted entries. */
const BROKEN_STEP: LedgerMigration = {
  version: NEXT + 1,
  name: "test_broken",
  run(sql, tools) {
    sql.exec("ALTER TABLE ledger_entry ADD COLUMN test_broken TEXT");
    tools.backfill("ledger_entry", "UPDATE ledger_entry SET test_broken = 'x'");
    throw new Error("test_broken fails half way");
  },
};

/** How long the test R2 list waits. */
const SLOW_LIST_MS = 300;

/** @public workerd reads the class of the books object. */
export class LedgerBooksDO extends ProductionBooksDO {
  /** The fixed time of the books, or null for the time of the machine. */
  #fixedNow: string | null = null;

  protected override now(): string {
    return this.#fixedNow ?? super.now();
  }

  protected override bucket(): LedgerBucket {
    const bucket = super.bucket();
    return {
      put: (...input) => bucket.put(...input),
      get: (...input) => bucket.get(...input),
      delete: (...input) => bucket.delete(...input),
      list: async (options) => {
        await new Promise((resolve) => setTimeout(resolve, SLOW_LIST_MS));
        return bucket.list(options);
      },
    };
  }

  override async fetch(request: Request): Promise<Response> {
    const route = TEST_ROUTE.exec(new URL(request.url).pathname);
    if (route === null) return super.fetch(request);
    if (route[2] === "clock") {
      const { at } = (await request.json()) as { at: string | null };
      this.#fixedNow = at;
      return json(200, { ok: true });
    }
    if (route[2] === "migrate") {
      const { through } = (await request.json()) as { through: string };
      const steps =
        through === "broken" ? [NOTE_STEP, BROKEN_STEP] : [NOTE_STEP];
      try {
        const result = migrateBooks(this.ctx.storage, [
          ...LEDGER_MIGRATIONS,
          ...steps,
        ]);
        return json(200, { ok: true, result });
      } catch (error) {
        return json(200, { ok: false, error: String(error) });
      }
    }
    const { statement } = (await request.json()) as { statement: string };
    try {
      const rows = this.ctx.storage.sql.exec(statement).toArray();
      return json(200, { ok: true, rows });
    } catch (error) {
      return json(200, { ok: false, error: String(error) });
    }
  }
}

/** @public workerd reads the fetch handler of the Worker. */
export default {
  async fetch(request: Request, env: LedgerEnv): Promise<Response> {
    const match = TEST_ROUTE.exec(new URL(request.url).pathname);
    if (match === null) return production.fetch(request, env);
    const token = bearerToken(request);
    if (token === undefined || !sameSecret(token, env.LEDGER_SERVICE_TOKEN))
      return json(401, { code: "unauthorized", message: "Operator only" });
    return env.LEDGER_BOOKS.get(env.LEDGER_BOOKS.idFromName(match[1]!)).fetch(
      request,
    );
  },
} satisfies ExportedHandler<LedgerEnv>;
