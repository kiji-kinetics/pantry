import type { IntegrationProvider } from "@kiji-kinetics/connections/data/integration-account";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationEnvironment } from "@kiji-kinetics/tenancy/data/control-plane";
import type { VaultHandle } from "./domain";

export type IntegrationCredentialReads = Readonly<{
  accountRemovalCleanupHoldsHandle(
    db: OrganisationDatabase,
    cleanup: Readonly<{
      cleanupId: string;
      organisationId: OrganisationId;
      integrationAccountId: IntegrationAccountId;
      provider: IntegrationProvider;
      environment: OrganisationEnvironment;
      providerAccountId: string;
      providerConnectionId: string;
      handle: VaultHandle;
    }>,
  ): Promise<boolean>;
}>;

export const integrationCredentialReads =
  definePort<IntegrationCredentialReads>("integration_credential_reads");
