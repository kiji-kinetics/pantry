import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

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
