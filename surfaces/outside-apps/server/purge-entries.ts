/**
 * The purge entries of the outside AI apps (MCP-01): what the purge of an
 * archived Organisation does with each table. See `purge-catalogue.ts` of
 * tenancy for the actions and the order rule.
 */
import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const OUTSIDE_APPS_PURGE_ENTRIES = [
  {
    order: 1920,
    table: "outside_app_connection",
    action: "erase",
    statement: "DELETE FROM outside_app_connection",
  },
  {
    order: 1930,
    table: "outside_app_permission",
    action: "erase",
    statement: "DELETE FROM outside_app_permission",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
