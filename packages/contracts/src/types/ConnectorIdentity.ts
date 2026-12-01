import type { ConnectorId } from "./ConnectorId";
import type { OrganisationId } from "@kiji-kinetics/contract-schema";

export type ConnectorIdentity = {
  organisationId: OrganisationId;
  connectorId: ConnectorId;
};
