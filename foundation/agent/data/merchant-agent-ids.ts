import {
  organisationIdUniquePart,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";

export function merchantAgentSuffix(organisationId: OrganisationId): string {
  return organisationIdUniquePart(organisationId).replaceAll("-", "_");
}

export function merchantAgentAgentId(organisationId: OrganisationId): string {
  return `agent_urk_${merchantAgentSuffix(organisationId)}`;
}
