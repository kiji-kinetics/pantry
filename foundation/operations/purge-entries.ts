/**
 * The purge entries of the tables of the operations (FND-12): what the purge
 * of an archived Organisation does with each one. See `purge-catalogue.ts` of
 * tenancy for the actions and the order rule.
 */
import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const OPERATIONS_PURGE_ENTRIES = [
  {
    order: 45,
    table: "activity",
    action: "erase",
    statement: "DELETE FROM activity",
  },
  {
    order: 46,
    table: "operation_decision",
    action: "erase",
    statement: "DELETE FROM operation_decision",
  },
  {
    order: 47,
    table: "event_watch",
    action: "erase",
    statement: "DELETE FROM event_watch",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
