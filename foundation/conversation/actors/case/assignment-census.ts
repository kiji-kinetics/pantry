import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { MachineCensus } from "@kiji-kinetics/actor-runtime/actors/lifecycle/machine-census";
import { ASSIGNMENT_ABANDON_AFTER_MS } from "./assignment.machine";
import { activeAssignmentTimes } from "./lifecycle";

export function hasStaleAssignment(sql: SqlStorage, now: number): boolean {
  return activeAssignmentTimes(sql).some(
    (since) => since + ASSIGNMENT_ABANDON_AFTER_MS <= now,
  );
}

export function logAbandonSkipped(
  fields: Readonly<{
    reason: string;
    case_id?: string;
    assignment_id?: string;
  }>,
): void {
  traceWarn("case.assignment_abandon_skipped", {
    requestId: newRequestId(),
    ...fields,
  });
}

export function staleAssignmentCensus(
  sql: SqlStorage,
  alarm: number | null,
  now: number,
): MachineCensus | null {
  const stale = activeAssignmentTimes(sql).filter(
    (since) => since + ASSIGNMENT_ABANDON_AFTER_MS <= now,
  ).length;
  if (stale === 0) return null;
  const meta = sql
    .exec<{ kind: string | null }>(
      "SELECT json_extract(lifecycle_json, '$.kind') AS kind FROM case_meta WHERE singleton = 1",
    )
    .toArray()[0];
  const caseKind = meta?.kind ?? "no_meta";
  return {
    machine: "case_assignment_stale",
    states: { [`${caseKind}:${alarm === null ? "no_alarm" : "alarm"}`]: stale },
  };
}
