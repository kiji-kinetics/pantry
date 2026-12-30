import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { proposeSlackMessageForEmbeddedHarness } from "./handlers";
import type { SlackToolServices } from "./slack";

export function slackToolServices(turn: ToolTurnContext): SlackToolServices {
  return {
    proposeSlackMessage: withToolContext(turn)(
      proposeSlackMessageForEmbeddedHarness,
    ),
  };
}
