// The fixed assets of the books (Plan 113 phase 2; migration step 10). An
// asset keeps its cost and the terms of its write-off; the engine knows no
// tax rule, so the method and each rate are data of the asset. The
// write-off of a business year is an entry with the source `fixed_asset` and
// `<asset id>.<year>`; what a year posted is the sum of its live entries, so
// no row stores a book value. This module is the owner of the state of an
// asset (fixed-asset.machine.ts): `in_use`, then `retired`. An asset never
// goes away and its terms never change: the triggers refuse it.
import {
  LEDGER_FIXED_ASSET_SOURCE,
  ledgerDepreciationRows,
  ledgerDepreciationTermsOf,
  type AddLedgerFixedAsset,
  type LedgerActor,
  type LedgerBusinessYear,
  type LedgerDepreciationRow,
  type LedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";

import {
  type SqlRow,
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

/** The columns of a fixed asset that never change after the add. */
const TERMS = [
  "asset_id",
  "seq",
  "name",
  "class_code",
  "rule_code",
  "acquired_on",
  "life_years",
  "method",
  "cost",
  "in_use_on",
  "rate_per_mille",
  "revised_rate_per_mille",
  "guarantee_per_100k",
  "months",
  "residual",
  "short_year_rate_decimals",
  "opening_accumulated",
  "asset_account_code",
  "asset_sub_account_code",
  "expense_account_code",
  "expense_sub_account_code",
  "credit_account_code",
  "credit_sub_account_code",
  "source_entry_id",
  "document_ids",
  "request_key",
  "request_digest",
  "actor_kind",
  "actor_id",
  "added_at",
] as const;

/**
 * The table of the fixed assets. An asset keeps its terms; only its
 * retirement writes the state, the date, the entry and who retired it, one
 * time.
 */
export const LEDGER_FIXED_ASSET_TABLE = `
CREATE TABLE ledger_fixed_asset (
  asset_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  class_code TEXT,
  rule_code TEXT,
  acquired_on TEXT NOT NULL,
  life_years INTEGER,
  method TEXT NOT NULL CHECK (method IN ('straight_line', 'declining_balance', 'equal_months', 'immediate')),
  cost INTEGER NOT NULL CHECK (cost > 0),
  in_use_on TEXT NOT NULL,
  rate_per_mille INTEGER,
  revised_rate_per_mille INTEGER,
  guarantee_per_100k INTEGER,
  months INTEGER,
  residual INTEGER NOT NULL CHECK (residual >= 0),
  short_year_rate_decimals INTEGER,
  opening_accumulated INTEGER NOT NULL CHECK (opening_accumulated >= 0),
  asset_account_code TEXT NOT NULL,
  asset_sub_account_code TEXT,
  expense_account_code TEXT NOT NULL,
  expense_sub_account_code TEXT,
  credit_account_code TEXT NOT NULL,
  credit_sub_account_code TEXT,
  source_entry_id TEXT,
  document_ids TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('in_use', 'retired')),
  retired_on TEXT,
  retire_entry_id TEXT,
  request_key TEXT NOT NULL UNIQUE,
  request_digest TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  retired_at TEXT,
  retired_by_kind TEXT,
  retired_by_id TEXT
);
CREATE TRIGGER ledger_fixed_asset_terms_fixed
BEFORE UPDATE OF ${TERMS.join(", ")} ON ledger_fixed_asset
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
CREATE TRIGGER ledger_fixed_asset_retired_once
BEFORE UPDATE ON ledger_fixed_asset WHEN OLD.state = 'retired'
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
CREATE TRIGGER ledger_fixed_asset_no_delete
BEFORE DELETE ON ledger_fixed_asset
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
`;

export function fixedAssetOfKey(
  sql: SqlStorage,
  requestKey: string,
): LedgerFixedAsset | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_fixed_asset WHERE request_key = ?",
    requestKey,
  )[0];
  return row === undefined ? undefined : fixedAssetOf(row);
}

export function readFixedAsset(
  sql: SqlStorage,
  assetId: string,
): LedgerFixedAsset | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_fixed_asset WHERE asset_id = ?",
    assetId,
  )[0];
  return row === undefined ? undefined : fixedAssetOf(row);
}

/** Each fixed asset in the order of its add, retired ones too. */
export function listFixedAssets(sql: SqlStorage): LedgerFixedAsset[] {
  return sqlRows(sql, "SELECT * FROM ledger_fixed_asset ORDER BY seq").map(
    fixedAssetOf,
  );
}

/**
 * Inserts a new fixed asset, inside the transaction of its caller, after the
 * caller checked its terms, its accounts and its documents.
 */
export function insertFixedAsset(
  sql: SqlStorage,
  record: Readonly<{
    assetId: string;
    input: AddLedgerFixedAsset;
    digest: string;
    addedAt: string;
  }>,
): LedgerFixedAsset {
  const { input } = record;
  const terms = ledgerDepreciationTermsOf(input.terms);
  const seq =
    sqlNumber(
      sqlRows(
        sql,
        "SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_fixed_asset",
      )[0]!,
      "seq",
    ) + 1;
  sql.exec(
    `INSERT INTO ledger_fixed_asset (asset_id, seq, name, class_code, rule_code, acquired_on, life_years, method, cost, in_use_on, rate_per_mille, revised_rate_per_mille, guarantee_per_100k, months, residual, short_year_rate_decimals, opening_accumulated, asset_account_code, asset_sub_account_code, expense_account_code, expense_sub_account_code, credit_account_code, credit_sub_account_code, source_entry_id, document_ids, state, request_key, request_digest, actor_kind, actor_id, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_use', ?, ?, ?, ?, ?)`,
    record.assetId,
    seq,
    input.name,
    input.classCode ?? null,
    input.ruleCode ?? null,
    input.acquiredOn,
    input.lifeYears ?? null,
    terms.method,
    terms.cost,
    terms.inUseOn,
    terms.ratePerMille,
    terms.revisedRatePerMille,
    terms.guaranteePer100k,
    terms.months,
    terms.residual,
    terms.shortYearRateDecimals,
    terms.openingAccumulated,
    input.asset.accountCode,
    input.asset.subAccountCode ?? null,
    input.expense.accountCode,
    input.expense.subAccountCode ?? null,
    input.credit.accountCode,
    input.credit.subAccountCode ?? null,
    input.sourceEntryId ?? null,
    JSON.stringify([...new Set(input.documentIds ?? [])]),
    input.requestKey,
    record.digest,
    input.actor.kind,
    input.actor.id,
    record.addedAt,
  );
  return readFixedAsset(sql, record.assetId)!;
}

/** Writes the retirement of an asset, inside the transaction of its caller. */
export function markFixedAssetRetired(
  sql: SqlStorage,
  retirement: Readonly<{
    assetId: string;
    state: "retired";
    date: string;
    entryId: string | null;
    actor: LedgerActor;
    at: string;
  }>,
): LedgerFixedAsset {
  sql.exec(
    "UPDATE ledger_fixed_asset SET state = ?, retired_on = ?, retire_entry_id = ?, retired_at = ?, retired_by_kind = ?, retired_by_id = ? WHERE asset_id = ?",
    retirement.state,
    retirement.date,
    retirement.entryId,
    retirement.at,
    retirement.actor.kind,
    retirement.actor.id,
    retirement.assetId,
  );
  return readFixedAsset(sql, retirement.assetId)!;
}

/**
 * The live write-off entries of an asset: for each business year, the entry
 * and the amount of its debit lines. A correction of an entry keeps its
 * source, so the replacement counts and the first entry does not.
 */
export function postedWriteOffs(
  sql: SqlStorage,
  assetId: string,
): ReadonlyMap<string, Readonly<{ entryId: string; amount: number }>> {
  const prefix = `${assetId}.`;
  const posted = new Map<string, { entryId: string; amount: number }>();
  for (const row of sqlRows(
    sql,
    `SELECT e.entry_id, e.source_id,
        (SELECT COALESCE(SUM(l.amount), 0) FROM ledger_line l
          WHERE l.entry_id = e.entry_id AND l.side = 'debit') AS amount
      FROM ledger_entry e
      WHERE e.source_kind = ? AND substr(e.source_id, 1, ?) = ?
        AND e.reverses_entry_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id)
      ORDER BY e.seq`,
    LEDGER_FIXED_ASSET_SOURCE,
    prefix.length,
    prefix,
  ))
    posted.set(
      sqlText(row, "source_id").slice(prefix.length, prefix.length + 7),
      {
        entryId: sqlText(row, "entry_id"),
        amount: sqlNumber(row, "amount"),
      },
    );
  return posted;
}

/**
 * The first entries of the write-off of an asset in a business year, each
 * turn of its source (live or reversed), the newest last.
 */
export function writeOffTurns(
  sql: SqlStorage,
  assetId: string,
  year: string,
): readonly string[] {
  const id = `${assetId}.${year}`;
  return sqlRows(
    sql,
    `SELECT entry_id FROM ledger_entry
      WHERE source_kind = ? AND (source_id = ? OR substr(source_id, 1, ?) = ?)
        AND reverses_entry_id IS NULL AND replaces_entry_id IS NULL
      ORDER BY seq`,
    LEDGER_FIXED_ASSET_SOURCE,
    id,
    id.length + 1,
    `${id}.`,
  ).map((row) => sqlText(row, "entry_id"));
}

/**
 * The write-off of an asset in each business year of `years` from its year
 * of use on, with what each year posted.
 */
export function assetWriteOffRows(
  sql: SqlStorage,
  asset: LedgerFixedAsset,
  years: readonly LedgerBusinessYear[],
): (LedgerDepreciationRow & Readonly<{ entryId: string | null }>)[] {
  const posted = postedWriteOffs(sql, asset.assetId);
  return ledgerDepreciationRows(
    asset.terms,
    years.map((year) => ({
      ...year,
      posted: posted.get(year.year)?.amount ?? null,
    })),
    asset.retiredOn,
  ).map((row) => ({
    ...row,
    entryId: posted.get(row.year)?.entryId ?? null,
  }));
}

function fixedAssetOf(row: SqlRow): LedgerFixedAsset {
  const optionalNumber = (column: string) => {
    const value = row[column];
    return typeof value === "number" ? value : null;
  };
  const account = (prefix: string) => ({
    accountCode: sqlText(row, `${prefix}_account_code`),
    subAccountCode: sqlOptionalText(row, `${prefix}_sub_account_code`),
  });
  return {
    assetId: sqlText(row, "asset_id"),
    seq: sqlNumber(row, "seq"),
    name: sqlText(row, "name"),
    classCode: sqlOptionalText(row, "class_code"),
    ruleCode: sqlOptionalText(row, "rule_code"),
    acquiredOn: sqlText(row, "acquired_on"),
    lifeYears: optionalNumber("life_years"),
    terms: {
      method: sqlText(row, "method") as LedgerFixedAsset["terms"]["method"],
      cost: sqlNumber(row, "cost"),
      inUseOn: sqlText(row, "in_use_on"),
      ratePerMille: optionalNumber("rate_per_mille"),
      revisedRatePerMille: optionalNumber("revised_rate_per_mille"),
      guaranteePer100k: optionalNumber("guarantee_per_100k"),
      months: optionalNumber("months"),
      residual: sqlNumber(row, "residual"),
      shortYearRateDecimals: optionalNumber("short_year_rate_decimals"),
      openingAccumulated: sqlNumber(row, "opening_accumulated"),
    },
    asset: account("asset"),
    expense: account("expense"),
    credit: account("credit"),
    sourceEntryId: sqlOptionalText(row, "source_entry_id"),
    documentIds: JSON.parse(sqlText(row, "document_ids")) as string[],
    state: sqlText(row, "state") === "retired" ? "retired" : "in_use",
    retiredOn: sqlOptionalText(row, "retired_on"),
    retireEntryId: sqlOptionalText(row, "retire_entry_id"),
    actor: sqlActor(row, "actor")!,
    addedAt: sqlText(row, "added_at"),
    retiredAt: sqlOptionalText(row, "retired_at"),
    retiredBy: sqlActor(row, "retired_by"),
    requestKey: sqlText(row, "request_key"),
    requestDigest: sqlText(row, "request_digest"),
  };
}
