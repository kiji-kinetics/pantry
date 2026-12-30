import type { OrganisationDatabaseSession } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

type StatementSession = Pick<OrganisationDatabaseSession, "prepare">;

export type ProviderAttemptSupportReference = Readonly<{
  supportReference: string;
  organisationId: string;
  environment: string;
  actorUserId: string;
  correlationId: string;
  route: string;
  operation: string;
  reasonCode: string;
  retryClassification: "retryable" | "terminal";
  now: number;
  provider: string;
  adapterOperation: string;
  lifecycleBefore: string;
  redactedProviderStatus: string | null;
  redactedProviderRequestId: string | null;
  durableReceipts: string;
  lastSuccessfulPhase: string | null;
}>;

export type ConnectionFlowParts = Readonly<{
  prepareResolveOpenSupportReferences(
    session: StatementSession,
    input: {
      readonly organisationId: OrganisationId;
      readonly provider?: string;
      readonly now: number;
    },
  ): D1PreparedStatement;
  prepareProviderAttemptSupportReference(
    session: StatementSession,
    input: ProviderAttemptSupportReference,
  ): D1PreparedStatement;
  prepareCommunicationDestinationAccount(
    session: StatementSession,
    input: Readonly<{
      organisationId: string;
      integrationAccountId: string;
      now: number;
    }>,
  ): D1PreparedStatement;
  prepareCredentialRefReplacement(
    session: StatementSession,
    input: Readonly<{
      organisationId: string;
      provider: string;
      previousCredentialRef: string;
      replacementCredentialRef: string;
    }>,
  ): D1PreparedStatement;
}>;

export const connectionFlowParts = definePort<ConnectionFlowParts>(
  "connection_flow_parts",
);
