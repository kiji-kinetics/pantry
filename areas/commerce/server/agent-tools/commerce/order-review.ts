// Sous Chef's Orders tools of Plan 98 Slice 3 (FND-09): the items that need
// review, the resolution of a payment that placed no order, and the record
// of a refund that staff made in KOMOJU. A proposal changes nothing before an
// owner or admin approves it with a step-up sign-in.
import { Type } from "typebox";
import { textLimit } from "@purin-labs/contract-schema";
import type { OrdersNeedingReview } from "@purin-labs/control-api";
import { CAPABILITY_KEYS } from "@purin-labs/authority/authorization/capability-catalogue";
import { noArguments, stringEnum } from "@purin-labs/agent-tools/define-tool";
import { requireSessionExecution } from "@purin-labs/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@purin-labs/agent/agent-tools/context";
import { readOrdersNeedingReview } from "../../order-review";
import { UNPLACED_CAPTURE_ENTITY } from "../../actors/harness-order-review";
import { defineCommerceTool } from "./services";
import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
} from "./read-support";

const ID_PATTERN = "^[A-Za-z0-9_:.-]{1,160}$";

export const ordersReviewRead = defineCommerceTool({
  name: "orders_review_read",
  description:
    "Read the Orders items that need a person, as staff see them under Orders › Needs review. " +
    "captures are payments that the provider took and that placed no order, for example a konbini voucher paid after its checkout ended: each has paymentAttemptId, revision, amount, the provider's payment reference and why no order was placed. " +
    "disputes are the open disputes of buyers' payments, with their state and the provider's deadline. " +
    "To resolve a capture, use commerce_propose_capture_resolution with its paymentAttemptId and revision. It names no buyer.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "orders review read is unavailable",
  handler: ({ readOrdersNeedingReview: read }) =>
    read === undefined ? undefined : () => read(),
});

export const captureResolutionProposal = defineCommerceTool({
  name: "commerce_propose_capture_resolution",
  description:
    "Propose what staff did for a payment that placed no order: refunded (the money went back to the buyer in the provider's dashboard) or placed_by_hand (staff made the order by hand). " +
    "Read the payment with orders_review_read first; paymentAttemptId and expectedRevision come from that read. note is a short sentence for the approver, or null. " +
    "This records a proposal for approval and changes nothing. An owner or admin approves it on its card, with a step-up sign-in. " +
    "Never say that the payment is resolved before the approval.",
  input: Type.Object(
    {
      paymentAttemptId: Type.String({ pattern: ID_PATTERN }),
      expectedRevision: Type.Integer({ minimum: 1 }),
      resolution: stringEnum(["refunded", "placed_by_hand"]),
      note: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 500 })),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  decode: (input) => ({
    paymentAttemptId: input.paymentAttemptId,
    expectedRevision: input.expectedRevision,
    resolution: input.resolution,
    note: input.note,
  }),
  effect: "proposal",
  rerun: {
    kind: "script",
    reason:
      "A proposal has one identity for one assignment and one request, so a repeated call gets the first proposal.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
  unavailable: "capture resolution proposal is unavailable",
  handler: ({ proposeCaptureResolution }) =>
    proposeCaptureResolution === undefined
      ? undefined
      : (request, call) =>
          proposeCaptureResolution(request, { toolCallId: call.callId }),
});

export const providerRefundProposal = defineCommerceTool({
  name: "commerce_propose_provider_refund",
  description:
    "Propose the record of a refund that staff already made in KOMOJU's dashboard, for an order paid at a konbini, by bank transfer or by Pay-easy. KOMOJU cannot refund these payments through Pantry. " +
    "Read the order with commerce_entity_context first; orderId and expectedRevision come from that read. amountMinor is the money that went back, in minor units. providerRefundReference is KOMOJU's refund id, as the person gives it. reason is a short sentence for the approver. " +
    "A card or app payment is refunded with commerce_propose_refund instead. " +
    "This records a proposal for approval and moves no money. An owner or admin approves it on its card, with a step-up sign-in. The same KOMOJU refund id recorded twice counts once.",
  input: Type.Object(
    {
      orderId: textLimit(Type.String({ minLength: 1, maxLength: 256 })),
      expectedRevision: Type.Integer({ minimum: 1 }),
      amountMinor: Type.Integer({ minimum: 1 }),
      providerRefundReference: Type.String({ pattern: "^\\S{1,128}$" }),
      reason: textLimit(Type.String({ minLength: 1, maxLength: 256 })),
    },
    { additionalProperties: false },
  ),
  decode: (input) => ({
    orderId: input.orderId,
    expectedRevision: input.expectedRevision,
    amountMinor: input.amountMinor,
    providerRefundReference: input.providerRefundReference,
    reason: input.reason,
  }),
  effect: "proposal",
  rerun: {
    kind: "script",
    reason:
      "A proposal has one identity for one assignment and one request, so a repeated call gets the first proposal.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
  unavailable: "provider refund proposal is unavailable",
  handler: ({ proposeProviderRefund }) =>
    proposeProviderRefund === undefined
      ? undefined
      : (request, call) =>
          proposeProviderRefund(request, { toolCallId: call.callId }),
});

/**
 * The review list as the Orders page shows it. Each capture is recorded as
 * observed at its revision, so that a resolution can name only one that this
 * session read.
 */
export async function readOrdersNeedingReviewForEmbeddedHarness(
  context: SessionToolContext,
): Promise<OrdersNeedingReview> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "review list",
  );
  await requireSessionExecution(execution, lease);
  const read = await readOrdersNeedingReview(
    work.context.client,
    work.context.merchantId,
  );
  await requireSessionExecution(execution, lease);
  if (!read.ok) throw new Error("review list unavailable");
  // The list has no merchant revision of its own; the newest item revision
  // stands for it, and an empty list for the first.
  const sourceRevision = Math.max(
    1,
    ...read.value.captures.map((capture) => capture.revision),
  );
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    read.value,
    sourceRevision,
    "review list",
    read.value.captures.map((capture) => ({
      entityType: UNPLACED_CAPTURE_ENTITY,
      entityId: capture.paymentAttemptId,
      revision: capture.revision,
    })),
  );
  return read.value;
}
