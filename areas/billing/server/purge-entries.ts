/**
 * The purge entries of the tables of the Billing area: what the purge of an
 * archived Organisation does with each one. See `purge-catalogue.ts` of
 * tenancy for the actions and the order rule.
 */
import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const BILLING_PURGE_ENTRIES = [
  {
    // The Stripe customer id names no person. The Stripe account keeps its
    // own record of the customer and of each invoice.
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
