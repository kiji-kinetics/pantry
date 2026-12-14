import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * A month of the books (Plan 110). A month with no row is open. Phase 1
 * closes an open month at once (`close`); a repeat of the close answers the
 * months; it stays for an app that runs no checks. The month close of phase 7
 * is a lock: `begin_close` moves the month to `closing`, where the engine takes
 * only the entries of the source kinds of the close; `finish_close` closes it
 * when the proof of the app holds (`balance_proved`), and `stop_close` opens
 * it again when a check fails or an admin stops it. A closed month never
 * opens again: a later change goes to an open month.
 */
export const LEDGER_PERIOD_MACHINE = {
  name: "ledger_period",
  owner: "services/ledger/src/books.ts",
  store: { table: "ledger_period", key: "month", column: "state" },
  states: {
    open: {
      kind: "initial",
      meaning: "The month takes each entry of its dates.",
      exit: { kind: "person", surface: "app_books" },
    },
    closing: {
      kind: "intermediate",
      meaning:
        "The close posts its entries and runs its checks; the month takes no other entry.",
      exit: { kind: "repeat", command: "close_period" },
    },
    closed: {
      kind: "terminal",
      meaning: "The month takes no entry. Its entries are final.",
    },
  },
  transitions: [
    {
      event: "close",
      from: ["open"],
      to: "closed",
      by: ["app", "person"],
      guards: ["month_ended", "earlier_months_closed"],
    },
    {
      event: "begin_close",
      from: ["open"],
      to: "closing",
      by: ["app", "person"],
      guards: ["month_ended", "earlier_months_closed"],
    },
    {
      event: "finish_close",
      from: ["closing"],
      to: "closed",
      by: ["app", "person"],
      guards: ["balance_proved"],
    },
    {
      event: "stop_close",
      from: ["closing"],
      to: "open",
      by: ["app", "person"],
      guards: [],
    },
  ],
} as const satisfies MachineDefinition<"open" | "closing" | "closed">;
