import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * A month of the books (Plan 110). A month with no row is open. Phase 1
 * closes an open month at once (`close`). The month close of phase 7 posts
 * its own entries first: `begin_close` moves the month to `closing`, where
 * the engine takes only the entries of the close, and `finish_close` closes
 * it. No route sends `begin_close` before phase 7. A closed month never opens
 * again: a later change goes to an open month.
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
      meaning: "The close posts its entries; the month takes no other entry.",
      exit: { kind: "person", surface: "app_books" },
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
  ],
} as const satisfies MachineDefinition<"open" | "closing" | "closed">;
