import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * One command that the Portal chat agent sends to a person's Kitchen page
 * (Plan 81, Refactor 18 step 20). The Session stores it in its outbox, the
 * page runs it and sends a receipt, and the Session copies the outcome to the
 * Portal projection in D1. The outbox also holds the effects of other tools,
 * so `rows` selects the surface effects by the kind of their request.
 */
export const BAKERY_SURFACE_EFFECT_MACHINE = {
  name: "bakery_surface_effect",
  owner: "areas/kitchen/server/actors/bakery-surface-effect.ts",
  store: {
    table: "actor_outbox",
    key: "effect_id",
    column: "state_kind",
    since: "updated_at",
    rows: "json_extract(request_envelope, '$.kind') = 'bakery_surface_effect.v1'",
  },
  states: {
    dispatching: {
      kind: "initial",
      meaning:
        "The command waits for the page's receipt. The Session publishes it to the page until its deadline, 20 seconds after the call.",
      exit: {
        kind: "due",
        reconciler: "bakery_surface_effects",
        afterMs: 60_000,
      },
    },
    settled: {
      kind: "intermediate",
      meaning:
        "The page sent a valid receipt. The Session copies it to the Portal projection, and retries a failed copy with a backoff.",
      exit: {
        kind: "due",
        reconciler: "bakery_surface_effects",
        afterMs: 60 * 60_000,
      },
    },
    indeterminate: {
      kind: "intermediate",
      meaning:
        "The turn was cancelled or the deadline passed before a receipt. The outcome on the page is unknown; the Session copies that to the Portal projection.",
      exit: {
        kind: "due",
        reconciler: "bakery_surface_effects",
        afterMs: 60 * 60_000,
      },
    },
    reconciled: {
      kind: "terminal",
      meaning:
        "The Portal projection holds the outcome of the command: its receipt or the unknown outcome.",
    },
    quarantined: {
      kind: "terminal",
      meaning:
        "Recovery cannot use the record, or the copy to the Portal projection failed too many times. A waiting command reads as unknown.",
    },
  },
  transitions: [
    {
      event: "publish",
      from: ["dispatching"],
      to: "dispatching",
      by: ["agent", "session_alarm"],
      guards: [],
    },
    {
      event: "settle",
      from: ["dispatching"],
      to: "settled",
      by: ["page"],
      guards: [],
    },
    {
      event: "lose",
      from: ["dispatching"],
      to: "indeterminate",
      by: ["session_alarm", "agent"],
      guards: [],
    },
    {
      event: "reconcile",
      from: ["settled", "indeterminate"],
      to: "reconciled",
      by: ["page", "session_alarm"],
      guards: [],
    },
    {
      event: "quarantine",
      from: ["dispatching", "settled", "indeterminate"],
      to: "quarantined",
      by: ["session_alarm"],
      guards: [],
    },
  ],
} as const satisfies MachineDefinition;
