import type { PendingOperation } from "@kiji-kinetics/control-api";

type DecisionQueue = Readonly<{
  current: PendingOperation | null;
  waiting: number;
  later: number;
}>;

export function decisionQueue(
  operations: readonly PendingOperation[],
  later: ReadonlySet<string>,
): DecisionQueue {
  const now = operations
    .filter((operation) => !later.has(operation.id))
    .sort(firstToEnd);
  return {
    current: now[0] ?? null,
    waiting: now.length,
    later: operations.length - now.length,
  };
}

function firstToEnd(left: PendingOperation, right: PendingOperation): number {
  return (
    left.expiresAt - right.expiresAt ||
    left.createdAt - right.createdAt ||
    left.id.localeCompare(right.id)
  );
}

export function arrivedDecisions(
  seen: ReadonlySet<string>,
  next: readonly PendingOperation[],
): readonly string[] {
  return next.map(({ id }) => id).filter((id) => !seen.has(id));
}
