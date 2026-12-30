import { resolveActiveConnectorActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseConnectorId } from "@kiji-kinetics/kernel/ids";
import type { OperationDecision } from "@kiji-kinetics/operations/decisions";
import { eventWatchCommandId } from "@kiji-kinetics/operations/event-watch";
import type {
  OrganisationExecutionScope,
  OrganisationPlacementBindings,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { turnOfStoredFlow } from "@kiji-kinetics/tool-handlers/agent-tools/operation-flow";
import {
  OPERATION_CARD_FALLBACK,
  operationCardRequestId,
} from "@kiji-kinetics/tool-handlers/agent-tools/operation-outcome";
import type { SlackConnectorActor } from "./actors/slack-connector-rpc";
import type { OperationCardStep } from "./operation-card";

type ConnectorEnv = OrganisationPlacementBindings & Pick<Env, "CONNECTOR">;

async function threadConnector(
  env: ConnectorEnv,
  scope: OrganisationExecutionScope,
  connectorIdRaw: string,
) {
  const connectorId = parseConnectorId(connectorIdRaw);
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
  return {
    connector: connector.value,
    identity: {
      organisationId: scope.organisationId,
      connectorId: connectorId.value,
    },
  };
}

export function startSlackApprovalFollowUp(
  env: ConnectorEnv,
  scope: OrganisationExecutionScope,
  { connectorId, followUpId, text }: ThreadFollowUp,
): Promise<"started" | "none"> {
  return startKeptCommand(env, scope, {
    connectorId,
    requestId: followUpId,
    text,
    wakeId: null,
  });
}

type ThreadFollowUp = Readonly<{
  connectorId: string;
  followUpId: string;
  text: string;
}>;

export function startSlackEventWake(
  env: ConnectorEnv,
  scope: OrganisationExecutionScope,
  {
    connectorId,
    watchId,
    text,
    wakeId,
  }: Readonly<{
    connectorId: string;
    watchId: string;
    text: string;
    wakeId: string;
  }>,
): Promise<"started" | "none"> {
  return startKeptCommand(env, scope, {
    connectorId,
    requestId: eventWatchCommandId(watchId),
    text,
    wakeId,
  });
}

async function startKeptCommand(
  env: ConnectorEnv,
  scope: OrganisationExecutionScope,
  input: Readonly<{
    connectorId: string;
    requestId: string;
    text: string;
    wakeId: string | null;
  }>,
): Promise<"started" | "none"> {
  const { connector, identity } = await threadConnector(
    env,
    scope,
    input.connectorId,
  );
  const released = await connector.releaseSlackApprovalOutcome({
    identity,
    requestId: input.requestId,
    text: input.text,
    wakeId: input.wakeId,
  });
  if (!released.ok) throw new Error(released.error.code);
  return released.value.kind === "not_kept" ? "none" : "started";
}

export async function updateSlackOperationCard(
  env: ConnectorEnv,
  scope: OrganisationExecutionScope,
  decision: OperationDecision,
  step: OperationCardStep,
): Promise<void> {
  const turn = decision.flow === null ? null : turnOfStoredFlow(decision.flow);
  if (turn === null || turn.connectorId === null) return;
  const { connector, identity } = await threadConnector(
    env,
    scope,
    turn.connectorId,
  );
  const updated = await connector.noticeSlackPermission({
    identity,
    requestId: operationCardRequestId(decision.decisionId),
    noticeText: OPERATION_CARD_FALLBACK,
    operationStep:
      step === "values_changed" ? decision.digest.slice(0, 12) : step,
  });
  if (!updated.ok) throw new Error(updated.error.code);
}
