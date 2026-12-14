import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * A fixed entry of the books (Plan 110 phase 6): a contract that posts the
 * same entry each month from its first month to its end month, such as rent
 * or a loan. A person ends it from a month on (`end`): it then posts nothing
 * from that month, and it never goes away, because its posted entries name
 * it. The end cannot leave a live entry of the fixed entry in a month from
 * the end on; a person reverses that entry first. An ended fixed entry does
 * not change again.
 */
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
