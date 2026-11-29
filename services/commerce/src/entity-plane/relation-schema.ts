import type { CommerceDatabase, CommerceSqlValue } from "../database.ts";

export function normalizeRelationSql(value: string): string {
  return value.replace(/\s+/gu, " ").trim().replace(/;$/u, "");
}

export function assertExactRelationColumns(
  database: CommerceDatabase,
  relationName: string,
  expectedColumns: readonly string[],
): void {
  const columns = database
    .prepare(`PRAGMA table_info(${relationName})`)
    .all<Readonly<{ name: string }>>()
    .map((row) => row.name);
  if (
    columns.length !== expectedColumns.length ||
    columns.some((column, index) => column !== expectedColumns[index])
  ) {
    throw new Error(`${relationName} columns drifted`);
  }
}

export function relationTableHasIndex(
  database: CommerceDatabase,
  tableName: string,
  indexName: string,
): boolean {
  return database
    .prepare(`PRAGMA index_list(${quoteIdentifier(tableName)})`)
    .all<Readonly<{ name: string }>>()
    .some((row) => row.name === indexName);
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function explainUsesIndex(
  database: CommerceDatabase,
  sql: string,
  bindings: readonly CommerceSqlValue[],
  indexName: string,
): boolean {
  return database
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all<Readonly<{ detail: string }>>(...bindings)
    .some((row) => row.detail.includes(indexName));
}
