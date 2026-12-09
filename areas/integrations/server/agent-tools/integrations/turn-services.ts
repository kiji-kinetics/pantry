import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { listIntegrationsForEmbeddedHarness } from "./handlers";
import { readGoogleProfileForEmbeddedHarness } from "./google-profile-handler";
import type { IntegrationToolServices } from "./services";
import type { CommerceToolReads } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";

/** What Integrations gives to one turn: the services of its tools. */
export function integrationToolServices(
  turn: ToolTurnContext,
  commerce: CommerceToolReads,
): IntegrationToolServices {
  const tool = withToolContext(turn);
  return {
    listIntegrations: tool(listIntegrationsForEmbeddedHarness),
    readGoogleProfile: tool(
      readGoogleProfileForEmbeddedHarness.bind(null, commerce),
    ),
  };
}
