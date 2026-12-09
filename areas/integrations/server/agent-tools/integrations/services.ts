import type { IntegrationDiscoveryView } from "@kiji-kinetics/contracts";
import type { GoogleProfilePage } from "@kiji-kinetics/control-api";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";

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
};

export const defineIntegrationTool =
  defineToolFamily<IntegrationToolServices>()("integrations");
