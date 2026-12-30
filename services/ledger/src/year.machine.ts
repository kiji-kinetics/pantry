import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const LEDGER_YEAR_MACHINE = {
  name: "ledger_year",
  owner: "services/ledger/src/years.ts",
  store: { table: "ledger_year", key: "year", column: "state" },
  states: {
    open: {
      kind: "initial",
      meaning: "The year takes its year-end entries and its write-off.",
      exit: { kind: "person", surface: "app_books" },
    },
    closed: {
      kind: "terminal",
      meaning: "The statements of the year are final.",
    },
  },
  transitions: [
    {
      event: "close",
      from: ["open"],
      to: "closed",
      by: ["app", "person"],
      guards: [
        "months_closed",
        "no_draft_waits",
        "checks_done",
        "statements_proved",
      ],
    },
  ],
} as const satisfies MachineDefinition<"open" | "closed">;
