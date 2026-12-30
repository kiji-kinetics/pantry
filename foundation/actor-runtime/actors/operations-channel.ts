import type { ConnectorDelivery } from "@kiji-kinetics/contracts";
import type { OperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { resolveActiveConnectorActorAtPlacement } from "./actor-router";

export type OperationsCard = Readonly<{
  deliveryId: string;
  bindingId: string;
  caseId: string;
  caseRevision: number;
  text: string;
  idempotencyKey: string;
  trace: string;
  threadTs?: string;
}>;

export type OperationsCardResult =
  | Readonly<{ kind: "sent"; ts: string }>
  | Readonly<{ kind: "retry"; reason: string; retryAt: number }>
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "unavailable"; code: string }>;

export async function deliverOperationsCard(
  env: Env,
  scope: OrganisationExecutionScope,
  destination: OperationsDestination,
  card: OperationsCard,
  now: number,
): Promise<string | null> {
  const result = await sendOperationsCard(env, scope, destination, card, now);
  if (result.kind === "sent") return result.ts;
  traceWarn(`${card.trace}_delivery_held`, {
    requestId: newRequestId(),
    organisationId: scope.organisationId,
    deliveryId: card.deliveryId,
    outcome: result.kind === "unavailable" ? result.code : result.reason,
  });
  return null;
}

export async function sendOperationsCard(
  env: Env,
  scope: OrganisationExecutionScope,
  destination: OperationsDestination,
  card: OperationsCard,
  now: number,
): Promise<OperationsCardResult> {
  const delivery = {
    deliveryId: card.deliveryId,
    bindingId: card.bindingId,
    address:
      card.threadTs === undefined
        ? {
            kind: "slack_channel",
            workspaceId: destination.workspaceId,
            channelId: destination.channelId,
          }
        : {
            kind: "slack",
            workspaceId: destination.workspaceId,
            channelId: destination.channelId,
            threadTs: card.threadTs,
          },
    caseId: card.caseId,
    caseRevision: card.caseRevision,
    content: { kind: "text", text: card.text },
    idempotencyKey: card.idempotencyKey,
    addressedAt: now,
  } as ConnectorDelivery;
  try {
    const connector = await resolveActiveConnectorActorAtPlacement({
      env,
      namespace: env.CONNECTOR,
      organisationId: scope.organisationId,
      connectorId: destination.connectorId,
      placement: scope.placement,
      now,
    });
    if (!connector.ok)
      return { kind: "unavailable", code: connector.error.code };
    const result = await connector.value.deliver({
      identity: {
        organisationId: scope.organisationId,
        connectorId: destination.connectorId,
      },
      delivery,
      requestedAt: now,
    });
    if (!result.ok) return { kind: "unavailable", code: result.error.code };
    switch (result.value.kind) {
      case "delivered":
      case "already_delivered":
        return { kind: "sent", ts: result.value.receipt.nativeReceiptId };
      case "retry":
        return {
          kind: "retry",
          reason: result.value.reason,
          retryAt: result.value.retryAt,
        };
      case "rejected":
        return { kind: "refused", reason: result.value.reason };
    }
  } catch {
    traceWarn(`${card.trace}_delivery_failed`, {
      requestId: newRequestId(),
      organisationId: scope.organisationId,
      deliveryId: card.deliveryId,
    });
    return { kind: "unavailable", code: "operations_card_delivery_failed" };
  }
}
