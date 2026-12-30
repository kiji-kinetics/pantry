import { resolveActiveConnectorActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { SlackConnectorActor } from "./actors/slack-connector-rpc";
import {
  listHeldAgentPermissionDecisions,
  markAgentPermissionRequestReleased,
  type AgentPermissionRequest,
} from "@kiji-kinetics/authority/data/agent-permission-request";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseConnectorId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { refreshSlackRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import { permissionDecisionNoticeText } from "./permission-request-notice";

export async function releaseAgentPermissionDecision(
  env: Env,
  scope: OrganisationExecutionScope,
  stored: AgentPermissionRequest,
): Promise<boolean> {
  if (stored.status === "pending") return false;
  if (stored.releasedAt !== null) return true;
  const released =
    stored.origin.kind === "portal_chat" ||
    (await releaseParkedSlackRequest(env, scope, stored).catch(() => false));
  if (released)
    await markAgentPermissionRequestReleased(
      scope,
      stored.requestId,
      Date.now(),
    );
  return released;
}

export async function reconcileHeldPermissionDecisions(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    now: number;
  }>,
): Promise<void> {
  const held = await listHeldAgentPermissionDecisions(
    input.scope.database,
    input.scope.organisationId,
    input.now,
  );
  for (const stored of held)
    await releaseAgentPermissionDecision(input.env, input.scope, stored);
}

async function releaseParkedSlackRequest(
  env: Env,
  scope: OrganisationExecutionScope,
  stored: AgentPermissionRequest,
): Promise<boolean> {
  if (stored.origin.kind !== "slack_thread") return false;
  const decision = stored.status === "allowed" ? "allow" : "deny";
  const connectorId = parseConnectorId(stored.origin.connectorId);
  if (!connectorId.ok) return false;
  const connector =
    await resolveActiveConnectorActorAtPlacement<SlackConnectorActor>({
      env,
      namespace: env.CONNECTOR,
      organisationId: scope.organisationId,
      placement: scope.placement,
      connectorId: connectorId.value,
      now: Date.now(),
    });
  if (!connector.ok) return false;
  let requestAuthority = null;
  if (decision === "allow") {
    const asked = stored.requestAuthority;
    if (
      asked.kind !== "direct_conversation" &&
      asked.kind !== "shared_conversation"
    )
      return false;
    requestAuthority = await refreshSlackRequestAuthority(
      scope.database,
      asked,
    );
    if (requestAuthority === null) return false;
  }
  const released = await connector.value.releaseSlackPermission({
    identity: {
      organisationId: scope.organisationId,
      connectorId: connectorId.value,
    },
    requestId: stored.requestId,
    decision,
    requestAuthority,
    noticeText: permissionDecisionNoticeText(decision),
    card: true,
  });
  return released.ok;
}
