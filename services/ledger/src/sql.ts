// Small readers of the rows of a Durable Object's SQLite.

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
