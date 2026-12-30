import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

type ActiveInstallationPinRecord = Readonly<{
  grantedCapabilitiesJson: string;
  agentDefinitionId: string;
  definitionRevision: number;
  policyRevision: number;
}>;

export type AgentInstallationPinReads = Readonly<{
  readActiveInstallationPinRecord(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    installationId: string,
  ): Promise<ActiveInstallationPinRecord | null>;
}>;

export const agentInstallationPinReads = definePort<AgentInstallationPinReads>(
  "agent_installation_pin_reads",
);

export async function readInstallationPins(
  scope: OrganisationExecutionScope,
  installationId: string,
): Promise<{
  readonly grantsDigest: string;
  readonly policyDigest: string;
} | null> {
  const row = await agentInstallationPinReads
    .use()
    .readActiveInstallationPinRecord(
      scope.database,
      scope.organisationId,
      installationId,
    );
  if (row === null) return null;
  let grantedCapabilities: unknown;
  try {
    grantedCapabilities = JSON.parse(row.grantedCapabilitiesJson);
  } catch {
    return null;
  }
  return {
    grantsDigest: await digestCanonical({ grantedCapabilities }),
    policyDigest: await digestCanonical({
      agentDefinitionId: row.agentDefinitionId,
      definitionRevision: row.definitionRevision,
      policyRevision: row.policyRevision,
    }),
  };
}
