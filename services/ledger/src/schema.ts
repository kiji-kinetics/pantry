// The SQLite of one books object (Plan 110). The object is the only writer of
// these tables. The SQLite of a Durable Object enforces no foreign key, so no
// rule depends on one: the post function checks each reference, and the
// triggers and the unique indexes keep the rest. This is the baseline of a
// new set of books; each later change is a step of migrations.ts.

/** The version of the baseline. Each migration step adds one. */
export const LEDGER_BASELINE_VERSION = 1;

/**
 * The life of the books (books-life.machine.ts): one row. The erase drops
 * every other table and keeps this one as the tombstone of the books.
 */
const LIFE_TABLE = `
CREATE TABLE ledger_life (
  state TEXT NOT NULL
    CHECK (state IN ('provisioned', 'set_up', 'erasing', 'erased')),
  changed_at TEXT NOT NULL,
  erased_files INTEGER
);
`;

const TABLES = `
CREATE TABLE ledger_schema (
  version INTEGER NOT NULL
);

CREATE TABLE ledger_installation (
  installation_id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  external_reference TEXT NOT NULL,
  scopes TEXT NOT NULL,
  installed_at TEXT NOT NULL
);

CREATE TABLE ledger_books (
  books_id TEXT PRIMARY KEY,
  form TEXT NOT NULL CHECK (form IN ('company', 'sole_proprietor')),
  business_year_start_month INTEGER NOT NULL
    CHECK (business_year_start_month BETWEEN 1 AND 12),
  first_month TEXT NOT NULL,
  currency TEXT NOT NULL,
  tax_method TEXT NOT NULL
    CHECK (tax_method IN ('standard', 'simplified', 'exempt')),
  pack TEXT NOT NULL,
  pack_version INTEGER NOT NULL CHECK (pack_version >= 1),
  retained_earnings_account_code TEXT NOT NULL,
  setup_digest TEXT NOT NULL,
  set_up_at TEXT NOT NULL
);

CREATE TABLE ledger_account (
  code TEXT PRIMARY KEY,
  name_ja TEXT NOT NULL,
  name_en TEXT NOT NULL,
  kind TEXT NOT NULL
    CHECK (kind IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  normal_side TEXT NOT NULL CHECK (normal_side IN ('debit', 'credit')),
  default_tax_category TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE ledger_sub_account (
  account_code TEXT NOT NULL,
  code TEXT NOT NULL,
  name_ja TEXT NOT NULL,
  name_en TEXT NOT NULL,
  role TEXT NOT NULL,
  default_tax_category TEXT,
  position INTEGER NOT NULL,
  PRIMARY KEY (account_code, code)
);

CREATE TABLE ledger_entry (
  entry_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  book_date TEXT NOT NULL,
  period TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  memo TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  confirmer_kind TEXT,
  confirmer_id TEXT,
  reverses_entry_id TEXT,
  replaces_entry_id TEXT,
  request_key TEXT,
  request_digest TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  CHECK (reverses_entry_id IS NULL OR replaces_entry_id IS NULL)
);

CREATE TABLE ledger_line (
  entry_id TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  period TEXT NOT NULL,
  account_code TEXT NOT NULL,
  sub_account_code TEXT,
  side TEXT NOT NULL CHECK (side IN ('debit', 'credit')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  tax_category TEXT NOT NULL,
  tax_amount INTEGER NOT NULL CHECK (tax_amount >= 0 AND tax_amount <= amount),
  invoice_state TEXT,
  memo TEXT NOT NULL,
  PRIMARY KEY (entry_id, line_no)
);

CREATE TABLE ledger_period (
  month TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('open', 'closing', 'closed')),
  closed_at TEXT,
  closed_by_kind TEXT,
  closed_by_id TEXT
);

CREATE TABLE ledger_document (
  document_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  received_at TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL
);

CREATE TABLE ledger_entry_document (
  entry_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  linked_at TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  PRIMARY KEY (entry_id, document_id)
);
`;

/**
 * One first entry for each source, one reversal for each entry, and one
 * replacement for each reversed entry. So a source can be reversed and posted
 * again, and no row changes.
 */
const INDEXES = `
CREATE UNIQUE INDEX ledger_entry_first_for_source
  ON ledger_entry (source_kind, source_id)
  WHERE reverses_entry_id IS NULL AND replaces_entry_id IS NULL;
CREATE UNIQUE INDEX ledger_entry_one_reversal
  ON ledger_entry (reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;
CREATE UNIQUE INDEX ledger_entry_one_replacement
  ON ledger_entry (replaces_entry_id) WHERE replaces_entry_id IS NOT NULL;
CREATE INDEX ledger_entry_period ON ledger_entry (period, book_date, seq);
CREATE INDEX ledger_line_account ON ledger_line (account_code, period);
CREATE INDEX ledger_entry_document_document ON ledger_entry_document (document_id);
`;

/** A posted row never changes. Only the erase of the whole object removes it. */
const IMMUTABLE_TABLES = [
  "ledger_entry",
  "ledger_line",
  "ledger_document",
  "ledger_entry_document",
] as const;

/** The baseline tables, and the tables of later steps that only add rows. */
export type LedgerImmutableTable =
  | (typeof IMMUTABLE_TABLES)[number]
  | "ledger_clearing"
  | "ledger_fixed_entry_schedule"
  | "ledger_statement_line"
  | "ledger_statement_import"
  | "ledger_statement_match"
  | "ledger_year";

/** The triggers that refuse each change of a posted row of `table`. */
export function immutableTriggers(table: LedgerImmutableTable): string {
  return `
CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table}
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;`;
}

/** Drops the triggers of `table`; only a migration step does it (migrations.ts). */
export function dropImmutableTriggers(table: LedgerImmutableTable): string {
  return `
DROP TRIGGER ${table}_no_update;
DROP TRIGGER ${table}_no_delete;`;
}

/**
 * An account or a sub-account under a posted line keeps its code, its kind
 * and its normal side, and it stays: a line must always read as it was
 * posted. A rename stays possible.
 */
const ACCOUNT_TRIGGERS = `
CREATE TRIGGER ledger_account_fixed_under_lines
BEFORE UPDATE OF code, kind, normal_side ON ledger_account
WHEN EXISTS (SELECT 1 FROM ledger_line WHERE account_code = OLD.code)
BEGIN SELECT RAISE(ABORT, 'account_has_lines'); END;
CREATE TRIGGER ledger_account_kept_under_lines
BEFORE DELETE ON ledger_account
WHEN EXISTS (SELECT 1 FROM ledger_line WHERE account_code = OLD.code)
BEGIN SELECT RAISE(ABORT, 'account_has_lines'); END;
CREATE TRIGGER ledger_sub_account_fixed_under_lines
BEFORE UPDATE OF account_code, code ON ledger_sub_account
WHEN EXISTS (SELECT 1 FROM ledger_line
  WHERE account_code = OLD.account_code AND sub_account_code = OLD.code)
BEGIN SELECT RAISE(ABORT, 'account_has_lines'); END;
CREATE TRIGGER ledger_sub_account_kept_under_lines
BEFORE DELETE ON ledger_sub_account
WHEN EXISTS (SELECT 1 FROM ledger_line
  WHERE account_code = OLD.account_code AND sub_account_code = OLD.code)
BEGIN SELECT RAISE(ABORT, 'account_has_lines'); END;
`;

/** True when the object holds books. A read; it writes nothing. */
export function schemaExists(sql: SqlStorage): boolean {
  return tableExists(sql, "ledger_schema");
}

/** True when the object has an installation, also after the erase. */
export function installationExists(sql: SqlStorage): boolean {
  return tableExists(sql, "ledger_installation");
}

/** The state of the life of the books, or `none` before the provision. */
export function lifeState(
  sql: SqlStorage,
): "none" | "provisioned" | "set_up" | "erasing" | "erased" {
  if (!tableExists(sql, "ledger_life")) return "none";
  const state = sql.exec("SELECT state FROM ledger_life").toArray()[0]?.state;
  return state === "provisioned" ||
    state === "set_up" ||
    state === "erasing" ||
    state === "erased"
    ? state
    : "none";
}

function tableExists(sql: SqlStorage, name: string): boolean {
  return (
    sql
      .exec(
        "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?",
        name,
      )
      .toArray().length > 0
  );
}

/**
 * Drops each table of the books but the life row and the installation, in
 * the transaction of the erase. They stay as the tombstone, so the app's
 * token still opens the books and reads `books_erased`. A dropped table
 * takes its triggers and its indexes with it.
 */
export function dropBooksTables(sql: SqlStorage): void {
  const tables = sql
    .exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ledger\\_%' ESCAPE '\\' AND name NOT IN ('ledger_life', 'ledger_installation')",
    )
    .toArray()
    .map((row) => String(row.name));
  for (const table of tables) sql.exec(`DROP TABLE ${table}`);
}

/** Creates the baseline tables of a new set of books. */
export function createSchema(sql: SqlStorage): void {
  sql.exec(LIFE_TABLE);
  sql.exec(TABLES);
  sql.exec(INDEXES);
  sql.exec(IMMUTABLE_TABLES.map(immutableTriggers).join("\n"));
  sql.exec(ACCOUNT_TRIGGERS);
  sql.exec(
    "INSERT INTO ledger_schema (version) VALUES (?)",
    LEDGER_BASELINE_VERSION,
  );
}
