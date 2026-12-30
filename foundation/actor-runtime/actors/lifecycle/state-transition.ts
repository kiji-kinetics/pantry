import type { MachineStore } from "@kiji-kinetics/std/state-machine";

const COLUMN_NAME = /^[a-z_][a-z0-9_]*$/u;

export function writeActorTransition(
  sql: SqlStorage,
  store: MachineStore,
  input: Readonly<{
    key: string | number;
    from: string;
    value: string | number;
    match?: Readonly<Record<string, SqlStorageValue>>;
    set?: Readonly<Record<string, SqlStorageValue>>;
  }>,
): boolean {
  const stored =
    store.path === undefined
      ? store.column
      : `json_extract(${store.column}, '${store.path}')`;
  const set = Object.entries(input.set ?? {});
  const match = Object.entries(input.match ?? {});
  for (const [column] of [...set, ...match])
    if (!COLUMN_NAME.test(column))
      throw new Error(`state_transition_column_invalid:${column}`);
  const updated = sql.exec(
    `UPDATE ${store.table}
        SET ${[store.column, ...set.map(([column]) => column)]
          .map((column) => `${column} = ?`)
          .join(", ")}
      WHERE ${store.key} = ? AND ${stored} = ?${
        store.rows === undefined ? "" : ` AND (${store.rows})`
      }${match.map(([column]) => ` AND ${column} IS ?`).join("")}`,
    input.value,
    ...set.map(([, value]) => value),
    input.key,
    input.from,
    ...match.map(([, value]) => value),
  );
  return updated.rowsWritten > 0;
}
