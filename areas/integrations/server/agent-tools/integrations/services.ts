import type { IntegrationDiscoveryView } from "@kiji-kinetics/contracts";
import type { GoogleProfilePage } from "@kiji-kinetics/control-api";
import type {
  AirtableReadInput,
  AirtableWriteInput,
} from "../../actors/airtable-tool-input";
import type {
  CustomConnectorReadCatalogEntry,
  CustomConnectorWriteCatalogEntry,
} from "../../custom-connectors";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";

type HarnessCustomConnectorRead = (
  entry: CustomConnectorReadCatalogEntry,
  input: unknown,
  operationId: string,
) => Promise<unknown>;

type HarnessCustomConnectorWriteProposal = (
  entry: CustomConnectorWriteCatalogEntry,
  input: unknown,
  operationId: string,
) => Promise<unknown>;

export type HarnessIntegrationListRequest = Readonly<{ kind: "list" }>;

type IntegrationList = (
  request: HarnessIntegrationListRequest,
) => Promise<IntegrationDiscoveryView>;

/**
 * What the agent reads of the shop's Google profile (Plan 105): the page of
 * a staff member, without the controls of an admin.
 */
export type GoogleProfileToolRead = Omit<
  GoogleProfilePage,
  "ok" | "canManage" | "locations"
>;

/** What a turn gives to the integration tools. */
export type IntegrationToolServices = {
  readonly listIntegrations: IntegrationList;
  readonly readGoogleProfile?: () => Promise<GoogleProfileToolRead>;
  readonly readAirtable?: (input: AirtableReadInput) => Promise<unknown>;
  readonly writeAirtable?: (
    input: AirtableWriteInput,
  ) => Promise<PreparedEffect>;
  readonly readCustomConnector: HarnessCustomConnectorRead;
  readonly proposeCustomConnectorWrite: HarnessCustomConnectorWriteProposal;
};

export const defineIntegrationTool =
  defineToolFamily<IntegrationToolServices>()("integrations");
