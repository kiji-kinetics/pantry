import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const ASSIGNMENT_ABANDON_AFTER_MS = 30 * 60_000;

export const CASE_ASSIGNMENT_MACHINE = {
  name: "case_assignment",
  owner: "foundation/conversation/actors/case/lifecycle.ts",
  store: {
    table: "case_assignment",
    key: "assignment_id",
    column: "lifecycle_json",
    path: "$.kind",
    since:
      "COALESCE(json_extract(lifecycle_json, '$.start.acceptedAt'), assigned_at)",
  },
  states: {
    assigned: {
      kind: "initial",
      meaning: "The Case named the Session; no turn has begun.",
      exit: {
        kind: "due",
        reconciler: "abandoned_assignments",
        afterMs: ASSIGNMENT_ABANDON_AFTER_MS,
      },
    },
    running: {
      kind: "intermediate",
      meaning: "A turn of the Session works on the assignment.",
      exit: {
        kind: "due",
        reconciler: "abandoned_assignments",
        afterMs: ASSIGNMENT_ABANDON_AFTER_MS,
      },
    },
    settled: {
      kind: "terminal",
      meaning:
        "The assignment ended: completed, cancelled, failed, out of budget or abandoned.",
    },
  },
  transitions: [
    {
      event: "begin",
      from: ["assigned"],
      to: "running",
      by: ["system"],
      guards: [],
    },
    {
      event: "settle",
      from: ["running"],
      to: "settled",
      by: ["system"],
      guards: [],
    },
    {
      event: "abandon",
      from: ["assigned", "running"],
      to: "settled",
      by: ["system"],
      guards: ["session_quiescent"],
    },
  ],
} as const satisfies MachineDefinition;
