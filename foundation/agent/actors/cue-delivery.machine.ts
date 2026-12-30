import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const CUE_CLAIM_ABANDONED_AFTER_MS = 15 * 60_000;

export const CUE_DELIVERY_MACHINE = {
  name: "cue_delivery",
  owner: "foundation/agent/actors/cue-delivery.ts",
  store: {
    table: "cue_delivery",
    key: "cue_id",
    column: "state",
    since: "claimed_at",
  },
  states: {
    claimed: {
      kind: "initial",
      meaning:
        "A queue consumer holds the Cue for its lease. After the lease, a retry of the message may claim it again.",
      exit: {
        kind: "due",
        reconciler: "cue_claims",
        afterMs: CUE_CLAIM_ABANDONED_AFTER_MS,
      },
    },
    delivered: {
      kind: "terminal",
      meaning:
        "The Cue has its outcome: proposed, failed, or suppressed by its limits.",
    },
  },
  transitions: [
    {
      event: "reclaim",
      from: ["claimed"],
      to: "claimed",
      by: ["queue"],
      guards: ["lease_ended"],
    },
    {
      event: "complete",
      from: ["claimed"],
      to: "delivered",
      by: ["queue"],
      guards: ["same_lease"],
    },
    {
      event: "abandon",
      from: ["claimed"],
      to: "delivered",
      by: ["alarm"],
      guards: ["claim_abandoned"],
    },
  ],
} as const satisfies MachineDefinition;
