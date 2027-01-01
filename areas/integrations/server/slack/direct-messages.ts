import {
  slackDmSelection,
  type SlackOrganisationRoutingProjection,
} from "@kiji-kinetics/authority/slack/installation-store";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationPlacementBindings } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

type DirectMessagesInput = Readonly<{
  organisationId: OrganisationId;
  workspace: SlackOrganisationRoutingProjection;
  userId: UserId;
}>;

export function slackDmPerson({
  organisationId,
  workspace,
  userId,
}: DirectMessagesInput) {
  return {
    installationId: workspace.installationId,
    destinationConnectionId: workspace.connectionId,
    destinationOrganisationId: organisationId,
    userId,
  };
}

export async function slackDirectMessagesGoTo(
  env: OrganisationPlacementBindings,
  input: DirectMessagesInput,
): Promise<"here" | "another_organisation" | "not_chosen" | "not_linked"> {
  const chosen = await slackDmSelection
    .use()
    .readOrganisation(env, slackDmPerson(input));
  return chosen === "not_chosen" && !input.workspace.sharedWorkspace
    ? "here"
    : chosen;
}
