import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { proposeSlackMessageForEmbeddedHarness } from "./handlers";
import type { SlackToolServices } from "./slack";

/** What Slack gives to one turn: the service of the Slack message tool. */
export function slackToolServices(turn: ToolTurnContext): SlackToolServices {
  return {
    proposeSlackMessage: withToolContext(turn)(
      proposeSlackMessageForEmbeddedHarness,
    ),
  };
}
