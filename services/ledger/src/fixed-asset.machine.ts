import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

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
