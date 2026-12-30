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

export const LEDGER_MIGRATIONS: readonly LedgerMigration[] = [
  {
    version: 2,
    name: "drafts",
    run(sql) {
      sql.exec(LEDGER_DRAFT_TABLE);
    },
  },
  {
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
      sql.exec(
        "ALTER TABLE ledger_life ADD COLUMN revision INTEGER NOT NULL DEFAULT 0",
      );
    },
  },
  {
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
    version: 7,
    name: "fixed_entries",
    run(sql) {
      sql.exec(LEDGER_FIXED_ENTRY_TABLES);
    },
  },
  {
    version: 8,
    name: "month_close",
    run(sql) {
      sql.exec(`
ALTER TABLE ledger_period ADD COLUMN close_source_kinds TEXT;
ALTER TABLE ledger_period ADD COLUMN proof TEXT;`);
    },
  },
  {
    version: 9,
    name: "statements",
    run(sql) {
      sql.exec(LEDGER_STATEMENT_TABLES);
    },
  },
  {
    version: 10,
    name: "year_end",
    run(sql) {
      sql.exec(LEDGER_FIXED_ASSET_TABLE);
      sql.exec(LEDGER_YEAR_TABLE);
      sql.exec(immutableTriggers("ledger_year"));
    },
  },
  {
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
