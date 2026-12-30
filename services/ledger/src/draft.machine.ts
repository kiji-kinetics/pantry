import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const LEDGER_DRAFT_MACHINE = {
  name: "ledger_draft",
  owner: "services/ledger/src/drafts.ts",
  store: { table: "ledger_draft", key: "draft_id", column: "state" },
  states: {
    waiting: {
      kind: "initial",
      meaning: "The draft waits on the Books page for a person.",
      exit: { kind: "person", surface: "app_books" },
    },
    posted: {
      kind: "terminal",
      meaning: "A person confirmed the draft; its entry is posted.",
    },
    dismissed: {
      kind: "terminal",
      meaning: "A person set the draft aside. Its documents stay.",
    },
  },
  transitions: [
    {
      event: "revise",
      from: ["waiting"],
      to: "waiting",
      by: ["agent", "app", "person"],
      guards: ["version_seen"],
    },
    {
      event: "confirm",
      from: ["waiting"],
      to: "posted",
      by: ["person", "app"],
      guards: ["version_seen"],
    },
    {
      event: "dismiss",
      from: ["waiting"],
      to: "dismissed",
      by: ["person"],
      guards: ["version_seen"],
    },
  ],
} as const satisfies MachineDefinition<"waiting" | "posted" | "dismissed">;
