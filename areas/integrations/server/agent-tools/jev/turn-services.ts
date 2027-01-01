import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { readJevFeaturesForEmbeddedHarness } from "./handlers";
import type { JevToolServices } from "./services";

export function jevToolServices(turn: ToolTurnContext): JevToolServices {
  return {
    readJevFeatures: withToolContext(turn)(readJevFeaturesForEmbeddedHarness),
  };
}
