import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const HAND_BAKE_MACHINE = {
  name: "bake_hand_record",
  owner: "areas/kitchen/server/bakes/hand-records.ts",
  store: {
    table: "bake_hand_record",
    key: "record_id",
    column: "state",
    since: "changed_at",
  },
  states: {
    recording: {
      kind: "initial",
      meaning:
        "A person recorded the bake, and Commerce has not answered. Nobody knows yet if the counter stock rose.",
      exit: { kind: "person", surface: "portal_bakes" },
    },
    recorded: {
      kind: "intermediate",
      meaning:
        "The counter stock has the good pieces of the bake. A person can correct or undo it.",
      exit: { kind: "person", surface: "portal_bakes" },
    },
    correcting: {
      kind: "intermediate",
      meaning:
        "A person gave another count of good pieces, and Commerce has not answered.",
      exit: { kind: "person", surface: "portal_bakes" },
    },
    undoing: {
      kind: "intermediate",
      meaning: "A person undid the bake, and Commerce has not answered.",
      exit: { kind: "person", surface: "portal_bakes" },
    },
    undone: {
      kind: "terminal",
      meaning:
        "The bake counts as nothing: its pieces left the counter stock, and it has no waste.",
    },
    refused: {
      kind: "terminal",
      meaning:
        "Commerce refused the increase. The bake counts as nothing, and the stock did not change.",
    },
  },
  transitions: [
    {
      event: "settle_record",
      from: ["recording"],
      to: "recorded",
      by: ["platform"],
      guards: [],
    },
    {
      event: "refuse_record",
      from: ["recording"],
      to: "refused",
      by: ["platform"],
      guards: [],
    },
    {
      event: "correct",
      from: ["recorded"],
      to: "correcting",
      by: ["person"],
      guards: ["person_may_operate", "revision_seen"],
    },
    {
      event: "settle_correction",
      from: ["correcting"],
      to: "recorded",
      by: ["platform"],
      guards: [],
    },
    {
      event: "withdraw_correction",
      from: ["correcting"],
      to: "recorded",
      by: ["platform"],
      guards: [],
    },
    {
      event: "undo",
      from: ["recorded"],
      to: "undoing",
      by: ["person"],
      guards: ["person_may_operate", "revision_seen"],
    },
    {
      event: "settle_undo",
      from: ["undoing"],
      to: "undone",
      by: ["platform"],
      guards: [],
    },
    {
      event: "withdraw_undo",
      from: ["undoing"],
      to: "recorded",
      by: ["platform"],
      guards: [],
    },
  ],
} as const satisfies MachineDefinition;
