import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const LEDGER_FIXED_ENTRY_MACHINE = {
  name: "ledger_fixed_entry",
  owner: "services/ledger/src/fixed-entries.ts",
  store: {
    table: "ledger_fixed_entry",
    key: "fixed_entry_id",
    column: "state",
  },
  states: {
    active: {
      kind: "initial",
      meaning:
        "The fixed entry posts in each month from its first month to its end month.",
      exit: { kind: "person", surface: "app_books" },
    },
    ended: {
      kind: "terminal",
      meaning:
        "A person ended the fixed entry; it posts nothing from its end on.",
    },
  },
  transitions: [
    {
      event: "end",
      from: ["active"],
      to: "ended",
      by: ["app", "person"],
      guards: ["no_post_from_end"],
    },
  ],
} as const satisfies MachineDefinition<"active" | "ended">;
