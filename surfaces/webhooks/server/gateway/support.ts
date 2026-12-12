import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Track } from "@kiji-kinetics/contracts";
import type { NormalizedCueEvent } from "@kiji-kinetics/agent/cues/engine";
import {
  resolvePinnedAgentProfile,
  type PinnedAgentProfile,
} from "@kiji-kinetics/agent/data/pinned-agent-profile";
import type {
  ActorIdentity,
  ActorRegistryEntry,
} from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  resolveActiveConnectorActorAtPlacement,
  type ActorResolutionError,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { errorResponse } from "@kiji-kinetics/kernel/http";
import type { CommerceOutboxReconcileQueueMessage } from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import type { EmailChangeQueueMessage } from "@kiji-kinetics/surface-email/server/mail/queue-messages";
import type { IngressQueueMessageError } from "@kiji-kinetics/kernel/queue-fields";
import { gmailConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { parseConnectorId, type RequestId } from "@kiji-kinetics/kernel/ids";
import { traceLog, traceWarn } from "@kiji-kinetics/kernel/observability";
import { commerceDeliveryIntake } from "@kiji-kinetics/area-commerce-contract/server/delivery-intake";
import {
  booksDayCloseIntake,
  type BooksDayCloseQueueMessage,
} from "@kiji-kinetics/area-books-contract/server/day-close-queue";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";

export type QuarantinedCaseActorRegistryEntry = VariantBy<
  ActorRegistryEntry,
  "lifecycleStatus",
  "quarantined"
> & {
  readonly identity: VariantBy<ActorIdentity, "objectKind", "case">;
};

export type HealthBody = {
  ok: true;
  service: "integration-gateway";
  tracks: readonly Track[];
};

export const EVENT_QUEUE_RETRY_DELAY_SECONDS = 30;

/**
 * The published instructions and skills one resolved automation runs. A
 * resolution that no longer reads back — an installation archived between
 * resolution and dispatch, or a skill revision that has gone — runs the
 * platform harness rules alone rather than a partial instruction set.
 */
export async function pinnedAgentForAutomation(
  scope: OrganisationExecutionScope,
  requestId: RequestId,
  automation: Readonly<{
    readonly binding: Readonly<{ readonly installationId: string }>;
    readonly skillRefs: readonly {
      readonly skillId: string;
      readonly revision: number;
    }[];
  }> | null,
): Promise<PinnedAgentProfile | null> {
  if (automation === null) {
    return null;
  }
  const profile = await resolvePinnedAgentProfile(
    scope.database,
    scope.organisationId,
    automation.binding.installationId,
    automation.skillRefs,
    // A new automation run adopts whatever the installation currently points
    // at; the pin it records afterwards is what later turns hold to.
    null,
  );
  if (profile.ok) {
    return profile.value;
  }
  traceWarn("agent_profile.unavailable", {
    requestId,
    organisationId: scope.organisationId,
    installationId: automation.binding.installationId,
    reason: profile.error.code,
  });
  return null;
}

/**
 * Composes an operator-configured trigger instruction body onto the derived
 * event facts (plan 30). The typed facts always lead; a NULL body preserves
 * the derived objective exactly.
 */
export function composeTriggerInstruction(
  derived: string,
  instructionBody: string | null,
): string {
  return instructionBody === null
    ? derived
    : `${derived}\n\n${instructionBody}`;
}

export function inventoryCasePurpose(
  event: Extract<
    NormalizedCueEvent,
    {
      source: "commerce";
      eventType: "inventory_shortage" | "inventory_low_stock";
    }
  >,
): string {
  return event.eventType === "inventory_low_stock"
    ? `Review low stock for ${event.payload.itemName} at ${event.payload.locationId}.`
    : `Resolve inventory shortage for ${event.payload.sku} at ${event.payload.locationId}.`;
}

export async function handleCommerceOutboxReconcileQueueMessage(
  message: Message<unknown>,
  env: Env,
  body: CommerceOutboxReconcileQueueMessage,
): Promise<void> {
  const result = await commerceDeliveryIntake
    .use()
    .reconcileCommerceOutbox({ env, message: body });
  switch (result.kind) {
    case "drained":
      traceLog("event_queue.commerce_deliveries_drained", {
        requestId: body.requestId,
        message_id: message.id,
        acknowledged: result.acknowledged,
        replayed: result.replayed,
        rejected: result.rejected,
      });
      message.ack();
      return;
    case "rejected":
      traceWarn("event_queue.commerce_delivery_rejected", {
        requestId: body.requestId,
        message_id: message.id,
        delivery_id: result.deliveryId ?? "",
        error_code: result.code,
      });
      message.ack();
      return;
    case "retry":
      traceWarn("event_queue.commerce_delivery_retry", {
        requestId: body.requestId,
        message_id: message.id,
        delivery_id: result.deliveryId ?? "",
        error_code: result.code,
      });
      message.retry({ delaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS });
      return;
    default:
      return assertNever(result);
  }
}

/**
 * A day that the shop closed (Plan 110 phase 2). Books posts it, or makes a
 * row that waits; an engine that does not answer makes the queue retry it,
 * and after the last retry the message goes to the dead-letter queue.
 */
export async function handleBooksDayCloseQueueMessage(
  message: Message<unknown>,
  env: Env,
  body: BooksDayCloseQueueMessage,
): Promise<void> {
  const result = await booksDayCloseIntake
    .use()
    .postClosedDay({ env, message: body });
  if (result.kind === "done") {
    traceLog("event_queue.books_day_close", {
      requestId: body.requestId,
      message_id: message.id,
      outcome: result.outcome,
    });
    message.ack();
    return;
  }
  traceWarn("event_queue.books_day_close_retry", {
    requestId: body.requestId,
    message_id: message.id,
    attempts: message.attempts,
    error_code: result.code,
  });
  message.retry({ delaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS });
}

export function queueErrorField(error: IngressQueueMessageError): string {
  if (error.code === "missing_field" || error.code === "invalid_field") {
    return error.field;
  }

  return "";
}

export function actorResolutionErrorResponse(
  error: ActorResolutionError,
): Response {
  switch (error.code) {
    case "invalid_organisation_placement":
    case "organisation_placement_conflict":
    case "organisation_cell_unavailable":
      return errorResponse(
        error.code,
        "Regional placement is unavailable.",
        503,
      );
    case "organisation_placement_missing":
    case "registry_entry_missing":
      return errorResponse(
        error.code,
        "Actor activation state was not found.",
        404,
      );
    case "organisation_placement_immutable":
    case "organisation_placement_move_conflict":
    case "registry_placement_conflict":
    case "registry_entry_conflict":
    case "registry_entry_not_activatable":
    case "registry_activation_conflict":
    case "registry_export_conflict":
    case "registry_retirement_conflict":
    case "registry_quarantine_conflict":
    case "registry_entry_not_active":
    case "registry_schema_mismatch":
    case "actor_activation_conflict":
      return errorResponse(
        error.code,
        "Actor activation conflicts with current state.",
        409,
      );
    case "invalid_quarantine_reason":
      return errorResponse(
        error.code,
        "Actor activation state is invalid.",
        422,
      );
    case "organisation_placement_corrupt":
    case "registry_entry_corrupt":
      return errorResponse(
        error.code,
        "Actor activation state is invalid.",
        500,
      );
    default:
      return assertNever(error);
  }
}

export async function handleEmailChangeQueueMessage(
  message: Message<unknown>,
  env: Env,
  body: EmailChangeQueueMessage,
): Promise<void> {
  const now = Date.now();
  const connectorId = parseConnectorId(
    gmailConnectorIdValue(body.integrationAccountId),
  );
  if (!connectorId.ok) {
    return;
  }
  const execution = await OrganisationExecutionScope.resolve(
    env,
    body.organisationId,
  );
  if (!execution.ok) {
    traceWarn("integration_gateway.email_change_retry", {
      requestId: body.requestId,
      reason: execution.error.code,
    });
    message.retry({ delaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS });
    return;
  }
  const connector = await resolveActiveConnectorActorAtPlacement({
    env: env,
    namespace: env.CONNECTOR,
    organisationId: body.organisationId,
    connectorId: connectorId.value,
    placement: execution.value.placement,
    now,
  });
  if (!connector.ok) {
    message.retry({ delaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS });
    return;
  }
  const accepted = await connector.value.acceptEmailChange({
    identity: {
      organisationId: body.organisationId,
      connectorId: connectorId.value,
    },
    notificationId: body.notificationId,
    historyId: body.historyId,
    now,
  });
  if (!accepted.ok) {
    message.retry({ delaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS });
    return;
  }
  traceLog("integration_gateway.email_change_accepted", {
    requestId: body.requestId,
    organisation_id: body.organisationId,
    outcome: accepted.value.kind,
  });
}
