import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * The life of a set of books (Plan 110). The provision makes the books in
 * `provisioned`; the setup of the app adds the chart and the opening entry.
 * The erase is outside I/O, so it is two steps: `begin_erase` writes
 * `erasing` first, and from then each other route answers `books_erasing`;
 * the files go page by page; `finish_erase` drops each table in one
 * transaction and keeps this row as the tombstone. An erased id is never
 * used again.
 */
export const LEDGER_BOOKS_LIFE_MACHINE = {
  name: "ledger_books_life",
  owner: "services/ledger/src/books.ts",
  store: { table: "ledger_life", key: "state", column: "state" },
  states: {
    provisioned: {
      kind: "initial",
      meaning: "The app has its books; the chart and the opening wait.",
      exit: { kind: "person", surface: "app_books_setup" },
    },
    set_up: {
      kind: "intermediate",
      meaning: "The books take entries. They end only by the erase.",
      exit: { kind: "person", surface: "app_purge" },
    },
    erasing: {
      kind: "intermediate",
      meaning:
        "The erase deletes the files. Each other route answers books_erasing.",
      exit: { kind: "repeat", command: "erase_books" },
    },
    erased: {
      kind: "terminal",
      meaning:
        "Only this row stays, for ever. Each route answers books_erased.",
    },
  },
  transitions: [
    {
      event: "set_up",
      from: ["provisioned"],
      to: "set_up",
      by: ["app", "person"],
      guards: ["opening_balanced"],
    },
    {
      event: "begin_erase",
      from: ["provisioned", "set_up"],
      to: "erasing",
      by: ["operator"],
      guards: [],
    },
    {
      event: "finish_erase",
      from: ["erasing"],
      to: "erased",
      by: ["operator"],
      guards: ["no_file_left"],
    },
  ],
} as const satisfies MachineDefinition<
  "provisioned" | "set_up" | "erasing" | "erased"
>;
