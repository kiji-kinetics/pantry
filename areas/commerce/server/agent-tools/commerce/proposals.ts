import { textLimit } from "@kiji-kinetics/contract-schema";
import { type OrderRefundLineRequest } from "../../order-refund-action";
import type { StockProposalRequest } from "@kiji-kinetics/area-kitchen-contract/server/stock-action-plan";
import {
  parseCommerceActionRequest,
  type CommerceActionRequest,
} from "../../action-model";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import type { HarnessConfigurationProposalRequest } from "./services";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineCommerceTool } from "./services";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";

export type StockActionProposal = (
  request: StockProposalRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

export const configurationProposal = defineCommerceTool({
  name: "configuration_propose",
  description:
    "Stage one setup change the operator asked for, so they can confirm it. " +
    "Use it only when the operator directly asked to change this workspace's setup. " +
    "It applies nothing: it writes a draft. In a Portal chat the person who asked confirms it on a card; in Slack they confirm it in their own words. " +
    "Pass the command exactly as the Portal would submit it. " +
    "For a price allowance, pass { kind: 'set_offer_price_allowance', offerId, expectedRevision, maxMovementBps } or { kind: 'withdraw_offer_price_allowance', offerId, expectedRevision }, with the canonical offer id. expectedRevision is the offer's price_policy_revision from commerce_entity_context, and is null or left out when no allowance exists. maxMovementBps is the band in basis points, up to 10000. " +
    "Call as tools.configuration_propose({ request: { command } }).",
  input: jsonSchema({
    type: "object",
    properties: {
      request: {
        type: "object",
        properties: {
          command: {
            type: "object",
            properties: { kind: { type: "string", minLength: 1 } },
            required: ["kind"],
          },
        },
        required: ["command"],
        additionalProperties: false,
      },
    },
    required: ["request"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseConfigurationProposalArgs([input]),
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
  unavailable: "configuration proposal is unavailable",
  handler: ({ proposeConfiguration }) =>
    proposeConfiguration === undefined
      ? undefined
      : (request) => proposeConfiguration(request),
});

export const commerceActionProposal = defineCommerceTool({
  name: "commerce_propose_action",
  description:
    "Propose one governed commerce action for the current Case. " +
    "This records a proposal and never writes to a provider. " +
    "Every resource you name must be one you read in this Case, at the revision you saw. " +
    "For adjust_offer_price, give offerId, expectedOfferRevision, expectedPolicyRevision, " +
    "proposedPriceMinor and currency. Set every other field to null, including reason and note: " +
    "productId, productRevision, variantId, variantRevision, offerRevision, salesChannelId, " +
    "salesChannelRevision, resourceId, expectedRevision, reason, refund, restock, notifyCustomer and note. " +
    "Read the offer with commerce_entity_context first: its revision is expectedOfferRevision, " +
    "and its price_policy_revision attribute is expectedPolicyRevision. " +
    "Propose a price from price_minimum to price_maximum only. " +
    "If the offer has no price_policy_revision, or price_policy is disabled, do not propose a price; " +
    "use configuration_propose to stage a price allowance for an owner or admin to confirm. " +
    "For update_product_description, give productId, productRevision and description: the full new text, from your latest product_description_draft_read when a draft exists. " +
    "For attach_tracking, give fulfillmentId, fulfillmentRevision, shipmentId, shipmentRevision and trackingNumber from commerce_entity_context. The shipment must already hold that tracking number from its label. " +
    "For publish_catalog_listing, give productId, productRevision, variantId, variantRevision, offerId, offerRevision, salesChannelId and salesChannelRevision from commerce_entity_context. " +
    "For cancel_order, give resourceId (the order id) and expectedRevision (its revision) from commerce_entity_context, " +
    "reason as one code: customer_requested, fraud_suspected or inventory_unavailable, " +
    "and refund 'full', restock true, notifyCustomer false and note null: another value is refused. " +
    "cancel_order covers an online order and a sale at the counter Register, until the order is handed over. " +
    "A cancellation returns all of the money that the customer has not got back: to the card through the payment provider, or as cash that staff hand back for a cash sale and for a FeliCa or transit IC sale. " +
    "A counter sale that is refunded in full already is only closed: it leaves the pickup queue, its held stock comes back, and no second refund is made. " +
    "The approval card names the refund way and the amount. " +
    "An order that is handed over or cancelled is refused, and so is an order with a part refund or a refund that waits. " +
    "A paid order whose drink is already made is refused when the approved action runs: propose a refund of it first, then the cancellation. " +
    "Set every field that the kind does not use to null. " +
    "Call as tools.commerce_propose_action({ request: { ... } }).",
  input: jsonSchema({
    type: "object",
    properties: {
      request: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: [
              "publish_catalog_listing",
              "cancel_order",
              "adjust_offer_price",
              "update_product_description",
              "attach_tracking",
            ],
          },
          productId: { type: ["string", "null"], minLength: 1 },
          productRevision: { type: ["integer", "null"], minimum: 1 },
          variantId: { type: ["string", "null"], minLength: 1 },
          variantRevision: { type: ["integer", "null"], minimum: 1 },
          offerId: { type: ["string", "null"], minLength: 1 },
          offerRevision: { type: ["integer", "null"], minimum: 1 },
          expectedOfferRevision: { type: ["integer", "null"], minimum: 1 },
          expectedPolicyRevision: { type: ["integer", "null"], minimum: 1 },
          proposedPriceMinor: { type: ["integer", "null"], minimum: 1 },
          currency: textLimit({
            type: ["string", "null"],
            minLength: 3,
            maxLength: 3,
          }),
          salesChannelId: { type: ["string", "null"], minLength: 1 },
          salesChannelRevision: { type: ["integer", "null"], minimum: 1 },
          resourceId: { type: ["string", "null"], minLength: 1 },
          expectedRevision: { type: ["integer", "null"], minimum: 1 },
          reason: textLimit({
            type: ["string", "null"],
            minLength: 1,
            maxLength: 256,
          }),
          refund: { type: ["string", "null"], enum: ["none", "full", null] },
          restock: { type: ["boolean", "null"] },
          notifyCustomer: { type: ["boolean", "null"] },
          note: textLimit({ type: ["string", "null"], maxLength: 256 }),
          description: textLimit({
            type: ["string", "null"],
            maxLength: 10000,
          }),
          fulfillmentId: { type: ["string", "null"], minLength: 1 },
          fulfillmentRevision: { type: ["integer", "null"], minimum: 1 },
          shipmentId: { type: ["string", "null"], minLength: 1 },
          shipmentRevision: { type: ["integer", "null"], minimum: 1 },
          trackingNumber: { type: ["string", "null"], minLength: 1 },
        },
        required: [
          "kind",
          "productId",
          "productRevision",
          "variantId",
          "variantRevision",
          "offerId",
          "offerRevision",
          "expectedOfferRevision",
          "expectedPolicyRevision",
          "proposedPriceMinor",
          "currency",
          "salesChannelId",
          "salesChannelRevision",
          "resourceId",
          "expectedRevision",
          "reason",
          "refund",
          "restock",
          "notifyCustomer",
          "note",
          "description",
          "fulfillmentId",
          "fulfillmentRevision",
          "shipmentId",
          "shipmentRevision",
          "trackingNumber",
        ],
        additionalProperties: false,
      },
    },
    required: ["request"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseCommerceProposalArgs([input]),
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
  unavailable: "commerce action proposal is unavailable",
  handler: ({ proposeCommerceAction }) =>
    proposeCommerceAction === undefined
      ? undefined
      : (request, call) =>
          proposeCommerceAction(request, { toolCallId: call.callId }),
});

export const menuPublicationProposal = defineCommerceTool({
  name: "commerce_propose_menu_publication",
  description:
    "Propose that the shared menu draft goes live on the shop's screens and order page. " +
    "Give documentRevision from your latest menu_draft_read or menu_draft_edit result. The revision must still be current. " +
    "Each item is checked against the shop's stock now, and the result names any item that the café cannot sell. " +
    "This records a proposal for approval and publishes nothing. An owner or admin approves the exact menu on its card, and later draft edits stay in the draft. " +
    "Never say that the menu is live before the approval.",
  input: jsonSchema({
    type: "object",
    properties: {
      documentRevision: { type: "integer", minimum: 1 },
    },
    required: ["documentRevision"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuPublicationProposalArgs([input]),
  effect: "proposal",
  rerun: {
    kind: "script",
    reason:
      "The request names the draft revision, so a rerun before the approval gets the first proposal.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
  unavailable: "menu publication proposal is unavailable",
  handler: ({ proposeCafeMenuPublication }) =>
    proposeCafeMenuPublication === undefined
      ? undefined
      : (request, call) =>
          proposeCafeMenuPublication(request, { toolCallId: call.callId }),
});

export const orderRefundProposal = defineCommerceTool({
  name: "commerce_propose_refund",
  description:
    "Propose a refund of a customer's order, for the whole order or for named lines. " +
    "Read the order with commerce_entity_context first. orderId and expectedRevision come from that read. For an open pickup order, order_queue_read gives the orderId of a code such as E-857. " +
    "To refund the whole order, set refundLines and amountMinor to null. " +
    "To refund a part of an order that has one line, set refundLines to null and give amountMinor: the money back in minor units, tax included, so 300 for ¥300. " +
    "For an order with more lines, set amountMinor to null and name each line in refundLines; the amountMinor of a line is the money back for that line, tax included, or null for the whole line. No read gives the id of an order line: call this tool with amountMinor alone, and its refusal lists the lines with their ids. " +
    "reason is a short sentence that the approver reads. " +
    "This records a proposal for approval and moves no money. An owner or admin approves the exact amount on its card, with a step-up sign-in. " +
    "Never say that the money went back before the approval.",
  input: jsonSchema({
    type: "object",
    properties: {
      orderId: { type: "string", minLength: 1 },
      expectedRevision: { type: "integer", minimum: 1 },
      reason: textLimit({ type: "string", minLength: 1, maxLength: 256 }),
      refundLines: {
        type: ["array", "null"],
        minItems: 1,
        maxItems: 100,
        items: {
          type: "object",
          properties: {
            orderLineId: { type: "string", minLength: 1 },
            amountMinor: { type: ["integer", "null"], minimum: 1 },
          },
          required: ["orderLineId", "amountMinor"],
          additionalProperties: false,
        },
      },
      amountMinor: { type: ["integer", "null"], minimum: 1 },
    },
    required: [
      "orderId",
      "expectedRevision",
      "reason",
      "refundLines",
      "amountMinor",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseOrderRefundProposalArgs([input]),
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
  unavailable: "order refund proposal is unavailable",
  handler: ({ proposeOrderRefund }) =>
    proposeOrderRefund === undefined
      ? undefined
      : (request, call) =>
          proposeOrderRefund(request, { toolCallId: call.callId }),
});

export const stockActionProposal = defineCommerceTool({
  name: "commerce_propose_stock_action",
  description:
    "Propose one change to stock, a production request or a purchase request, with the person's words as the reason. " +
    "Read the record with commerce_entity_context first. For a stock position, read system type inventory_position. " +
    "For a list entry, use a selector with query { kind: 'commerce_list_page', listId, filter: { kind: 'all' }, sorts: [], pagination: { limit: 10, cursor: null } }; " +
    "listId is production_requests or replenishment_queue. expectedRevision is the revision that you read. " +
    "receive_stock records a delivery: give inventoryPositionId and quantity; lotCode and lotExpiresAt if the item tracks them; purchaseRequestEntryId if it answers a purchase request; receivedAt only if the person named a time. " +
    "count_stock records a physical count: give inventoryPositionId, quantity, and lotId if the item tracks lots. " +
    "adjust_stock changes stock by an amount: also give direction and adjustmentReason (correction, waste or damage; an increase is a correction only). " +
    "request_production asks the kitchen to make a finished good: give inventoryPositionId, quantity and neededBy; recipeId only if the person named one. " +
    "advance_production_request moves a request from requested to accepted, or from accepted to scheduled: give entryId and status. " +
    "update_purchase_request records a purchase: give entryId, owner and purchaseRequestId; expectedDeliveryAt and notes if known. " +
    "quantity is a decimal number in the item's base unit, as text. Times are ISO 8601. Set every field that the kind does not use to null. " +
    "This records a proposal for approval and changes nothing. An owner or admin approves the exact change on a card under Operations in the Portal. " +
    "Never say that the stock changed before the approval.",
  input: jsonSchema({
    type: "object",
    properties: {
      request: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: [
              "receive_stock",
              "count_stock",
              "adjust_stock",
              "request_production",
              "advance_production_request",
              "update_purchase_request",
            ],
          },
          reason: textLimit({ type: "string", minLength: 1, maxLength: 256 }),
          expectedRevision: { type: "integer", minimum: 1 },
          inventoryPositionId: { type: ["string", "null"], minLength: 1 },
          entryId: { type: ["string", "null"], minLength: 1 },
          quantity: textLimit({
            type: ["string", "null"],
            minLength: 1,
            maxLength: 32,
          }),
          lotId: { type: ["string", "null"], minLength: 1 },
          lotCode: textLimit({
            type: ["string", "null"],
            minLength: 1,
            maxLength: 128,
          }),
          lotExpiresAt: { type: ["string", "null"], minLength: 1 },
          receivedAt: { type: ["string", "null"], minLength: 1 },
          purchaseRequestEntryId: { type: ["string", "null"], minLength: 1 },
          direction: {
            type: ["string", "null"],
            enum: ["increase", "decrease", null],
          },
          adjustmentReason: {
            type: ["string", "null"],
            enum: ["correction", "waste", "damage", null],
          },
          recipeId: { type: ["string", "null"], minLength: 1 },
          neededBy: { type: ["string", "null"], minLength: 1 },
          status: {
            type: ["string", "null"],
            enum: ["accepted", "scheduled", null],
          },
          owner: textLimit({
            type: ["string", "null"],
            minLength: 1,
            maxLength: 256,
          }),
          purchaseRequestId: textLimit({
            type: ["string", "null"],
            minLength: 1,
            maxLength: 256,
          }),
          expectedDeliveryAt: { type: ["string", "null"], minLength: 1 },
          notes: textLimit({ type: ["string", "null"], maxLength: 1000 }),
        },
        required: [
          "kind",
          "reason",
          "expectedRevision",
          "inventoryPositionId",
          "entryId",
          "quantity",
          "lotId",
          "lotCode",
          "lotExpiresAt",
          "receivedAt",
          "purchaseRequestEntryId",
          "direction",
          "adjustmentReason",
          "recipeId",
          "neededBy",
          "status",
          "owner",
          "purchaseRequestId",
          "expectedDeliveryAt",
          "notes",
        ],
        additionalProperties: false,
      },
    },
    required: ["request"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseStockActionProposalArgs([input]),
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
  unavailable: "stock action proposal is unavailable",
  handler: ({ proposeStockAction }) =>
    proposeStockAction === undefined
      ? undefined
      : (request, call) =>
          proposeStockAction(request, { toolCallId: call.callId }),
});

function parseMenuPublicationProposalArgs(
  args: readonly unknown[],
): Readonly<{ documentRevision: number }> {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, ["documentRevision"]) ||
    typeof raw.documentRevision !== "number" ||
    !Number.isSafeInteger(raw.documentRevision) ||
    raw.documentRevision < 1
  ) {
    throw new TypeError(
      "commerce_propose_menu_publication arguments are invalid",
    );
  }
  return { documentRevision: raw.documentRevision };
}

const STOCK_ACTION_KINDS: readonly StockProposalRequest["kind"][] = [
  "receive_stock",
  "count_stock",
  "adjust_stock",
  "request_production",
  "advance_production_request",
  "update_purchase_request",
];

const STOCK_ACTION_TEXT_FIELDS = [
  "inventoryPositionId",
  "entryId",
  "quantity",
  "lotId",
  "lotCode",
  "lotExpiresAt",
  "receivedAt",
  "purchaseRequestEntryId",
  "recipeId",
  "neededBy",
  "owner",
  "purchaseRequestId",
  "expectedDeliveryAt",
  "notes",
] as const;

function parseStockActionProposalArgs(
  args: readonly unknown[],
): StockProposalRequest {
  const raw = args[0];
  const invalid = () =>
    new TypeError("commerce_propose_stock_action arguments are invalid");
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !isRecord(raw.request) ||
    !hasExactKeys(raw, ["request"])
  ) {
    throw invalid();
  }
  const request = raw.request;
  if (
    !hasExactKeys(request, [
      "kind",
      "reason",
      "expectedRevision",
      "direction",
      "adjustmentReason",
      "status",
      ...STOCK_ACTION_TEXT_FIELDS,
    ]) ||
    !STOCK_ACTION_KINDS.includes(
      request.kind as StockProposalRequest["kind"],
    ) ||
    typeof request.reason !== "string" ||
    request.reason.trim().length === 0 ||
    request.reason.length > 256 ||
    typeof request.expectedRevision !== "number" ||
    !Number.isSafeInteger(request.expectedRevision) ||
    request.expectedRevision < 1 ||
    (request.direction !== null &&
      request.direction !== "increase" &&
      request.direction !== "decrease") ||
    (request.adjustmentReason !== null &&
      request.adjustmentReason !== "correction" &&
      request.adjustmentReason !== "waste" &&
      request.adjustmentReason !== "damage") ||
    (request.status !== null &&
      request.status !== "accepted" &&
      request.status !== "scheduled") ||
    STOCK_ACTION_TEXT_FIELDS.some(
      (field) => request[field] !== null && typeof request[field] !== "string",
    )
  ) {
    throw invalid();
  }
  return request as unknown as StockProposalRequest;
}

function parseOrderRefundProposalArgs(args: readonly unknown[]) {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, [
      "orderId",
      "expectedRevision",
      "reason",
      "refundLines",
      "amountMinor",
    ]) ||
    (raw.amountMinor !== null &&
      (typeof raw.amountMinor !== "number" ||
        !Number.isSafeInteger(raw.amountMinor) ||
        raw.amountMinor < 1)) ||
    typeof raw.orderId !== "string" ||
    raw.orderId.length === 0 ||
    typeof raw.expectedRevision !== "number" ||
    !Number.isSafeInteger(raw.expectedRevision) ||
    raw.expectedRevision < 1 ||
    typeof raw.reason !== "string" ||
    raw.reason.trim().length === 0 ||
    raw.reason.length > 256
  ) {
    throw new TypeError("commerce_propose_refund arguments are invalid");
  }
  const order = {
    orderId: raw.orderId,
    expectedRevision: raw.expectedRevision,
    reason: raw.reason,
    amountMinor: raw.amountMinor,
  };
  if (raw.refundLines === null) return { ...order, refundLines: null };
  if (
    !Array.isArray(raw.refundLines) ||
    raw.refundLines.length === 0 ||
    raw.refundLines.length > 100
  ) {
    throw new TypeError("commerce_propose_refund arguments are invalid");
  }
  const refundLines: OrderRefundLineRequest[] = [];
  for (const line of raw.refundLines as unknown[]) {
    if (
      !isRecord(line) ||
      !hasExactKeys(line, ["orderLineId", "amountMinor"]) ||
      typeof line.orderLineId !== "string" ||
      line.orderLineId.length === 0 ||
      (line.amountMinor !== null &&
        (typeof line.amountMinor !== "number" ||
          !Number.isSafeInteger(line.amountMinor) ||
          line.amountMinor < 1))
    ) {
      throw new TypeError("commerce_propose_refund arguments are invalid");
    }
    refundLines.push({
      orderLineId: line.orderLineId,
      amountMinor: line.amountMinor as number | null,
    });
  }
  return { ...order, refundLines };
}

/** The single `{ request }` wrapper every commerce tool takes. */
function singleRequestArgument(
  args: readonly unknown[],
  toolName: string,
): Readonly<Record<string, unknown>> {
  if (
    args.length !== 1 ||
    !isRecord(args[0]) ||
    Object.keys(args[0]).length !== 1 ||
    !Object.hasOwn(args[0], "request")
  ) {
    throw new TypeError(`${toolName} requires one request object`);
  }
  const request = args[0].request;
  if (!isRecord(request)) {
    throw new TypeError(`${toolName} arguments are invalid`);
  }
  return request;
}

function parseConfigurationProposalArgs(
  args: readonly unknown[],
): HarnessConfigurationProposalRequest {
  const request = singleRequestArgument(args, "configuration_propose");
  if (
    !hasExactKeys(request, ["command"]) ||
    !isRecord(request.command) ||
    typeof request.command.kind !== "string" ||
    request.command.kind.length === 0
  ) {
    throw new TypeError("configuration_propose arguments are invalid");
  }
  return { command: request.command };
}

function parseCommerceProposalArgs(
  args: readonly unknown[],
): CommerceActionRequest {
  if (
    args.length !== 1 ||
    !isRecord(args[0]) ||
    Object.keys(args[0]).length !== 1 ||
    !Object.hasOwn(args[0], "request")
  ) {
    throw new TypeError("commerce_propose_action requires one request object");
  }
  const parsed = parseCommerceActionRequest(
    agentTrackingArguments(args[0].request),
  );
  if (!parsed.ok) {
    if (parsed.error.code !== "commerce_action_invalid") {
      throw new TypeError(
        `commerce action arguments are invalid: ${parsed.error.code}`,
      );
    }
    throw new ProposalArgumentError(
      `commerce_action_invalid: the request's ${parsed.error.field} breaks a rule of this tool. Nothing was proposed. Correct ${parsed.error.field} as the tool description says and propose again.`,
    );
  }
  return parsed.value;
}

/**
 * The proposal replaces these three fields from current records. They only
 * pass the request's shape here, so the agent never has to name them.
 */
function agentTrackingArguments(raw: unknown): unknown {
  if (!isRecord(raw) || raw.kind !== "attach_tracking") {
    return raw;
  }
  return {
    ...raw,
    batchId: `tracking_batch_${"0".repeat(64)}`,
    merchantRevision: 1,
    orderId: "order_from_fulfillment",
  };
}
