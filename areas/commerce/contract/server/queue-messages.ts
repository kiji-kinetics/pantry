// The queue messages of commerce: an outbox reconcile, which drains the engine
// feed of one merchant, and an outbox sweep, which continues the scheduled
// read after a shop. This file holds their types, constructors and parsers.
// `ingress-queue.ts` calls the parsers when it reads the event queue.

import type { JsonObject } from "@kiji-kinetics/kernel/http";
import type {
  IntegrationAccountId,
  OrganisationId,
  RequestId,
} from "@kiji-kinetics/kernel/ids";
import {
  readAccountQueueEnvelope,
  readQueueEnvelope,
  readRequiredNumber,
  readRequiredString,
  type IngressQueueMessageError,
} from "@kiji-kinetics/kernel/queue-fields";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isNonNegativeInteger } from "@kiji-kinetics/std";

export type CommerceOutboxReconcileQueueMessage = {
  readonly type: "commerce.outbox_reconcile.v1";
  readonly requestId: RequestId;
  readonly receivedAt: number;
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
};

export function createCommerceOutboxReconcileQueueMessage(
  input: Readonly<{
    requestId: RequestId;
    receivedAt: number;
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
  }>,
): CommerceOutboxReconcileQueueMessage {
  return { type: "commerce.outbox_reconcile.v1", ...input };
}

export function parseCommerceOutboxReconcileQueuePayload(
  body: JsonObject,
): Result<CommerceOutboxReconcileQueueMessage, IngressQueueMessageError> {
  const envelope = readAccountQueueEnvelope(body);
  if (!envelope.ok) return envelope;
  return {
    ok: true,
    value: {
      type: "commerce.outbox_reconcile.v1",
      ...envelope.value,
    },
  };
}

export type CommerceOutboxSweepQueueMessage = {
  readonly type: "commerce.outbox_sweep.v1";
  readonly requestId: RequestId;
  readonly receivedAt: number;
  readonly databasePosition: number;
  readonly afterBindingId: string | null;
};

export function createCommerceOutboxSweepQueueMessage(
  input: Omit<CommerceOutboxSweepQueueMessage, "type">,
): CommerceOutboxSweepQueueMessage {
  return { ...input, type: "commerce.outbox_sweep.v1" };
}

export function parseCommerceOutboxSweepQueuePayload(
  body: JsonObject,
): Result<CommerceOutboxSweepQueueMessage, IngressQueueMessageError> {
  const envelope = readQueueEnvelope(body);
  if (!envelope.ok) return envelope;
  const databasePosition = readRequiredNumber(body, "databasePosition");
  if (!databasePosition.ok) return databasePosition;
  if (!isNonNegativeInteger(databasePosition.value))
    return {
      ok: false,
      error: { code: "invalid_field", field: "databasePosition" },
    };
  const afterBindingId =
    body.afterBindingId === null
      ? ({ ok: true, value: null } as const)
      : readRequiredString(body, "afterBindingId");
  if (!afterBindingId.ok) return afterBindingId;
  return {
    ok: true,
    value: createCommerceOutboxSweepQueueMessage({
      ...envelope.value,
      databasePosition: databasePosition.value,
      afterBindingId: afterBindingId.value,
    }),
  };
}
