import type { AgentInstallationPinReads } from "@kiji-kinetics/control/worker/installation-pins";

export const AGENT_INSTALLATION_PIN_READS: AgentInstallationPinReads = {
  async readActiveInstallationPinRecord(db, organisationId, installationId) {
    return db
      .prepare(
        `SELECT granted_capabilities_json AS grantedCapabilitiesJson,
            agent_definition_id AS agentDefinitionId,
            definition_revision AS definitionRevision,
            policy_revision AS policyRevision
       FROM agent_installation
       WHERE organisation_id = ? AND installation_id = ? AND lifecycle = 'active'`,
      )
      .bind(organisationId, installationId)
      .first<{
        readonly grantedCapabilitiesJson: string;
        readonly agentDefinitionId: string;
        readonly definitionRevision: number;
        readonly policyRevision: number;
      }>();
  },
};
