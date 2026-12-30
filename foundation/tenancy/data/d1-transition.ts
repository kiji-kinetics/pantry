import type { MachineStore } from "@kiji-kinetics/std/state-machine";

type SqlValue = string | number | null;

export function prepareD1Transition(
  database: Readonly<{ prepare(query: string): D1PreparedStatement }>,
  store: MachineStore,
  input: Readonly<{
    where: Readonly<Record<string, SqlValue>>;
    from: Readonly<{ state: string; revision: number }>;
    to: string;
    set?: Readonly<Record<string, SqlValue>>;
    updatedAt: number;
  }>,
): D1PreparedStatement {
  const set = Object.entries(input.set ?? {});
  const where = Object.entries(input.where);
  const assignments = [
    `${store.column} = ?`,
    ...set.map(([column]) => `${column} = ?`),
    "revision = revision + 1",
    "updated_at = ?",
  ];
  const guards = [
    ...where.map(([column]) => `${column} = ?`),
    `${store.column} = ?`,
    "revision = ?",
  ];
  return database
    .prepare(
      `UPDATE ${store.table} SET ${assignments.join(", ")} WHERE ${guards.join(" AND ")}`,
    )
    .bind(
      input.to,
      ...set.map(([, value]) => value),
      input.updatedAt,
      ...where.map(([, value]) => value),
      input.from.state,
      input.from.revision,
    );
}

export function d1TransitionApplied(result: D1Result): boolean {
  return result.meta.changes === 1;
}
