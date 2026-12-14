import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

/**
 * A fixed asset of the books (Plan 113 phase 2): a thing that the shop uses
 * for more than a year. It takes a write-off in each business year from its
 * year of use. A person takes it out of use (`retire`): one entry moves the
 * rest of its book value to a loss account, and it takes no write-off from
 * the year of that date on. The retirement cannot leave a live write-off
 * entry in that year or a later one; a person reverses that entry first. A
 * retired asset does not change again, and no asset goes away, because its
 * entries name it.
 */
export const LEDGER_FIXED_ASSET_MACHINE = {
  name: "ledger_fixed_asset",
  owner: "services/ledger/src/fixed-assets.ts",
  store: { table: "ledger_fixed_asset", key: "asset_id", column: "state" },
  states: {
    in_use: {
      kind: "initial",
      meaning: "The asset takes a write-off in each business year.",
      exit: { kind: "person", surface: "app_books" },
    },
    retired: {
      kind: "terminal",
      meaning:
        "A person took the asset out of use; the rest of its value is a loss.",
    },
  },
  transitions: [
    {
      event: "retire",
      from: ["in_use"],
      to: "retired",
      by: ["app", "person"],
      guards: ["no_write_off_from_retirement"],
    },
  ],
} as const satisfies MachineDefinition<"in_use" | "retired">;
