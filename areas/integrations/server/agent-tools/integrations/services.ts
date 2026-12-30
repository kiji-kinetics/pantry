import type { IntegrationDiscoveryView } from "@kiji-kinetics/contracts";
import type { GoogleProfilePage } from "@kiji-kinetics/control-api";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";

export type HarnessIntegrationListRequest = Readonly<{ kind: "list" }>;

type IntegrationList = (
  request: HarnessIntegrationListRequest,
) => Promise<IntegrationDiscoveryView>;

export type GoogleProfileToolRead = Omit<
  GoogleProfilePage,
  "ok" | "canManage" | "locations"
>;

export type IntegrationToolServices = {
  readonly listIntegrations: IntegrationList;
  readonly readGoogleProfile?: () => Promise<GoogleProfileToolRead>;
};

export const defineIntegrationTool =
  defineToolFamily<IntegrationToolServices>()("integrations");
