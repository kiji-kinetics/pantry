/** A value of a derived relation's row. */
export type DerivedRelationValue = string | number | null;

/** The part of a SQLite store that the sync needs. */
interface DerivedRelationDatabase {
  prepare(query: string): {
    all(
      ...bindings: readonly DerivedRelationValue[]
    ): readonly Readonly<Record<string, DerivedRelationValue>>[];
    run(...bindings: readonly DerivedRelationValue[]): unknown;
  };
}

/** A table whose rows its object derives from other tables. */
type DerivedRelation = Readonly<{
  table: string;
  /** Every column of the table, in the order of each row's values. */
  columns: readonly string[];
  /** The table's primary key. */
  keyColumns: readonly string[];
}>;

/** The rows of one owner, for example `merchant_id = ?`, or of all: `1 = 1`. */
type DerivedRelationOwner = Readonly<{
  predicate: string;
  bindings: readonly DerivedRelationValue[];
}>;

/** The attribute values that a commerce query filters and orders by. */
export const COMMERCE_ATTRIBUTE_RELATION_ROWS = {
  table: "commerce_entity_attribute_relation_index",
  columns: [
    "merchant_id",
    "subject_kind",
    "entity_origin",
    "entity_type",
    "entity_id",
    "list_id",
    "entry_id",
    "entity_revision",
    "attribute_id",
    "definition_revision",
    "value_kind",
    "comparable_text",
    "comparable_integer",
    "comparable_real",
    "comparable_boolean",
  ],
  keyColumns: [
    "merchant_id",
    "subject_kind",
    "entity_origin",
    "entity_type",
    "entity_id",
    "list_id",
    "entry_id",
    "entity_revision",
    "attribute_id",
  ],
} as const satisfies DerivedRelation;

/**
 * The relationships that a commerce query follows. The engine and the Platform
 * store these rows in tables with different names.
 */
export const COMMERCE_RELATIONSHIP_RELATION_ROWS = {
  columns: [
    "merchant_id",
    "relationship_origin",
    "relationship_id",
    "relationship_revision",
    "definition_origin",
    "definition_id",
    "definition_revision",
    "sensitivity",
    "source_origin",
    "source_type_id",
    "source_entity_id",
    "target_origin",
    "target_type_id",
    "target_entity_id",
    "payload_json",
    "provenance_json",
  ],
  keyColumns: ["merchant_id", "relationship_origin", "relationship_id"],
} as const satisfies Omit<DerivedRelation, "table">;

/**
 * Makes the owner's rows equal to `desired` and writes only the rows that
 * differ. Durable Object SQLite bills every written row and index entry. A
 * merchant object refreshes its relations each time it starts and an
 * Organisation object after each applied delivery, so a refresh that finds no
 * change must write nothing, and one change must not write the whole relation.
 * Two desired rows with one key keep the later one.
 */
export function syncDerivedRelationRows(
  database: DerivedRelationDatabase,
  relation: DerivedRelation,
  owner: DerivedRelationOwner,
  desired: readonly (readonly DerivedRelationValue[])[],
): void {
  const keyIndexes = relation.keyColumns.map((column) => {
    const index = relation.columns.indexOf(column);
    if (index === -1)
      throw new Error(`${relation.table} key column ${column} is not listed`);
    return index;
  });
  const keyOf = (row: readonly DerivedRelationValue[]): string =>
    JSON.stringify(keyIndexes.map((index) => row[index] ?? null));
  const pending = new Map<string, readonly DerivedRelationValue[]>();
  for (const row of desired) pending.set(keyOf(row), row);
  const columnList = relation.columns.join(", ");
  const existing = database
    .prepare(
      `SELECT ${columnList} FROM ${relation.table} WHERE ${owner.predicate}`,
    )
    .all(...owner.bindings);
  const deleteRow = database.prepare(
    `DELETE FROM ${relation.table} WHERE ${relation.keyColumns
      .map((column) => `${column} = ?`)
      .join(" AND ")}`,
  );
  for (const record of existing) {
    const row = relation.columns.map((column) => record[column] ?? null);
    const key = keyOf(row);
    const wanted = pending.get(key);
    if (
      wanted !== undefined &&
      row.every((value, index) => value === (wanted[index] ?? null))
    ) {
      pending.delete(key);
      continue;
    }
    deleteRow.run(...keyIndexes.map((index) => row[index] ?? null));
  }
  if (pending.size === 0) return;
  const insertRow = database.prepare(
    `INSERT INTO ${relation.table} (${columnList})
     VALUES (${relation.columns.map(() => "?").join(", ")})`,
  );
  for (const row of pending.values()) insertRow.run(...row);
}
