import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const ACTOR_RUNTIME_PURGE_ENTRIES = [
  {
    order: 1150,
    table: "durable_object_registry",
    action: "keep",
    reason:
      "The Actor registry, which the placement owns. The harness erasure empties the Actors that it names.",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
