import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const BILLING_PURGE_ENTRIES = [
  {
    order: 1275,
    table: "organisation_billing_account",
    action: "erase",
    statement: "DELETE FROM organisation_billing_account",
  },
  {
    order: 1276,
    table: "organisation_plan_subscription",
    action: "erase",
    statement: "DELETE FROM organisation_plan_subscription",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
