import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import type {
  CounterRegisterPaymentMethod,
  CounterRegisterSnapshot,
} from "@kiji-kinetics/control-api";
import {
  type CounterSale,
  parseEnvelope,
  requireExactKeys,
  requireObject,
} from "@kiji-kinetics/control-api/portal/counter-sale";
import type { SquarePosHandoffAnswer } from "@kiji-kinetics/area-cafe-contract/ui/features/register/square-pos-handoff";
import { sha256Hex } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * What the till says about a counter sale (Plan 101): the guidance line of a
 * sale and the failures of its calls. The Register and the counter sale on
 * Counters & payments show them.
 */
const COUNTER_SALE_MESSAGES = defineMessages({
  en: {
    noQuoteToCollect: "This sale has no quote to collect.",
    notPresented: "The payment terminal could not present this payment.",
    registerUnread: "The counter register could not be read.",
    notOpened: "The counter sale could not be opened.",
    noQuoteForCash: "This sale has no quote to settle in cash.",
    guidance: {
      refunded: "The full payment was refunded.",
      refundPending:
        "The refund is processing. Reconcile this refund to check its outcome.",
      refundFailed: "The refund failed. Review the payment record.",
      state: {
        awaiting_collection: "Ready to take payment.",
        collecting:
          "The terminal is waiting for the card. Do not start another payment.",
        submission_unknown:
          "Kiji Checkout does not yet know whether this payment went through. " +
          "Reconcile it before taking payment again.",
        declined: "The card was declined. You can try again.",
        captured_unplaced:
          "The customer has paid, but the order is not placed yet. " +
          "Complete or refund it — do not take payment again.",
        complete: "Paid and placed.",
        expired: "This sale expired before it was paid. Ring it up again.",
      } satisfies Record<CounterSale["state"], string>,
    },
  },
  ja: {
    noQuoteToCollect: "この会計には受け取る見積もりがありません。",
    notPresented: "決済端末にこの支払いを表示できませんでした。",
    registerUnread: "レジを読み込めませんでした。",
    notOpened: "店頭の会計を開始できませんでした。",
    noQuoteForCash: "この会計には現金で精算する見積もりがありません。",
    guidance: {
      refunded: "全額を返金しました。",
      refundPending:
        "返金を処理しています。結果を確認するには、この返金を照合してください。",
      refundFailed: "返金できませんでした。決済の記録を確認してください。",
      state: {
        awaiting_collection: "支払いを受け付けられます。",
        collecting:
          "決済端末がカードを待っています。別の支払いを始めないでください。",
        submission_unknown:
          "この支払いが完了したかを Kiji Checkout はまだ確認できていません。もう一度支払いを受ける前に照合してください。",
        declined: "カードが承認されませんでした。もう一度お試しいただけます。",
        captured_unplaced:
          "お客様の支払いは済んでいますが、注文はまだ確定していません。完了するか返金してください。もう一度支払いを受けないでください。",
        complete: "支払い済み・注文確定。",
        expired:
          "支払いの前にこの会計の期限が切れました。もう一度会計してください。",
      },
    },
  },
});

function counterSaleMessages(): (typeof COUNTER_SALE_MESSAGES)["en"] {
  return COUNTER_SALE_MESSAGES[portalLanguage()];
}

export type CounterSaleMutationTransport = (
  path: string,
  method: "POST",
  body: unknown,
  intent: string,
) => Promise<unknown>;

export type CounterSaleReadTransport = (path: string) => Promise<unknown>;

export async function readCounterSale(
  organisationId: string,
  checkoutId: string,
  read: CounterSaleReadTransport = controlRead,
): Promise<CounterSale> {
  const raw = await read(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(checkoutId)}`,
  );
  return parseEnvelope(raw);
}

/**
 * Present the sale on the terminal.
 *
 * The platform refuses when the sale is not collectable, and that refusal
 * carries the sale's state so the till can show why rather than only that it
 * failed. It is surfaced, never retried.
 */
export async function collectCounterSale(
  organisationId: string,
  sale: CounterSale,
  amount: Readonly<{ amountMinor: number; currency: string }>,
  mutate: CounterSaleMutationTransport,
  paymentMethod?: CounterRegisterPaymentMethod,
): Promise<Readonly<{ paymentAttemptId: string; session: unknown }>> {
  if (sale.quote === null)
    throw new Error(counterSaleMessages().noQuoteToCollect);
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(sale.checkoutId)}/collection`,
    "POST",
    {
      pantryLocationId: sale.pantryLocationId,
      checkoutRevision: sale.quote.checkoutRevision,
      quoteDigest: sale.quote.quoteDigest,
      amount,
      ...(paymentMethod === undefined ? {} : { paymentMethod }),
    },
    // The intent binds the collection to this exact quote: a re-presented sale
    // whose quote has moved is a different attempt, not a retry of this one.
    await counterRequestKey("collect", sale.checkoutId, sale.quote.quoteDigest),
  );
  const envelope = requireObject(raw, "counter sale collection response");
  if (envelope.ok !== true) {
    throw new Error(counterSaleMessages().notPresented);
  }
  const collection = requireObject(
    envelope.collection,
    "counter sale collection",
  );
  if (
    collection.outcome !== "ready" ||
    typeof collection.paymentAttemptId !== "string"
  ) {
    throw new Error(counterSaleMessages().notPresented);
  }
  return {
    paymentAttemptId: collection.paymentAttemptId,
    session: collection.session,
  };
}

/**
 * Send the Square Point of Sale app's answer for the sale. Kiji Pantry reads
 * the payment from Square before it places the order.
 */
export async function recordCounterSaleHandoffResult(
  organisationId: string,
  answer: SquarePosHandoffAnswer,
  mutate: CounterSaleMutationTransport = defaultCounterSaleMutate,
): Promise<CounterSale> {
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(answer.checkoutId)}/handoff-result`,
    "POST",
    answer.result,
    await counterRequestKey(
      "handoff",
      answer.checkoutId,
      answer.result.handoffReference,
      answer.result.transactionId ?? answer.result.errorCode ?? "offline",
    ),
  );
  return parseEnvelope(raw);
}

export async function readCounterRegister(
  organisationId: string,
  locationId?: string,
  read: CounterSaleReadTransport = controlRead,
): Promise<CounterRegisterSnapshot> {
  const query =
    locationId !== undefined && locationId.length > 0
      ? `?locationId=${encodeURIComponent(locationId)}`
      : "";
  const raw = await read(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/counter-register${query}`,
  );
  const envelope = requireObject(raw, "counter register response");
  if (
    envelope.ok !== true ||
    typeof envelope.register !== "object" ||
    envelope.register === null
  ) {
    throw new Error(counterSaleMessages().registerUnread);
  }
  return envelope.register as CounterRegisterSnapshot;
}

export async function openRegisterMenuSale(
  organisationId: string,
  request: Readonly<{
    pantryLocationId: string;
    tenderMode: "terminal" | "cash";
    lines: readonly Readonly<{
      menuId: string;
      menuEntryId: string;
      modifierOptionIds: readonly string[];
      quantity: number;
    }>[];
  }>,
  mutate: CounterSaleMutationTransport = defaultCounterSaleMutate,
  read: CounterSaleReadTransport = controlRead,
): Promise<CounterSale> {
  const checkoutId = `checkout_counter_${crypto.randomUUID()}`;
  const lines = request.lines.map((line) => {
    const lineId = `line_${crypto.randomUUID()}`;
    return {
      cartLineId: `cart_${lineId}`,
      checkoutLineId: lineId,
      source: {
        kind: "menu" as const,
        menuId: line.menuId,
        menuEntryId: line.menuEntryId,
        modifierOptionIds: [...line.modifierOptionIds],
      },
      quantity: { amount: line.quantity, scale: 0, unit: "each" as const },
    };
  });
  return postCounterSale(
    organisationId,
    checkoutId,
    {
      pantryLocationId: request.pantryLocationId,
      checkoutId,
      tenderMode: request.tenderMode,
      lines,
    },
    mutate,
    read,
  );
}

export async function recordCounterSaleCash(
  organisationId: string,
  sale: CounterSale,
  cashReceived: Readonly<{ amountMinor: number; currency: string }>,
  mutate: CounterSaleMutationTransport = defaultCounterSaleMutate,
): Promise<CounterSale> {
  if (sale.quote === null) {
    throw new Error(counterSaleMessages().noQuoteForCash);
  }
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(sale.checkoutId)}/cash`,
    "POST",
    {
      checkoutRevision: sale.quote.checkoutRevision,
      quoteDigest: sale.quote.quoteDigest,
      cashReceived,
    },
    await counterRequestKey("cash", sale.checkoutId, sale.quote.quoteDigest),
  );
  return parseEnvelope(raw);
}

export async function cancelCounterSaleCollection(
  organisationId: string,
  checkoutId: string,
  mutate: CounterSaleMutationTransport = defaultCounterSaleMutate,
): Promise<CounterSale> {
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(checkoutId)}/cancel`,
    "POST",
    {},
    await counterRequestKey("cancel", checkoutId, crypto.randomUUID()),
  );
  return parseEnvelope(raw);
}

export async function manualCashRefundCounterSale(
  organisationId: string,
  checkoutId: string,
  mutate: CounterSaleMutationTransport = defaultCounterSaleMutate,
  reason?: string,
): Promise<CounterSale> {
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(checkoutId)}/manual-cash-refund`,
    "POST",
    reason === undefined ? {} : { reason },
    await counterRequestKey("manual-cash-refund", checkoutId),
  );
  return parseEnvelope(raw);
}

/**
 * The idempotency key of one counter request. The control API takes a key of
 * at most 128 characters, and a checkout id with a quote digest is longer, so
 * the key holds a digest of the parts that make the request unique. The same
 * parts give the same key, so a retry of one press replays it.
 */
export async function counterRequestKey(
  action: string,
  ...parts: readonly string[]
): Promise<string> {
  return `counter-${action}:${await sha256Hex(parts.join("\n"))}`;
}

export function defaultCounterSaleMutate(
  path: string,
  method: "POST",
  body: unknown,
  intent: string,
): Promise<unknown> {
  return controlMutation(path, method, body, undefined, {
    kind: "prepared",
    idempotencyKey: intent,
  });
}

export async function reconcileCounterSale(
  organisationId: string,
  checkoutId: string,
  mutate: CounterSaleMutationTransport,
): Promise<CounterSale> {
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(checkoutId)}/reconciliation`,
    "POST",
    {},
    await counterRequestKey("reconcile", checkoutId, crypto.randomUUID()),
  );
  return parseEnvelope(raw);
}

export function markCounterSalePickupReady(
  organisationId: string,
  checkoutId: string,
  mutate: CounterSaleMutationTransport,
): Promise<CounterSale> {
  return mutateCounterSaleAfterSale(
    organisationId,
    checkoutId,
    "ready",
    mutate,
  );
}

export function handOverCounterSale(
  organisationId: string,
  checkoutId: string,
  mutate: CounterSaleMutationTransport,
): Promise<CounterSale> {
  return mutateCounterSaleAfterSale(
    organisationId,
    checkoutId,
    "handover",
    mutate,
  );
}

export function refundCounterSale(
  organisationId: string,
  checkoutId: string,
  mutate: CounterSaleMutationTransport,
): Promise<CounterSale> {
  return mutateCounterSaleAfterSale(
    organisationId,
    checkoutId,
    "refund",
    mutate,
  );
}

/**
 * Sends the cancellation of a paid counter sale for approval (Plan 90
 * Phase 6): the governed action that the order page sends. Nothing changes
 * before an owner or admin approves it. The approval card names the refund.
 */
export async function proposeCounterSaleCancellation(
  organisationId: string,
  order: Readonly<{ id: string; revision: number }>,
  mutate: CounterSaleMutationTransport,
): Promise<void> {
  await mutate(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/actions`,
    "POST",
    {
      kind: "cancel_order",
      resourceId: order.id,
      expectedRevision: order.revision,
      reason: "customer_requested",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
    },
    await counterRequestKey("cancel-sale", order.id, String(order.revision)),
  );
}

async function mutateCounterSaleAfterSale(
  organisationId: string,
  checkoutId: string,
  action: "ready" | "handover" | "refund",
  mutate: CounterSaleMutationTransport,
): Promise<CounterSale> {
  const raw = await mutate(
    `${counterSalesPath(organisationId)}/${encodeURIComponent(checkoutId)}/${action}`,
    "POST",
    {},
    await counterRequestKey(action, checkoutId),
  );
  return parseEnvelope(raw);
}

export async function openCounterSale(
  organisationId: string,
  request: Readonly<{
    pantryLocationId: string;
    lines: readonly Readonly<{ variantId: string; quantity: number }>[];
  }>,
  mutate: CounterSaleMutationTransport,
  read: CounterSaleReadTransport = controlRead,
): Promise<CounterSale> {
  const checkoutId = `checkout_counter_${crypto.randomUUID()}`;
  const lines = buildCounterSaleLines(request.lines);
  return postCounterSale(
    organisationId,
    checkoutId,
    { pantryLocationId: request.pantryLocationId, checkoutId, lines },
    mutate,
    read,
  );
}

/** Opens one counter sale and reads it back. */
async function postCounterSale(
  organisationId: string,
  checkoutId: string,
  body: Readonly<Record<string, unknown>>,
  mutate: CounterSaleMutationTransport,
  read: CounterSaleReadTransport,
): Promise<CounterSale> {
  const raw = await mutate(
    counterSalesPath(organisationId),
    "POST",
    body,
    await counterRequestKey("open", checkoutId),
  );
  const envelope = requireObject(raw, "counter sale open response");
  requireExactKeys(
    envelope,
    ["ok", "counterSale"],
    "counter sale open response",
  );
  const result = requireObject(
    envelope.counterSale,
    "counter sale open result",
  );
  if (envelope.ok !== true || result.outcome !== "applied") {
    throw new Error(counterSaleMessages().notOpened);
  }
  return readCounterSale(organisationId, checkoutId, read);
}

type CounterSaleOpenLine = Readonly<{
  cartLineId: string;
  checkoutLineId: string;
  source: Readonly<{ kind: "catalog"; variantId: string }>;
  quantity: Readonly<{ amount: number; scale: 0; unit: "each" }>;
}>;

function buildCounterSaleLines(
  selections: readonly Readonly<{ variantId: string; quantity: number }>[],
): readonly CounterSaleOpenLine[] {
  const lines: CounterSaleOpenLine[] = [];
  for (const selection of selections) {
    const lineId = `line_${crypto.randomUUID()}`;
    lines.push({
      cartLineId: `cart_${lineId}`,
      checkoutLineId: lineId,
      source: { kind: "catalog", variantId: selection.variantId },
      quantity: { amount: selection.quantity, scale: 0, unit: "each" },
    });
  }
  return lines;
}

/** What the till may offer for a sale in this state. */
export function counterSaleGuidance(sale: CounterSale): string {
  const guidance = counterSaleMessages().guidance;
  switch (sale.afterSale?.refundState) {
    case "completed":
      return guidance.refunded;
    case "pending":
      return guidance.refundPending;
    case "failed":
      return guidance.refundFailed;
    default:
      return guidance.state[sale.state];
  }
}

/** The guidance of a refund, for the toast after a refund step. */
export function counterRefundGuidance(
  refundState: "completed" | "pending" | "failed",
): string {
  const guidance = counterSaleMessages().guidance;
  return refundState === "completed"
    ? guidance.refunded
    : refundState === "pending"
      ? guidance.refundPending
      : guidance.refundFailed;
}

function counterSalesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/counter-sales`;
}
