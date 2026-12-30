import type { Env } from "@kiji-kinetics/kernel/env";
import {
  errorResponse,
  jsonResponse,
  methodNotAllowed,
} from "@kiji-kinetics/kernel/http";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceLog } from "@kiji-kinetics/kernel/observability";
import { applyStripeBillingEvent } from "./stripe-event";

const MAX_EVENT_BYTES = 262_144;

export async function handleStripeBillingWebhook(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed(["POST"]);
  const rawBody = await request.text();
  if (rawBody.length > MAX_EVENT_BYTES)
    return errorResponse(
      "billing_event_invalid",
      "The billing event is too large.",
      413,
    );
  const applied = await applyStripeBillingEvent({
    env,
    rawBody,
    signatureHeader: request.headers.get("stripe-signature"),
    now: Date.now(),
  });
  if (applied.ok) {
    if (applied.value.kind === "changed")
      traceLog("billing.changed", {
        requestId: newRequestId(),
        organisation_id: applied.value.organisationId,
        change: applied.value.change,
      });
    return jsonResponse({ ok: true, outcome: applied.value.kind });
  }
  switch (applied.error.code) {
    case "billing_closed":
    case "billing_unavailable":
      return errorResponse(applied.error.code, "Billing is unavailable.", 503);
    case "stripe_signature_missing":
    case "stripe_signature_invalid":
    case "stripe_signature_expired":
      return errorResponse(
        applied.error.code,
        "The Stripe signature is not valid.",
        400,
      );
    case "billing_event_invalid":
      return errorResponse(
        applied.error.code,
        "The billing event is not valid.",
        400,
      );
  }
}
