import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * A draft of the books (Plan 110): an entry that waits for a person, such as
 * a receipt that a person added. A model read of the receipt fills it in
 * (`revise`, the next version). A person confirms it on the Books page, and
 * it posts as an entry in the same transaction (`confirm`), or sets it aside
 * (`dismiss`). The app confirms a receipt that passes its rule for a post
 * with no person. Each decision carries the version that its maker saw; an
 * older version is stale. A posted or a dismissed draft does not change
 * again: a wrong entry is reversed.
 */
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
