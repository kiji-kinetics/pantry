// The governed action that refunds an order (Plan 81 slice 5). The proposal
// freezes the payment, the amount and how it spreads over the order, so that
// an approval signs exact money. Commerce refuses the refund if the order
// changed after the proposal, or if the amount is more than it can return.
import { isRecord } from "@kiji-kinetics/std";
import type {
  CommerceAdminClient,
  CommerceCommandInput,
  CommerceOrderV1,
  CommercePaymentV1,
  RefundCommerceOrderV1,
} from "@kiji-kinetics/commerce-client";

import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { ORDER_TEXTS } from "@kiji-kinetics/control-api/texts/orders";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  OrderRefundAction,
  OrderRefundLine,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";

// Each refusal has its Japanese in `ORDER_TEXTS`: the Orders page shows it
// in its person's language (Plan 101).
const orderText = ORDER_TEXTS.text;

const ORDER_REFUND_VERB = "commerce.order.refund";
/** The record of a refund that the provider made: it moves no money. */
const PROVIDER_REFUND_RECORD_VERB = "commerce.order.record_provider_refund";

/** The verb of a refund, or of the record of a provider's refund. */
export function orderRefundVerb(action: OrderRefundAction): string {
  return action.providerRefundReference === undefined
    ? ORDER_REFUND_VERB
    : PROVIDER_REFUND_RECORD_VERB;
}

function isOrderRefundVerb(verb: string): boolean {
  return verb === ORDER_REFUND_VERB || verb === PROVIDER_REFUND_RECORD_VERB;
}

/** A refusal that the agent can act on, returned as the tool's words. */
export class OrderRefundRequestError extends ToolRequestError {}

export type OrderRefundLineRequest = Readonly<{
  orderLineId: string;
  /** The money back for this line, tax included; null for the whole line. */
  amountMinor: number | null;
}>;

/** What an agent asks to refund: the whole order, named lines, or an amount. */
export type OrderRefundRequest = Readonly<{
  refundLines: readonly OrderRefundLineRequest[] | null;
  /** A part of an order that has one line. Null with `refundLines`. */
  amountMinor: number | null;
}>;

/** The most that one line can give back, with the tax that was added to it. */
function lineWholeMinor(
  order: CommerceOrderV1,
  line: CommerceOrderV1["lineItems"][number],
): number {
  return (
    line.lineTotal.amountMinor +
    (order.totals.taxIncluded === true ? 0 : line.tax.amountMinor)
  );
}

/**
 * The lines that an agent's request names, for `planOrderRefund`. No read
 * gives the agent the id of an order line, so a part of a one-line order
 * needs only its amount, and each refusal lists the lines with their ids.
 */
export function agentRefundLines(
  order: CommerceOrderV1,
  request: OrderRefundRequest,
): readonly OrderRefundLineRequest[] | null {
  const listed = () =>
    order.lineItems
      .map(
        (line, index) =>
          `${String(index + 1)}. "${line.title}" x${String(line.quantity)}: orderLineId ${line.id}, up to ${String(lineWholeMinor(order, line))}`,
      )
      .join("; ");
  if (request.amountMinor === null) {
    const unknown = request.refundLines?.find(
      ({ orderLineId }) =>
        !order.lineItems.some((line) => line.id === orderLineId),
    );
    if (unknown !== undefined)
      throw new OrderRefundRequestError(
        `Nothing was proposed. Order line ${unknown.orderLineId} is not on this order. Its lines, with the most that each can give back in minor units, are: ${listed()}. Name a line by its orderLineId.`,
      );
    return request.refundLines;
  }
  if (request.refundLines !== null)
    throw new OrderRefundRequestError(
      "Nothing was proposed. Give amountMinor or refundLines, and set the other to null.",
    );
  const [line, ...others] = order.lineItems;
  if (line === undefined || others.length > 0)
    throw new OrderRefundRequestError(
      `Nothing was proposed. This order has more than one line, so name each line to refund in refundLines and set amountMinor to null. Its lines, with the most that each can give back in minor units, are: ${listed()}. If the person did not say which line, ask.`,
    );
  return [{ orderLineId: line.id, amountMinor: request.amountMinor }];
}

type OrderRefundPlan = Pick<
  OrderRefundAction,
  | "paymentId"
  | "amountMinor"
  | "currency"
  | "wholeOrder"
  | "lines"
  | "taxes"
  | "shippingMinor"
>;

/**
 * Spreads a refund over the order, as Commerce's rules ask: a price that
 * includes tax already holds it, so tax is named only when it was added on
 * top. A refund of the whole order returns shipping too. A part of a line
 * returns its share of the tax, and the line amount takes the remainder.
 */
export function planOrderRefund(
  order: CommerceOrderV1,
  payments: readonly CommercePaymentV1[],
  refundLines: readonly OrderRefundLineRequest[] | null,
): OrderRefundPlan {
  const refundable = payments.filter(
    (payment) =>
      payment.orderId === order.id &&
      (payment.lifecycle.state === "captured" ||
        payment.lifecycle.state === "partially_refunded"),
  );
  if (refundable.length === 0)
    throw new OrderRefundRequestError(
      orderText("This order has no payment that can take a refund."),
    );
  if (refundable.length > 1)
    throw new OrderRefundRequestError(
      orderText(
        "This order has more than one payment. A person must refund it from the order in the Portal.",
      ),
    );
  const payment = refundable[0] as CommercePaymentV1;
  const addedTax = order.totals.taxIncluded !== true;
  const currency = order.totals.total.currency;
  const requested =
    refundLines ??
    order.lineItems.map((line) => ({
      orderLineId: line.id,
      amountMinor: null,
    }));
  const seen = new Set<string>();
  const lines: OrderRefundLine[] = [];
  const taxes: { orderLineId: string; amountMinor: number }[] = [];
  for (const request of requested) {
    const line = order.lineItems.find(
      (candidate) => candidate.id === request.orderLineId,
    );
    if (line === undefined || seen.has(request.orderLineId))
      throw new OrderRefundRequestError(
        orderText(
          "Order line {orderLineId} is not on this order, or is named twice. Read the order again.",
          { orderLineId: request.orderLineId },
        ),
      );
    seen.add(request.orderLineId);
    const lineTax = addedTax ? line.tax.amountMinor : 0;
    const whole = lineWholeMinor(order, line);
    const amount = request.amountMinor ?? whole;
    if (amount < 1 || amount > whole)
      throw new OrderRefundRequestError(
        orderText(
          'The refund for "{title}" must be from 1 to {whole} in minor units.',
          { title: line.title, whole },
        ),
      );
    const tax = Math.floor((amount * lineTax) / whole);
    lines.push({
      orderLineId: line.id,
      title: line.title,
      amountMinor: amount - tax,
    });
    if (tax > 0) taxes.push({ orderLineId: line.id, amountMinor: tax });
  }
  const wholeOrder = refundLines === null;
  const shippingMinor = wholeOrder ? order.totals.shipping.amountMinor : 0;
  const amountMinor =
    shippingMinor +
    lines.reduce((sum, line) => sum + line.amountMinor, 0) +
    taxes.reduce((sum, tax) => sum + tax.amountMinor, 0);
  if (wholeOrder) {
    // Duty, a tip or an earlier refund cannot spread by this rule.
    if (
      payment.lifecycle.state !== "captured" ||
      amountMinor !== payment.amount.amountMinor
    )
      throw new OrderRefundRequestError(
        orderText(
          "This order cannot take a whole refund, because of an earlier refund or a part that is not on a line. Name the lines to refund.",
        ),
      );
  } else if (amountMinor > payment.amount.amountMinor) {
    throw new OrderRefundRequestError(
      orderText("The refund is more than the payment. Check the amounts."),
    );
  }
  return {
    paymentId: payment.id,
    amountMinor,
    currency,
    wholeOrder,
    lines,
    taxes,
    shippingMinor,
  };
}

/**
 * The methods whose refund only the provider's dashboard can make: KOMOJU
 * has no refund API for a konbini, bank transfer or Pay-easy payment, so
 * staff refund there and record the refund here (Plan 98).
 */
const PROVIDER_ONLY_REFUND_METHODS: ReadonlySet<string> = new Set([
  "konbini",
  "bank_transfer",
  "pay_easy",
]);

/** Whether staff may record a refund that the provider made for this payment. */
export function takesProviderRefundRecord(payment: CommercePaymentV1): boolean {
  return (
    payment.method !== undefined &&
    PROVIDER_ONLY_REFUND_METHODS.has(payment.method) &&
    (payment.lifecycle.state === "captured" ||
      payment.lifecycle.state === "partially_refunded")
  );
}

/** The money of a payment that no refund has returned yet. */
export function paymentRefundableMinor(payment: CommercePaymentV1): number {
  return (
    payment.amount.amountMinor -
    (payment.lifecycle.state === "partially_refunded" ||
    payment.lifecycle.state === "refunded"
      ? payment.lifecycle.refundedAmount.amountMinor
      : 0)
  );
}

/** KOMOJU's refund ids have no space and at most 128 characters. */
export function isProviderRefundReference(value: unknown): value is string {
  return typeof value === "string" && /^\S{1,128}$/u.test(value);
}

/**
 * The record of a refund that staff made in the provider's dashboard: an
 * amount, spread over the lines in their order as Commerce spreads a refund.
 * Only a konbini, bank transfer or Pay-easy payment takes it.
 */
function planProviderRefund(
  order: CommerceOrderV1,
  payments: readonly CommercePaymentV1[],
  amountMinor: number,
): OrderRefundPlan {
  const payment = payments.find(
    (candidate) =>
      candidate.orderId === order.id && takesProviderRefundRecord(candidate),
  );
  if (payment === undefined)
    throw new OrderRefundRequestError(
      orderText(
        "This order has no konbini, bank transfer or Pay-easy payment that can take a refund record. Refund a card or app payment with a normal refund.",
      ),
    );
  const refundable = paymentRefundableMinor(payment);
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1)
    throw new OrderRefundRequestError(
      orderText("The refund must be at least 1."),
    );
  if (amountMinor > refundable)
    throw new OrderRefundRequestError(
      orderText(
        "The refund is more than the payment still holds: at most {refundable} in minor units.",
        { refundable },
      ),
    );
  const addedTax = order.totals.taxIncluded !== true;
  let left = amountMinor;
  const lines: OrderRefundLineRequest[] = [];
  for (const line of order.lineItems) {
    const whole =
      line.lineTotal.amountMinor + (addedTax ? line.tax.amountMinor : 0);
    const taken = Math.min(left, whole);
    if (taken > 0) lines.push({ orderLineId: line.id, amountMinor: taken });
    left -= taken;
  }
  if (left > 0)
    throw new OrderRefundRequestError(
      orderText(
        "The refund is more than the order's lines. A refund of shipping must be recorded by a person in the Portal.",
      ),
    );
  return planOrderRefund(order, [payment], lines);
}

export type ProviderRefundRecordRequest = Readonly<{
  /** The order's own id in Commerce. */
  orderId: string;
  expectedOrderRevision: number;
  amountMinor: number;
  providerRefundReference: string;
  reason: string;
}>;

/**
 * Reads the order now and freezes the record of a refund that staff made in
 * the provider's dashboard, so that the approval signs exact money. The
 * Portal and Sous Chef propose it the same way.
 */
export async function planProviderRefundAction(
  client: CommerceAdminClient,
  merchantId: string,
  request: ProviderRefundRecordRequest,
): Promise<OrderRefundAction> {
  if (!isProviderRefundReference(request.providerRefundReference))
    throw new OrderRefundRequestError(
      orderText(
        "KOMOJU's refund id has no space and at most 128 characters. Copy it from the refund in KOMOJU's dashboard.",
      ),
    );
  const snapshot = await client.readSnapshot(merchantId);
  if (!snapshot.ok) throw new Error("provider refund snapshot unavailable");
  const order = snapshot.value.resources.orders.find(
    (candidate) => candidate.id === request.orderId,
  );
  if (order === undefined)
    throw new OrderRefundRequestError(
      orderText("This order no longer exists."),
    );
  if (order.revision !== request.expectedOrderRevision)
    throw new OrderRefundRequestError(
      orderText(
        "The order changed since that read: it is now at revision {revision}. Read it again.",
        { revision: order.revision },
      ),
    );
  return {
    kind: "refund_order",
    orderId: commerceCanonicalResourceId(merchantId, order.id),
    providerOrderId: order.id,
    expectedOrderRevision: order.revision,
    reason: request.reason,
    refundPolicyId: await orderRefundPolicyId(client, merchantId, order),
    ...planProviderRefund(
      order,
      snapshot.value.resources.payments,
      request.amountMinor,
    ),
    providerRefundReference: request.providerRefundReference,
  };
}

/**
 * Sends the refund that the approval signed: through the provider, or as the
 * record of a refund that staff already made in the provider's dashboard.
 */
export function submitOrderRefund(
  client: CommerceAdminClient,
  command: CommerceCommandInput<RefundCommerceOrderV1>,
  action: OrderRefundAction,
) {
  return action.providerRefundReference === undefined
    ? client.refundOrder(command)
    : client.recordProviderRefund({
        ...command,
        providerRefundReference: action.providerRefundReference,
      });
}

/** The refund policy that the sale's own configuration names. */
export async function orderRefundPolicyId(
  client: CommerceAdminClient,
  merchantId: string,
  order: CommerceOrderV1,
): Promise<string> {
  if (
    order.origin.kind === "online" &&
    order.origin.configuration.kind === "checkout_profile"
  ) {
    const profile = await client.readCheckoutProfile(
      merchantId,
      order.origin.configuration.checkoutProfile.checkoutProfileId,
      order.origin.configuration.checkoutProfile.revision,
    );
    if (!profile.ok) throw new Error("order refund profile unavailable");
    return profile.value.configuration.afterSalePolicy.refundPolicyId;
  }
  if (order.origin.kind === "point_of_sale") {
    const configuration = await client.readPointOfSaleConfiguration(
      merchantId,
      order.origin.locationId,
    );
    if (!configuration.ok)
      throw new Error("order refund point of sale configuration unavailable");
    return configuration.value.afterSalePolicy.refundPolicyId;
  }
  throw new OrderRefundRequestError(
    orderText(
      "This order has no refund policy that Kiji Pantry can read. A person must refund it from the order in the Portal.",
    ),
  );
}

/** The allocation of the Commerce refund command. */
export function orderRefundAllocation(action: OrderRefundAction) {
  const money = (amountMinor: number) => ({
    amountMinor,
    currency: action.currency,
  });
  return {
    lineAllocations: action.lines.map((line) => ({
      orderLineId: line.orderLineId,
      amount: money(line.amountMinor),
    })),
    taxAllocations: action.taxes.map((tax) => ({
      orderLineId: tax.orderLineId,
      amount: money(tax.amountMinor),
    })),
    dutyAllocations: [],
    shippingAllocation: money(action.shippingMinor),
  };
}

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

function invalid(field: string): Result<never, ParseError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isPositive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function parseOrderRefundAction(
  raw: Record<string, unknown>,
): Result<OrderRefundAction, ParseError> {
  if (!isText(raw.orderId)) return invalid("orderId");
  if (!isText(raw.providerOrderId)) return invalid("providerOrderId");
  if (!isPositive(raw.expectedOrderRevision))
    return invalid("expectedOrderRevision");
  if (!isText(raw.reason) || raw.reason.length > 256) return invalid("reason");
  if (!isText(raw.paymentId)) return invalid("paymentId");
  if (!isText(raw.refundPolicyId)) return invalid("refundPolicyId");
  if (!isPositive(raw.amountMinor)) return invalid("amountMinor");
  if (typeof raw.currency !== "string" || !/^[A-Z]{3}$/u.test(raw.currency))
    return invalid("currency");
  if (typeof raw.wholeOrder !== "boolean") return invalid("wholeOrder");
  if (!isNonNegative(raw.shippingMinor)) return invalid("shippingMinor");
  if (!Array.isArray(raw.lines) || raw.lines.length === 0)
    return invalid("lines");
  const lines: OrderRefundLine[] = [];
  for (const line of raw.lines as unknown[]) {
    if (
      !isRecord(line) ||
      !isText(line.orderLineId) ||
      typeof line.title !== "string" ||
      !isNonNegative(line.amountMinor)
    )
      return invalid("lines");
    lines.push({
      orderLineId: line.orderLineId,
      title: line.title,
      amountMinor: line.amountMinor,
    });
  }
  if (!Array.isArray(raw.taxes)) return invalid("taxes");
  const taxes: { orderLineId: string; amountMinor: number }[] = [];
  for (const tax of raw.taxes as unknown[]) {
    if (
      !isRecord(tax) ||
      !isText(tax.orderLineId) ||
      !isPositive(tax.amountMinor)
    )
      return invalid("taxes");
    taxes.push({ orderLineId: tax.orderLineId, amountMinor: tax.amountMinor });
  }
  // A refund signed before Plan 98 has no reference: it moves money.
  const reference = raw.providerRefundReference ?? undefined;
  if (reference !== undefined && !isProviderRefundReference(reference))
    return invalid("providerRefundReference");
  return {
    ok: true,
    value: {
      kind: "refund_order",
      orderId: raw.orderId,
      providerOrderId: raw.providerOrderId,
      expectedOrderRevision: raw.expectedOrderRevision,
      reason: raw.reason,
      paymentId: raw.paymentId,
      refundPolicyId: raw.refundPolicyId,
      amountMinor: raw.amountMinor,
      currency: raw.currency,
      wholeOrder: raw.wholeOrder,
      lines,
      taxes,
      shippingMinor: raw.shippingMinor,
      ...(reference === undefined
        ? {}
        : { providerRefundReference: reference }),
    },
  };
}

export function orderRefundActionPath(action: OrderRefundAction): string {
  const params = new URLSearchParams({ definition: JSON.stringify(action) });
  return `/orders/${encodeURIComponent(action.orderId)}/refund?${params.toString()}`;
}

/** Null when this is not a refund action. */
export function parseOrderRefundActionPath(
  verb: string,
  url: URL,
): Result<OrderRefundAction, ParseError> | null {
  if (!isOrderRefundVerb(verb)) return null;
  const definition = url.searchParams.get("definition");
  if (definition === null) return invalid("path");
  let raw: unknown;
  try {
    raw = JSON.parse(definition);
  } catch {
    return invalid("path");
  }
  if (!isRecord(raw) || raw.kind !== "refund_order") return invalid("path");
  const parsed = parseOrderRefundAction(raw);
  if (!parsed.ok) return parsed;
  // The verb that the approval signed says whether money moves.
  return url.pathname ===
    `/orders/${encodeURIComponent(parsed.value.orderId)}/refund` &&
    orderRefundVerb(parsed.value) === verb
    ? parsed
    : invalid("path");
}
