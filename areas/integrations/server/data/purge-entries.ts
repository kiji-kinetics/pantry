import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const INTEGRATIONS_PURGE_ENTRIES = [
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
  {
    order: 1050,
    table: "custom_connector",
    action: "erase",
    statement: "DELETE FROM custom_connector",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
