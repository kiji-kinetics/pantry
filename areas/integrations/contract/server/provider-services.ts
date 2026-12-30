import type { OrganisationDatabaseSession } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { ActiveIntegrationProvider } from "@kiji-kinetics/connections/data/integration-provider-directory";

type ReconcileProviderManifestObservations = (input: {
  readonly env: Env;
  readonly organisationId: OrganisationId;
  readonly now: number;
  readonly fetcher: typeof fetch;
}) => Promise<number>;

type ReadProviderCleanupContext = (
  input: Readonly<{
    db: Pick<OrganisationDatabaseSession, "prepare">;
    integrationAccountId: IntegrationAccountId;
    provider: ActiveIntegrationProvider;
    removeApplicationSubscription: boolean;
  }>,
) => Promise<string | null>;

export type ProviderServices = Readonly<{
  reconcileProviderManifestObservations: ReconcileProviderManifestObservations;
  readProviderCleanupContext: ReadProviderCleanupContext;
}>;

export const providerServices =
  definePort<ProviderServices>("provider_services");
