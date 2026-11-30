// The governed action that resolves a capture with no order (Plan 98 Slice
// 3). The provider took a buyer's money and Commerce placed no order, for
// example a konbini voucher paid after its checkout ended. Commerce refunds
// nothing by itself: staff refund the buyer in the provider's dashboard or
// make the order by hand, and record that here. The record waits for the same
// approval as a refund, because it closes a question about a buyer's money.
import { isRecord } from "@purin-labs/std";
import type {
  CommerceAdminClient,
  CommerceUnplacedCaptureV1,
} from "@purin-labs/commerce-client";

import { ToolRequestError } from "@purin-labs/agent-tools/errors";
import type { Result } from "@purin-labs/kernel/result";
import type { ResolveUnplacedCaptureAction } from "@purin-labs/area-commerce-contract/server/action-requests";

export const RESOLVE_UNPLACED_CAPTURE_VERB =
  "commerce.unplaced_capture.resolve";

/** A refusal that the agent or the Portal can act on, in plain words. */
export class UnplacedCaptureRequestError extends ToolRequestError {}

export type UnplacedCaptureResolutionRequest = Readonly<{
  paymentAttemptId: string;
  expectedRevision: number;
  resolution: ResolveUnplacedCaptureAction["resolution"];
  note: string | null;
}>;

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

function invalid(field: string): Result<never, ParseError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

function attemptId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:.-]{1,160}$/u.test(value);
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function noteOrNull(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 500
    ? value.trim()
    : undefined;
}

/** What a person or the agent asks: the capture, its revision and the outcome. */
export function parseUnplacedCaptureResolutionRequest(
  raw: Record<string, unknown>,
): Result<UnplacedCaptureResolutionRequest, ParseError> {
  if (!attemptId(raw.paymentAttemptId)) return invalid("paymentAttemptId");
  if (!positiveInteger(raw.expectedRevision))
    return invalid("expectedRevision");
  if (raw.resolution !== "refunded" && raw.resolution !== "placed_by_hand")
    return invalid("resolution");
  const note = noteOrNull(raw.note);
  if (note === undefined) return invalid("note");
  return {
    ok: true,
    value: {
      paymentAttemptId: raw.paymentAttemptId,
      expectedRevision: raw.expectedRevision,
      resolution: raw.resolution,
      note,
    },
  };
}

/** The signed action, with the money that the card shows. */
export function parseResolveUnplacedCaptureAction(
  raw: Record<string, unknown>,
): Result<ResolveUnplacedCaptureAction, ParseError> {
  const request = parseUnplacedCaptureResolutionRequest(raw);
  if (!request.ok) return request;
  if (
    typeof raw.amountMinor !== "number" ||
    !Number.isSafeInteger(raw.amountMinor) ||
    raw.amountMinor < 0
  )
    return invalid("amountMinor");
  if (typeof raw.currency !== "string" || !/^[A-Z]{3}$/u.test(raw.currency))
    return invalid("currency");
  if (
    typeof raw.providerPaymentReference !== "string" ||
    raw.providerPaymentReference.length === 0 ||
    raw.providerPaymentReference.length > 256
  )
    return invalid("providerPaymentReference");
  return {
    ok: true,
    value: {
      kind: "resolve_unplaced_capture",
      ...request.value,
      amountMinor: raw.amountMinor,
      currency: raw.currency,
      providerPaymentReference: raw.providerPaymentReference,
    },
  };
}

/**
 * Freezes the capture that the request names at the revision that the
 * person read. A capture that is resolved, or that changed since, is refused.
 */
function planUnplacedCaptureResolution(
  captures: readonly CommerceUnplacedCaptureV1[],
  request: UnplacedCaptureResolutionRequest,
): ResolveUnplacedCaptureAction {
  const capture = captures.find(
    (candidate) => candidate.paymentAttemptId === request.paymentAttemptId,
  );
  if (capture === undefined)
    throw new UnplacedCaptureRequestError(
      "No payment with this id waits for review. Read the review list again.",
    );
  if (capture.lifecycle.state !== "capture_unplaced")
    throw new UnplacedCaptureRequestError(
      "This payment is already resolved. Read the review list again.",
    );
  if (capture.revision !== request.expectedRevision)
    throw new UnplacedCaptureRequestError(
      `This payment changed since that read: it is now at revision ${capture.revision}. Read the review list again.`,
    );
  return {
    kind: "resolve_unplaced_capture",
    ...request,
    amountMinor: capture.amount.amountMinor,
    currency: capture.amount.currency,
    providerPaymentReference: capture.providerPaymentReference,
  };
}

/** Reads the captures now and freezes the one that the request names. */
export async function planCaptureResolutionAction(
  client: CommerceAdminClient,
  merchantId: string,
  request: UnplacedCaptureResolutionRequest,
): Promise<ResolveUnplacedCaptureAction> {
  const captures = await client.listUnplacedCaptures(merchantId);
  if (!captures.ok) throw new Error("unplaced captures unavailable");
  return planUnplacedCaptureResolution(captures.value.captures, request);
}

export function resolveUnplacedCaptureActionPath(
  action: ResolveUnplacedCaptureAction,
): string {
  const params = new URLSearchParams({ definition: JSON.stringify(action) });
  return `/unplaced-captures/${encodeURIComponent(action.paymentAttemptId)}/resolution?${params.toString()}`;
}

/** Null when this is not a resolution. */
export function parseResolveUnplacedCaptureActionPath(
  verb: string,
  url: URL,
): Result<ResolveUnplacedCaptureAction, ParseError> | null {
  if (verb !== RESOLVE_UNPLACED_CAPTURE_VERB) return null;
  const definition = url.searchParams.get("definition");
  if (definition === null) return invalid("path");
  let raw: unknown;
  try {
    raw = JSON.parse(definition);
  } catch {
    return invalid("path");
  }
  if (!isRecord(raw) || raw.kind !== "resolve_unplaced_capture")
    return invalid("path");
  const parsed = parseResolveUnplacedCaptureAction(raw);
  if (!parsed.ok) return parsed;
  return url.pathname ===
    `/unplaced-captures/${encodeURIComponent(parsed.value.paymentAttemptId)}/resolution`
    ? parsed
    : invalid("path");
}

/** The receipt fields of one resolution, in the shape of a Commerce receipt. */
type ResolutionReceipt = Readonly<{
  receiptId: string;
  effectId: string;
  deliveryId: string;
  resource: Readonly<{ revision: number }>;
  merchantId: string;
  merchantRevision: number;
  committedAt: string;
}>;

type CaptureResolutionOutcome =
  | Readonly<{ kind: "settled"; receipt: ResolutionReceipt }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "indeterminate" }>;

/**
 * Records the resolution that the approval signed, or, in `reconcile` mode,
 * only reads whether it is recorded. The engine guards the write with the
 * capture's revision and has no idempotency key, so a lost answer is settled
 * by a read: the capture resolved one revision later with the same outcome.
 */
export async function runCaptureResolution(
  client: CommerceAdminClient,
  merchantId: string,
  action: ResolveUnplacedCaptureAction,
  mode: "execute" | "reconcile",
): Promise<CaptureResolutionOutcome> {
  if (mode === "execute") {
    const resolved = await client.resolveUnplacedCapture(
      merchantId,
      action.paymentAttemptId,
      {
        schemaVersion: "commerce.resolve-unplaced-capture.v1",
        expectedRevision: action.expectedRevision,
        resolution: action.resolution,
        ...(action.note === null ? {} : { note: action.note }),
      },
    );
    if (resolved.ok) return settled(client, merchantId, resolved.value);
    if (resolved.error.kind === "network") return { kind: "indeterminate" };
  }
  const captures = await client.listUnplacedCaptures(merchantId);
  if (!captures.ok) return { kind: "indeterminate" };
  const capture = captures.value.captures.find(
    (candidate) => candidate.paymentAttemptId === action.paymentAttemptId,
  );
  if (
    capture === undefined ||
    capture.revision !== action.expectedRevision + 1 ||
    capture.lifecycle.state !== "resolved" ||
    capture.lifecycle.resolution !== action.resolution
  )
    return { kind: "absent" };
  return settled(client, merchantId, capture);
}

async function settled(
  client: CommerceAdminClient,
  merchantId: string,
  capture: CommerceUnplacedCaptureV1,
): Promise<CaptureResolutionOutcome> {
  if (capture.lifecycle.state !== "resolved") return { kind: "absent" };
  // The receipt names the merchant revision that the record is part of.
  const snapshot = await client.readSnapshot(merchantId);
  if (!snapshot.ok) return { kind: "indeterminate" };
  const id = `unplaced_capture_${capture.paymentAttemptId}_${capture.revision}`;
  return {
    kind: "settled",
    receipt: {
      receiptId: id,
      effectId: id,
      deliveryId: id,
      resource: { revision: capture.revision },
      merchantId,
      merchantRevision: snapshot.value.merchantRevision,
      committedAt: capture.lifecycle.resolvedAt,
    },
  };
}
