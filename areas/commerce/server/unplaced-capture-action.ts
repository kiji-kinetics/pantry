import type {
  CommerceAdminClient,
  CommerceUnplacedCaptureV1,
} from "@kiji-kinetics/commerce-client";

import { UNANSWERED_REFUND_REASON } from "@kiji-kinetics/commerce-contracts/records/api-unplaced-captures";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { ORDER_TEXTS } from "@kiji-kinetics/control-api/texts/orders";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { ResolveUnplacedCaptureAction } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import {
  definitionActionPath,
  parseDefinitionActionPath,
} from "./definition-path";
import {
  settledEngineRecord,
  type EngineChangeOutcome,
} from "./engine-receipt";

const orderText = ORDER_TEXTS.text;

export const RESOLVE_UNPLACED_CAPTURE_VERB =
  "commerce.unplaced_capture.resolve";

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

function planUnplacedCaptureResolution(
  captures: readonly CommerceUnplacedCaptureV1[],
  request: UnplacedCaptureResolutionRequest,
): ResolveUnplacedCaptureAction {
  const capture = captures.find(
    (candidate) => candidate.paymentAttemptId === request.paymentAttemptId,
  );
  if (capture === undefined)
    throw new UnplacedCaptureRequestError(
      orderText(
        "No payment with this id waits for review. Read the review list again.",
      ),
    );
  if (capture.lifecycle.state !== "capture_unplaced")
    throw new UnplacedCaptureRequestError(
      orderText(
        "This payment is already resolved. Read the review list again.",
      ),
    );
  if (
    capture.reason === UNANSWERED_REFUND_REASON &&
    request.resolution !== "refunded"
  )
    throw new UnplacedCaptureRequestError(
      orderText(
        "This is a refund with no answer. Record it as refunded, after the refund is in the provider's dashboard.",
      ),
    );
  if (capture.revision !== request.expectedRevision)
    throw new UnplacedCaptureRequestError(
      orderText(
        "This payment changed since that read: it is now at revision {revision}. Read the review list again.",
        { revision: capture.revision },
      ),
    );
  return {
    kind: "resolve_unplaced_capture",
    ...request,
    amountMinor: capture.amount.amountMinor,
    currency: capture.amount.currency,
    providerPaymentReference: capture.providerPaymentReference,
  };
}

export async function planCaptureResolutionAction(
  client: CommerceAdminClient,
  merchantId: string,
  request: UnplacedCaptureResolutionRequest,
): Promise<ResolveUnplacedCaptureAction> {
  const captures = await client.listUnplacedCaptures(merchantId);
  if (!captures.ok) throw new Error("unplaced captures unavailable");
  return planUnplacedCaptureResolution(captures.value.captures, request);
}

function unplacedCapturePathname(action: ResolveUnplacedCaptureAction): string {
  return `/unplaced-captures/${encodeURIComponent(action.paymentAttemptId)}/resolution`;
}

export function resolveUnplacedCaptureActionPath(
  action: ResolveUnplacedCaptureAction,
): string {
  return definitionActionPath(unplacedCapturePathname(action), action);
}

export function parseResolveUnplacedCaptureActionPath(
  verb: string,
  url: URL,
): Result<ResolveUnplacedCaptureAction, ParseError> | null {
  return verb === RESOLVE_UNPLACED_CAPTURE_VERB
    ? parseDefinitionActionPath(
        url,
        "resolve_unplaced_capture",
        parseResolveUnplacedCaptureAction,
        unplacedCapturePathname,
      )
    : null;
}

export async function runCaptureResolution(
  client: CommerceAdminClient,
  merchantId: string,
  action: ResolveUnplacedCaptureAction,
  mode: "execute" | "reconcile",
): Promise<EngineChangeOutcome> {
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
): Promise<EngineChangeOutcome> {
  if (capture.lifecycle.state !== "resolved") return { kind: "absent" };
  return settledEngineRecord(client, merchantId, {
    receiptId: `unplaced_capture_${capture.paymentAttemptId}_${capture.revision}`,
    resourceId: capture.paymentAttemptId,
    revision: capture.revision,
    committedAt: capture.lifecycle.resolvedAt,
  });
}
