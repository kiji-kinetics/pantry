/**
 * The purge entries of the tables of the integrations (Refactor 17): what the purge of
 * an archived Organisation does with each one. The Worker joins the entries
 * of each table owner in the order of `order` and gives the list to tenancy
 * (`organisation-lifecycle-port.ts`). See `purge-catalogue.ts` of tenancy
 * for the actions and the order rule.
 */
import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const INTEGRATIONS_PURGE_ENTRIES = [
  {
    order: 520,
    table: "credential_rotation",
    action: "erase",
    statement: "DELETE FROM credential_rotation",
  },
  {
    order: 720,
    table: "mail_classification_eligibility",
    action: "erase",
    statement: "DELETE FROM mail_classification_eligibility",
  },
  {
    order: 760,
    table: "provider_account_cleanup",
    action: "erase",
    statement: "DELETE FROM provider_account_cleanup",
  },
  {
    order: 765,
    table: "google_profile_link",
    action: "erase",
    statement: "DELETE FROM google_profile_link",
  },
  // Refactor 19 removed the custom connectors. The table stays, because
  // provider_connection and integration_account still name it in a foreign
  // key, so an erasure still clears it.
  {
    order: 1050,
    table: "custom_connector",
    action: "erase",
    statement: "DELETE FROM custom_connector",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
