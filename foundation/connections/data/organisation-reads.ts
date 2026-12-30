import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationEnvironment } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";

export type OrganisationConnectionReads = Readonly<{
  communicationDestinationIsConfigured(
    db: OrganisationQuerySource,
    organisationId: string,
  ): Promise<boolean>;
  accountReachesCommunicationDestination(
    db: OrganisationQuerySource,
    organisationId: string,
    integrationAccountId: string,
  ): Promise<boolean>;
  currentProviderManifestVersion(
    manifestDatabase: GlobalDatabase,
    provider: string,
    environment: OrganisationEnvironment,
  ): Promise<number | null>;
}>;

export const organisationConnectionReads =
  definePort<OrganisationConnectionReads>("organisation_connection_reads");
