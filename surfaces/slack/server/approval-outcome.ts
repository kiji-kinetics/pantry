import { resolveActiveConnectorActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseConnectorId } from "@kiji-kinetics/kernel/ids";
import type {
  OrganisationExecutionScope,
  OrganisationPlacementBindings,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { SlackConnectorActor } from "./actors/slack-connector-rpc";

/**
 * Tell the agent of a Slack thread what happened to the approval card of a
 * change that it proposed there: the Connector queues one turn for the person
 * who asked. It answers `none` when the proposing turn kept no command, as
 * for a proposal that predates this follow-up.
 */
export async function startSlackApprovalFollowUp(
  env: OrganisationPlacementBindings & Pick<Env, "CONNECTOR">,
  scope: OrganisationExecutionScope,
  input: Readonly<{ connectorId: string; followUpId: string; text: string }>,
): Promise<"started" | "none"> {
  const connectorId = parseConnectorId(input.connectorId);
  if (!connectorId.ok) throw new Error("approval_follow_up_connector_invalid");
  const connector =
    await resolveActiveConnectorActorAtPlacement<SlackConnectorActor>({
      env,
      namespace: env.CONNECTOR,
      organisationId: scope.organisationId,
      placement: scope.placement,
      connectorId: connectorId.value,
      now: Date.now(),
    });
  if (!connector.ok) throw new Error(connector.error.code);
  const released = await connector.value.releaseSlackApprovalOutcome({
    identity: {
      organisationId: scope.organisationId,
      connectorId: connectorId.value,
    },
    requestId: input.followUpId,
    text: input.text,
  });
  if (!released.ok) throw new Error(released.error.code);
  return released.value.kind === "not_kept" ? "none" : "started";
}
