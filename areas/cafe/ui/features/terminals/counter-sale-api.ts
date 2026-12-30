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
  counterRequestKey,
  parseCounterSaleOutcome,
  parseEnvelope,
  requireObject,
} from "@kiji-kinetics/control-api/portal/counter-sale";
import type { SquarePosHandoffAnswer } from "@kiji-kinetics/area-cafe-contract/ui/features/register/square-pos-handoff";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const COUNTER_SALE_MESSAGES = defineMessages({
  en: {
    noQuoteToCollect: "This sale has no quote to collect.",
    notPresented: "The payment terminal could not present this payment.",
    registerUnread: "The counter register could not be read.",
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

export type CounterSaleOperationTransport = (
  organisationId: string,
  operation: string,
  input: unknown,
  idempotencyKey: string,
) => Promise<Readonly<Record<string, unknown>>>;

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

export function openRegisterMenuSale(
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
  operate: CounterSaleOperationTransport,
): Promise<CounterSale> {
  return openSale(
    organisationId,
    {
      pantryLocationId: request.pantryLocationId,
      tender: request.tenderMode,
      lines: request.lines.map((line) => ({
        kind: "menu",
        menuId: line.menuId,
        menuEntryId: line.menuEntryId,
        modifierOptionIds: [...line.modifierOptionIds],
        quantity: line.quantity,
      })),
    },
    operate,
  );
}

export async function recordCounterSaleCash(
  organisationId: string,
  sale: CounterSale,
  cashReceived: Readonly<{ amountMinor: number; currency: string }>,
  operate: CounterSaleOperationTransport,
): Promise<CounterSale> {
  if (sale.quote === null) {
    throw new Error(counterSaleMessages().noQuoteForCash);
  }
  return parseCounterSaleOutcome(
    await operate(
      organisationId,
      "counter_sale.cash",
      {
        checkoutId: sale.checkoutId,
        cashReceivedMinor: cashReceived.amountMinor,
        quoteDigest: sale.quote.quoteDigest,
      },
      await counterRequestKey("cash", sale.checkoutId, sale.quote.quoteDigest),
    ),
  );
}

export function cancelCounterSaleCollection(
  organisationId: string,
  checkoutId: string,
  operate: CounterSaleOperationTransport,
): Promise<CounterSale> {
  return saleStep(organisationId, "cancel", checkoutId, operate);
}

async function saleStep(
  organisationId: string,
  step: "cancel" | "reconcile",
  checkoutId: string,
  operate: CounterSaleOperationTransport,
): Promise<CounterSale> {
  return parseCounterSaleOutcome(
    await operate(
      organisationId,
      `counter_sale.${step}`,
      { checkoutId },
      await counterRequestKey(step, checkoutId, crypto.randomUUID()),
    ),
  );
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

export function reconcileCounterSale(
  organisationId: string,
  checkoutId: string,
  operate: CounterSaleOperationTransport,
): Promise<CounterSale> {
  return saleStep(organisationId, "reconcile", checkoutId, operate);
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

async function openSale(
  organisationId: string,
  sale: Readonly<{
    pantryLocationId: string;
    tender: "terminal" | "cash" | null;
    lines: readonly unknown[];
  }>,
  operate: CounterSaleOperationTransport,
): Promise<CounterSale> {
  const checkoutId = `checkout_counter_${crypto.randomUUID()}`;
  return parseCounterSaleOutcome(
    await operate(
      organisationId,
      "counter_sale.open",
      { ...sale, checkoutId },
      await counterRequestKey("open", checkoutId),
    ),
  );
}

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
