// The migrations of a set of books (Plan 110). Each books object holds its
// own SQLite, so each object migrates by itself, on its first call after a
// release. The steps run in the order of their versions, each in one
// transaction with the new version: a step that fails leaves the books at the
// version before it, and the call fails. A call on current books reads the
// version and writes nothing.
//
// A step only adds: a table, a column with a default, an index, a trigger.
// So a Worker rolled back to an older release still reads newer books. The
// triggers refuse each change of a posted row, so the one way to fill a new
// column of an immutable table is `backfill`: it drops the triggers of that
// table, runs one statement and makes them again, inside the transaction of
// the step. No other code drops a trigger.
import { LEDGER_CLEARING_TABLE } from "./clearing.ts";
import { LEDGER_CLOSE_OWNER_COLUMNS } from "./close-owner.ts";
import { LEDGER_DRAFT_TABLE } from "./drafts.ts";
import { LEDGER_FIXED_ASSET_TABLE } from "./fixed-assets.ts";
import { LEDGER_FIXED_ENTRY_TABLES } from "./fixed-entries.ts";
import { LEDGER_STATEMENT_TABLES } from "./statements.ts";
import {
  dropImmutableTriggers,
  immutableTriggers,
  type LedgerImmutableTable,
} from "./schema.ts";
import { sqlNumber, sqlRows } from "./sql.ts";
import { LEDGER_YEAR_TABLE } from "./years.ts";

type LedgerMigrationTools = Readonly<{
  /** Runs `statement` on posted rows of `table`, in this step only. */
  backfill(
    table: LedgerImmutableTable,
    statement: string,
    ...bindings: (string | number | null)[]
  ): void;
}>;

export type LedgerMigration = Readonly<{
  version: number;
  name: string;
  run(sql: SqlStorage, tools: LedgerMigrationTools): void;
}>;

/** The released steps, in order. The first has the version after the baseline. */
export const LEDGER_MIGRATIONS: readonly LedgerMigration[] = [
  {
    version: 2,
    name: "drafts",
    run(sql) {
      sql.exec(LEDGER_DRAFT_TABLE);
    },
  },
  {
    // The counterparty of an entry, for the account of a known supplier and
    // the document search; the pixel count of a photo, for the mark `copy`.
    version: 3,
    name: "receipts",
    run(sql) {
      sql.exec(`
ALTER TABLE ledger_entry ADD COLUMN counterparty TEXT NOT NULL DEFAULT '';
ALTER TABLE ledger_document ADD COLUMN pixel_count INTEGER;
CREATE INDEX ledger_entry_counterparty ON ledger_entry (counterparty, book_date);`);
    },
  },
  {
    version: 4,
    name: "revision",
    run(sql) {
      // The count of the changes of the books: a page of an export checks
      // that the books did not change since its first page.
      sql.exec(
        "ALTER TABLE ledger_life ADD COLUMN revision INTEGER NOT NULL DEFAULT 0",
      );
    },
  },
  {
    // The registration number of the counterparty (a T-number in Japan),
    // as its document prints it: an app finds a known supplier by it when
    // the name on a receipt is spelled another way. Null for each entry
    // and draft before this step.
    version: 5,
    name: "registration",
    run(sql) {
      sql.exec(`
ALTER TABLE ledger_entry ADD COLUMN registration_number TEXT;
ALTER TABLE ledger_draft ADD COLUMN registration_number TEXT;
CREATE INDEX ledger_entry_registration ON ledger_entry (registration_number, book_date) WHERE registration_number IS NOT NULL;`);
    },
  },
  {
    // The open items (Plan 110, 1A point 1): the append-only links of a
    // clearing line to the line that it clears. And the document versions:
    // the document that a new file replaces, one replacement for each
    // document. A nullable column needs no backfill.
    version: 6,
    name: "open_items",
    run(sql) {
      sql.exec(LEDGER_CLEARING_TABLE);
      sql.exec(immutableTriggers("ledger_clearing"));
      sql.exec(`
ALTER TABLE ledger_document ADD COLUMN replaces_document_id TEXT;
CREATE UNIQUE INDEX ledger_document_one_replacement ON ledger_document (replaces_document_id) WHERE replaces_document_id IS NOT NULL;`);
    },
  },
  {
    // The fixed entries (Plan 110 phase 6): a contract that posts the same
    // entry each month, and the rows of a loan's repayment schedule. The
    // terms and the rows never change; only the end of a fixed entry
    // writes its state, one time. New tables need no backfill.
    version: 7,
    name: "fixed_entries",
    run(sql) {
      sql.exec(LEDGER_FIXED_ENTRY_TABLES);
    },
  },
  {
    // The month close (Plan 110 phase 7): the source kinds that a closing
    // month takes, and the proof that a closed month keeps (the figures
    // that the app checked). A month row is not immutable, and a nullable
    // column needs no backfill.
    version: 8,
    name: "month_close",
    run(sql) {
      sql.exec(`
ALTER TABLE ledger_period ADD COLUMN close_source_kinds TEXT;
ALTER TABLE ledger_period ADD COLUMN proof TEXT;`);
    },
  },
  {
    // The statements (Plan 110 phase 7, part 2): the accounts with
    // statements, each statement line one time (a unique index), the files
    // that the books read, and the matches of a line to its entries. New
    // tables need no backfill.
    version: 9,
    name: "statements",
    run(sql) {
      sql.exec(LEDGER_STATEMENT_TABLES);
    },
  },
  {
    // The year end (Plan 113 phase 2): the fixed assets with the terms of
    // their write-off, and the closed business years with their proof. The
    // terms of an asset never change; only its retirement writes its
    // state, one time. A year row comes with the close and never changes.
    // New tables need no backfill.
    version: 10,
    name: "year_end",
    run(sql) {
      sql.exec(LEDGER_FIXED_ASSET_TABLE);
      sql.exec(LEDGER_YEAR_TABLE);
      sql.exec(immutableTriggers("ledger_year"));
    },
  },
  {
    // The fixes of Plan 113: the month that the business began, when it is
    // before the books (a business year counts its months from it; books of
    // before have none, so their years count from the first month of the
    // books, as before), and the 改定取得価額 of an asset from before the
    // books, a term that never changes like the others.
    version: 11,
    name: "business_start",
    run(sql) {
      sql.exec("ALTER TABLE ledger_books ADD COLUMN business_start_month TEXT");
      sql.exec(
        "ALTER TABLE ledger_fixed_asset ADD COLUMN opening_revised_base INTEGER",
      );
      sql.exec(`CREATE TRIGGER ledger_fixed_asset_revised_base_fixed
BEFORE UPDATE OF opening_revised_base ON ledger_fixed_asset
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;`);
    },
  },
  {
    // The owner of a month close (Plan 110 phase 7, close-owner.ts): the
    // key of the attempt that holds a closing month and the time it began.
    // A month row is not immutable, and a nullable column needs no backfill:
    // a month that closes from before this step takes the next attempt.
    version: 12,
    name: "close_owner",
    run(sql) {
      sql.exec(LEDGER_CLOSE_OWNER_COLUMNS);
    },
  },
];

type LedgerMigrationResult = Readonly<{
  from: number;
  to: number;
  applied: readonly number[];
}>;

/** Brings the books to the last version of `migrations`. */
export function migrateBooks(
  storage: DurableObjectStorage,
  migrations: readonly LedgerMigration[],
): LedgerMigrationResult {
  const sql = storage.sql;
  const from = sqlNumber(
    sqlRows(sql, "SELECT version FROM ledger_schema")[0]!,
    "version",
  );
  let version = from;
  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= version) continue;
    if (migration.version !== version + 1)
      throw new Error(
        `Ledger migration ${migration.version} (${migration.name}) does not follow version ${version}`,
      );
    storage.transactionSync(() => {
      migration.run(sql, {
        backfill(table, statement, ...bindings) {
          sql.exec(dropImmutableTriggers(table));
          sql.exec(statement, ...bindings);
          sql.exec(immutableTriggers(table));
        },
      });
      sql.exec("UPDATE ledger_schema SET version = ?", migration.version);
    });
    version = migration.version;
    applied.push(version);
  }
  return { from, to: version, applied };
}
