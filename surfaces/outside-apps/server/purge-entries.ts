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
