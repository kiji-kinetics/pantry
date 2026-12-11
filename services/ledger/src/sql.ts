// Small readers of the rows of a Durable Object's SQLite.
import type { LedgerActor } from "@kiji-kinetics/ledger-contracts";

export type SqlRow = Readonly<Record<string, SqlStorageValue>>;

export function sqlRows(
  sql: SqlStorage,
  query: string,
  ...bindings: (string | number | null)[]
): SqlRow[] {
  return sql
    .exec<Record<string, SqlStorageValue>>(query, ...bindings)
    .toArray();
}

export function sqlText(row: SqlRow, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`${column} is not text`);
  return value;
}

export function sqlOptionalText(row: SqlRow, column: string): string | null {
  const value = row[column];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error(`${column} is not text`);
  return value;
}

export function sqlNumber(row: SqlRow, column: string): number {
  const value = row[column];
  if (value === null) return 0;
  if (typeof value !== "number") throw new Error(`${column} is not a number`);
  return value;
}

/** The actor of the columns `<prefix>_kind` and `<prefix>_id`, or null. */
export function sqlActor(row: SqlRow, prefix: string): LedgerActor | null {
  const kind = sqlOptionalText(row, `${prefix}_kind`);
  if (kind === null) return null;
  return {
    kind: kind === "agent" ? "agent" : kind === "app" ? "app" : "person",
    id: sqlText(row, `${prefix}_id`),
  };
}
