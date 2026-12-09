import type { ConnectorDelivery } from "@kiji-kinetics/contracts";
import type { OperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { resolveActiveConnectorActorAtPlacement } from "./actor-router";

/**
 * One card in the Organisation's operations channel, through its Slack
 * Connector. The Connector keeps one receipt for each delivery id, so a
 * repeated card answers with the first message. Device alerts and bake
 * proposals post this way; no agent turn takes part.
 */
export type OperationsCard = Readonly<{
  deliveryId: string;
  bindingId: string;
  caseId: string;
  caseRevision: number;
  text: string;
  idempotencyKey: string;
  /** The trace name of a card that did not go out, for example `devices.alert`. */
  trace: string;
  /** A reply in this message's thread, in place of a channel message. */
  threadTs?: string;
}>;

/**
 * What one card came to. `retry` is a refusal that can pass later, such as a
 * Slack that did not answer. `refused` is final for this delivery id: Slack
 * refused it, for example because the app is not in the channel. The
 * Connector keeps that refusal, so a later try needs a new delivery id.
 */
export type OperationsCardResult =
  | Readonly<{ kind: "sent"; ts: string }>
  | Readonly<{ kind: "retry"; reason: string; retryAt: number }>
  | Readonly<{ kind: "refused"; reason: string }>
  | Readonly<{ kind: "unavailable"; code: string }>;

/** The Slack message ts of the card, or null when it did not go out. */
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

/** Posts one card and says what it came to, with Slack's reason. */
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
