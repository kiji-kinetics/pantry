// The queue message of commerce: an outbox reconcile, which drains the engine
// feed of one merchant. This file holds its type, its constructor and its
// parser.
// `ingress-queue.ts` calls the parsers when it reads the event queue.

import type { JsonObject } from "@kiji-kinetics/kernel/http";
import type {
  IntegrationAccountId,
  OrganisationId,
  RequestId,
} from "@kiji-kinetics/kernel/ids";
import {
  readAccountQueueEnvelope,
  type IngressQueueMessageError,
} from "@kiji-kinetics/kernel/queue-fields";
import type { Result } from "@kiji-kinetics/kernel/result";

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
