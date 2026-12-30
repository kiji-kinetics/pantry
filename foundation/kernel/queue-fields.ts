// The field readers that the queue message parsers share.
// Each reader takes one field from a parsed JSON object.
// Each reader returns the value or an `IngressQueueMessageError`.
// A reader that only one message owner uses lives in the file of that owner.

import { isRecord } from "@kiji-kinetics/std";

import type { JsonObject } from "./http";
import {
  parseIntegrationAccountId,
  parseOrganisationId,
  parseRequestId,
  type IntegrationAccountId,
  type OrganisationId,
  type RequestId,
} from "./ids";
import type { Result } from "./result";

export type IngressQueueMessageError =
  | { code: "object_required" }
  | { code: "missing_field"; field: string }
  | { code: "invalid_field"; field: string };

export function readRequestId(
  body: JsonObject,
): Result<RequestId, IngressQueueMessageError> {
  const raw = readRequiredString(body, "requestId");

  if (!raw.ok) {
    return raw;
  }

  const parsed = parseRequestId(raw.value);

  if (!parsed.ok) {
    return { ok: false, error: { code: "invalid_field", field: "requestId" } };
  }

  return parsed;
}

export function readOrganisationId(
  body: JsonObject,
): Result<OrganisationId, IngressQueueMessageError> {
  const raw = readRequiredString(body, "organisationId");

  if (!raw.ok) {
    return raw;
  }

  const parsed = parseOrganisationId(raw.value);

  return parsed.ok
    ? parsed
    : { ok: false, error: { code: "invalid_field", field: "organisationId" } };
}

export function readIntegrationAccountId(
  body: JsonObject,
): Result<IntegrationAccountId, IngressQueueMessageError> {
  const raw = readRequiredString(body, "integrationAccountId");

  if (!raw.ok) {
    return raw;
  }

  const parsed = parseIntegrationAccountId(raw.value);

  return parsed.ok
    ? parsed
    : {
        ok: false,
        error: { code: "invalid_field", field: "integrationAccountId" },
      };
}

type QueueEnvelope = Readonly<{
  requestId: RequestId;
  receivedAt: number;
}>;

/** The fields that each queue message of one Organisation starts with. */
type OrganisationQueueEnvelope = QueueEnvelope &
  Readonly<{ organisationId: OrganisationId }>;

/** An Organisation envelope that also names one integration account. */
type AccountQueueEnvelope = OrganisationQueueEnvelope &
  Readonly<{ integrationAccountId: IntegrationAccountId }>;

export function readQueueEnvelope(
  body: JsonObject,
): Result<QueueEnvelope, IngressQueueMessageError> {
  const requestId = readRequestId(body);
  if (!requestId.ok) return requestId;
  const receivedAt = readRequiredNumber(body, "receivedAt");
  if (
    !receivedAt.ok ||
    !Number.isSafeInteger(receivedAt.value) ||
    receivedAt.value < 0
  ) {
    return { ok: false, error: { code: "invalid_field", field: "receivedAt" } };
  }
  return {
    ok: true,
    value: { requestId: requestId.value, receivedAt: receivedAt.value },
  };
}

export function readOrganisationQueueEnvelope(
  body: JsonObject,
): Result<OrganisationQueueEnvelope, IngressQueueMessageError> {
  const envelope = readQueueEnvelope(body);
  if (!envelope.ok) return envelope;
  const organisationId = readOrganisationId(body);
  if (!organisationId.ok) return organisationId;
  return {
    ok: true,
    value: { ...envelope.value, organisationId: organisationId.value },
  };
}

export function readAccountQueueEnvelope(
  body: JsonObject,
): Result<AccountQueueEnvelope, IngressQueueMessageError> {
  const envelope = readOrganisationQueueEnvelope(body);
  if (!envelope.ok) return envelope;
  const integrationAccountId = readIntegrationAccountId(body);
  if (!integrationAccountId.ok) return integrationAccountId;
  return {
    ok: true,
    value: {
      ...envelope.value,
      integrationAccountId: integrationAccountId.value,
    },
  };
}

export function readRequiredObject(
  body: JsonObject,
  field: string,
): Result<JsonObject, IngressQueueMessageError> {
  const value = body[field];

  if (value === undefined) {
    return { ok: false, error: { code: "missing_field", field } };
  }

  if (!isRecord(value)) {
    return { ok: false, error: { code: "invalid_field", field } };
  }

  return { ok: true, value };
}

export function readRequiredNumber(
  body: JsonObject,
  field: string,
): Result<number, IngressQueueMessageError> {
  const value = body[field];

  if (value === undefined) {
    return { ok: false, error: { code: "missing_field", field } };
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, error: { code: "invalid_field", field } };
  }

  return { ok: true, value };
}

export function readRequiredString(
  body: JsonObject,
  field: string,
): Result<string, IngressQueueMessageError> {
  const value = body[field];

  if (value === undefined) {
    return { ok: false, error: { code: "missing_field", field } };
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    return { ok: false, error: { code: "invalid_field", field } };
  }

  return { ok: true, value: value.trim() };
}
