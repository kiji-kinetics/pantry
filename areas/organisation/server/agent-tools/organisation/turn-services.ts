import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { changeLogoForEmbeddedHarness } from "./logo-handlers";
import type { OrganisationToolServices } from "./services";

export function organisationToolServices(
  turn: ToolTurnContext,
): OrganisationToolServices {
  return {
    changeLogo: (request) => changeLogoForEmbeddedHarness(turn, request),
  };
}
