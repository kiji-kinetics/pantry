import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type ProviderWorkReads = Readonly<{
  pendingOperation(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<Readonly<{ operationId: string }> | null>;
  unresolved(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<boolean>;
}>;

export const providerWorkReads = definePort<ProviderWorkReads>(
  "provider_work_reads",
);
