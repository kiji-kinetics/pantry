import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * A business year of the books (Plan 113 phase 2). A year with no row is
 * open. `close` needs each month of the year and each earlier year closed
 * (`months_closed`), no draft that waits in the year (`no_draft_waits`),
 * each check of the app done (`checks_done`), and the two figures of the
 * proof equal to the statements (`statements_proved`). A closed month takes
 * no entry, so a closed year takes none; the close keeps the proof. A
 * closed year never opens again: a later change goes into the open year.
 */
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
