import React from "react";
import { toast } from "sonner";
import { assertNever } from "@kiji-kinetics/std";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Button } from "@kiji-kinetics/ui/index";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import {
  cancelDialog,
  closeDialogThen,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";

import {
  collectCounterSale,
  counterRefundGuidance,
  counterSaleGuidance,
  handOverCounterSale,
  markCounterSalePickupReady,
  readCounterSale,
  reconcileCounterSale,
  refundCounterSale,
  type CounterSaleMutationTransport,
  type CounterSaleOperationTransport,
} from "./counter-sale-api";
import type { CounterSale } from "@kiji-kinetics/control-api/portal/counter-sale";
import { operationFailure } from "@kiji-kinetics/ui/operation-failure";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { SaleFacts } from "./sale-facts";
import { CAFE_MESSAGES } from "../cafe-messages";
import "./styles.css";

const MESSAGES = defineMessages({
  en: {
    loadingSale: "Loading sale",
    title: "Counter sale",
    saleReference: "Sale reference",
    counter: "Counter",
    lineItems: "Line items",
    order: "Order",
    pickup: "Pickup",
    refund: "Refund",
    /** A pickup state of Commerce, such as "ready for pickup". */
    pickupState: (state: string) => state.replaceAll("_", " "),
    refundState: {
      none: "none",
      pending: "pending",
      completed: "completed",
      failed: "failed",
    } satisfies Record<
      NonNullable<CounterSale["afterSale"]>["refundState"],
      string
    >,
    unresolved: (attempt: string, reason: string, from: string) =>
      `Payment ${attempt} is unresolved (${reason}). Kiji Checkout will reconcile it from ${from}. Recover this attempt rather than starting a new one.`,
    takePayment: "Take payment",
    reconcilePayment: "Reconcile payment",
    refreshStatus: "Refresh status",
    markPickupReady: "Mark pickup ready",
    handToCustomer: "Hand to customer",
    reconcileRefund: "Reconcile refund",
    refundFullAmount: "Refund full amount",
    refundQuestion: "Refund this payment?",
    refundConsequence:
      "The full captured payment will be returned to the customer.",
    amount: "Amount",
    keepPayment: "Keep payment",
    presented: "Payment presented on the Square terminal.",
    notPresented: "Payment could not be presented.",
    notRefreshed: "The sale status could not be refreshed.",
    exactRefundPending:
      "The exact refund is processing. Reconcile this refund before retrying it.",
    notUpdated: "The sale could not be updated.",
    pickupReady: "Pickup marked ready.",
    handedOver: "Order handed to the customer.",
    refundNotConfirmed:
      "The refund is not confirmed. Refresh the sale to check its status.",
    unavailable: "This sale is unavailable.",
    label: {
      refunded: "Refunded",
      refundPending: "Refund pending",
      refundFailed: "Refund failed",
      state: {
        awaiting_collection: CAFE_MESSAGES.en.ready,
        collecting: "Taking payment",
        submission_unknown: "Unresolved",
        declined: "Declined",
        captured_unplaced: "Paid, not placed",
        complete: "Paid",
        expired: "Expired",
      } satisfies Record<CounterSale["state"], string>,
    },
  },
  ja: {
    loadingSale: "会計を読み込み中",
    title: "店頭の会計",
    saleReference: "会計番号",
    counter: "カウンター",
    lineItems: "明細の行数",
    order: "注文",
    pickup: "受け取り",
    refund: "返金",
    pickupState: (state) =>
      PICKUP_STATES_JA[state] ?? state.replaceAll("_", " "),
    refundState: {
      none: "なし",
      pending: "処理中",
      completed: "完了",
      failed: "失敗",
    },
    unresolved: (attempt, reason, from) =>
      `決済 ${attempt} は未解決です（${reason}）。Kiji Checkout が ${from} から照合します。新しい決済を始めずに、この決済を復旧してください。`,
    takePayment: "支払いを受ける",
    reconcilePayment: "決済を照合",
    refreshStatus: "状態を更新",
    markPickupReady: "受け取り準備完了にする",
    handToCustomer: "お客様にお渡し",
    reconcileRefund: "返金を照合",
    refundFullAmount: "全額を返金",
    refundQuestion: "この支払いを返金しますか？",
    refundConsequence: "受け取った支払いの全額をお客様に返金します。",
    amount: "金額",
    keepPayment: "返金しない",
    presented: "Square の決済端末に支払いを表示しました。",
    notPresented: "支払いを表示できませんでした。",
    notRefreshed: "会計の状態を更新できませんでした。",
    exactRefundPending:
      "この返金を処理しています。やり直す前に、この返金を照合してください。",
    notUpdated: "会計を更新できませんでした。",
    pickupReady: "受け取り準備完了にしました。",
    handedOver: "注文をお客様にお渡ししました。",
    refundNotConfirmed:
      "返金はまだ確認できていません。会計を更新して状態を確認してください。",
    unavailable: "この会計は表示できません。",
    label: {
      refunded: "返金済み",
      refundPending: "返金処理中",
      refundFailed: "返金失敗",
      state: {
        awaiting_collection: CAFE_MESSAGES.ja.ready,
        collecting: "支払い受付中",
        submission_unknown: "未解決",
        declined: "承認されず",
        captured_unplaced: "支払い済み・注文未確定",
        complete: "支払い済み",
        expired: "期限切れ",
      },
    },
  },
});

/** The pickup states of Commerce that the Japanese page names. */
const PICKUP_STATES_JA: Readonly<Record<string, string>> = {
  requested: "準備中",
  ready_for_pickup: "お渡し待ち",
  completed: "お渡し済み",
  cancelled: "キャンセル済み",
};

type Messages = (typeof MESSAGES)["en"];

/** The messages for code outside a component: the toasts of the actions. */
function routeMessages(): Messages {
  return MESSAGES[portalLanguage()];
}

type SaleState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; sale: CounterSale }>;

type CounterSaleRouteProps = Readonly<{
  organisationId: string;
  checkoutId: string;
  onUpdated?: () => Promise<void>;
  collection:
    | Readonly<{ kind: "read_only" }>
    | Readonly<{
        kind: "enabled";
        mutate: CounterSaleMutationTransport;
        /** The stand-in of a preview for the steps that are operations. */
        operate?: CounterSaleOperationTransport;
      }>;
}>;

/**
 * One counter sale: its receipt, and what the till may do next.
 *
 * The panel never decides for itself whether a payment may be taken. It shows
 * the platform's `collectable` and its own guidance line, so the answer an
 * operator sees is the same answer the collection endpoint would give. A
 * disabled button that disagreed with the server would teach operators to
 * retry until something worked.
 */
export function CounterSaleRoute(
  props: CounterSaleRouteProps,
): React.ReactNode {
  const [state, setState] = React.useState<SaleState>({ kind: "loading" });
  const [readRevision, setReadRevision] = React.useState(0);
  const [refundReview, setRefundReview] = React.useState<CounterSale | null>(
    null,
  );
  const receipt = React.useRef<HTMLElement>(null);

  React.useEffect(
    loadSaleEffect.bind(null, props.organisationId, props.checkoutId, setState),
    [props.organisationId, props.checkoutId, readRevision],
  );
  React.useEffect(setRefundReview.bind(null, null), [props.checkoutId]);
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);

  if (state.kind === "loading") {
    return <PageSkeleton label={messages.loadingSale} />;
  }
  if (state.kind === "failed") {
    return (
      <RecoverableError
        message={state.message}
        action={
          <Button
            variant="secondary"
            onClick={setReadRevision.bind(null, nextReadRevision)}
          >
            {common.tryAgain}
          </Button>
        }
      />
    );
  }

  const { sale } = state;
  return (
    <section ref={receipt} className="terminal-panel counter-sale">
      <header className="terminal-panel-heading">
        <h2>{messages.title}</h2>
        <span className={`terminal-badge terminal-badge-${saleTone(sale)}`}>
          {saleLabel(sale, messages)}
        </span>
      </header>

      <p className="counter-sale-guidance">{counterSaleGuidance(sale)}</p>

      <SaleFacts
        label={cafe.sale}
        rows={[
          [messages.saleReference, sale.checkoutId],
          [messages.counter, sale.pantryLocationId],
          sale.quote === null
            ? null
            : [messages.lineItems, sale.quote.lineCount],
          sale.quote === null
            ? null
            : [cafe.total, <bdi>{saleTotal(sale.quote.amount)}</bdi>],
          sale.orderId === null ? null : [messages.order, sale.orderId],
          sale.capturedPaymentReference === null
            ? null
            : [cafe.payment, sale.capturedPaymentReference],
          sale.afterSale === null
            ? null
            : [
                messages.pickup,
                messages.pickupState(sale.afterSale.fulfillment.state),
              ],
          sale.afterSale === null
            ? null
            : [
                messages.refund,
                messages.refundState[sale.afterSale.refundState],
              ],
        ]}
      />

      {sale.recoverable === null ? null : (
        <div className="counter-sale-recovery">
          <p>
            {messages.unresolved(
              sale.recoverable.paymentAttemptId,
              sale.recoverable.reasonCode,
              new Date(sale.recoverable.reconcileAfter).toLocaleTimeString(
                portalLocale(),
              ),
            )}
          </p>
        </div>
      )}

      <div className="counter-sale-actions">
        {props.collection.kind === "enabled" && sale.collectable ? (
          <Button
            variant="secondary"
            onClick={takePayment.bind(null, props, sale, setState)}
          >
            {messages.takePayment}
          </Button>
        ) : null}
        {sale.state !== "complete" && sale.state !== "expired" ? (
          <Button
            variant="secondary"
            onClick={refreshSale.bind(null, props, setState)}
          >
            {props.collection.kind === "enabled"
              ? messages.reconcilePayment
              : messages.refreshStatus}
          </Button>
        ) : null}
        {sale.state === "complete" || sale.state === "captured_unplaced" ? (
          <Button
            variant="secondary"
            onClick={printCounterSaleReceipt.bind(null, receipt)}
          >
            {cafe.printReceipt}
          </Button>
        ) : null}
        {props.collection.kind === "enabled" &&
        sale.afterSale?.fulfillment.state === "requested" ? (
          <Button
            variant="secondary"
            onClick={runAfterSale.bind(null, props, setState, "ready")}
          >
            {messages.markPickupReady}
          </Button>
        ) : null}
        {props.collection.kind === "enabled" &&
        sale.afterSale?.fulfillment.state === "ready_for_pickup" ? (
          <Button
            variant="secondary"
            onClick={runAfterSale.bind(null, props, setState, "handover")}
          >
            {messages.handToCustomer}
          </Button>
        ) : null}
        {props.collection.kind === "enabled" &&
        sale.afterSale?.payment.state === "captured" &&
        (sale.afterSale.refundState === "none" ||
          sale.afterSale.refundState === "pending") ? (
          <Button
            variant="secondary"
            onClick={
              sale.afterSale.refundState === "pending"
                ? runAfterSale.bind(null, props, setState, "refund")
                : setRefundReview.bind(null, sale)
            }
          >
            {sale.afterSale.refundState === "pending"
              ? messages.reconcileRefund
              : messages.refundFullAmount}
          </Button>
        ) : null}
      </div>

      {refundReview === null ? null : (
        <CounterRefundReview
          sale={refundReview}
          close={setRefundReview.bind(null, null)}
          confirm={confirmCounterRefund.bind(
            null,
            props,
            setState,
            setRefundReview,
          )}
        />
      )}
    </section>
  );
}

function nextReadRevision(revision: number): number {
  return revision + 1;
}

function saleTotal(
  amount: NonNullable<CounterSale["quote"]>["amount"],
): string {
  return formatMoneyMinor(amount.amountMinor, amount.currency);
}

function CounterRefundReview(
  props: Readonly<{
    sale: CounterSale;
    close: () => void;
    confirm: () => void;
  }>,
): React.ReactNode {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const cancel = React.useRef<HTMLButtonElement>(null);
  React.useLayoutEffect(openRefundReview.bind(null, dialog, cancel), []);
  // The caller removes the dialog when it closes: play the exit first.
  const close = closeDialogThen(dialog, props.close);
  const messages = useMessages(MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  return (
    <dialog
      ref={dialog}
      className="access35-dialog terminal-confirm"
      aria-labelledby="counter-refund-title"
      onCancel={cancelDialog.bind(null, close)}
    >
      <div className="terminal-confirm-content">
        <DialogHeading
          id="counter-refund-title"
          title={messages.refundQuestion}
          close={close}
        />
        <p>{messages.refundConsequence}</p>
        <SaleFacts
          label={messages.refund}
          rows={[
            [cafe.sale, props.sale.checkoutId],
            props.sale.quote === null
              ? null
              : [
                  messages.amount,
                  <bdi>{saleTotal(props.sale.quote.amount)}</bdi>,
                ],
          ]}
        />
        <div className="terminal-confirm-actions">
          <Button ref={cancel} variant="secondary" onClick={close}>
            {messages.keepPayment}
          </Button>
          <Button variant="danger" onClick={props.confirm}>
            {messages.refundFullAmount}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

function openRefundReview(
  dialog: React.RefObject<HTMLDialogElement | null>,
  cancel: React.RefObject<HTMLButtonElement | null>,
): () => void {
  syncDialog(dialog, true);
  cancel.current?.focus();
  return syncDialog.bind(null, dialog, false);
}

function confirmCounterRefund(
  props: CounterSaleRouteProps,
  setState: (state: SaleState) => void,
  setReview: React.Dispatch<React.SetStateAction<CounterSale | null>>,
): void {
  setReview(null);
  void runAfterSale(props, setState, "refund");
}

function printCounterSaleReceipt(
  receipt: React.RefObject<HTMLElement | null>,
): void {
  if (receipt.current === null) return;
  receipt.current.dataset.counterReceipt = "";
  window.addEventListener(
    "afterprint",
    clearCounterReceipt.bind(null, receipt.current),
    { once: true },
  );
  window.print();
}

function clearCounterReceipt(receipt: HTMLElement): void {
  delete receipt.dataset.counterReceipt;
}

async function takePayment(
  props: CounterSaleRouteProps,
  sale: CounterSale,
  setState: (state: SaleState) => void,
): Promise<void> {
  if (props.collection.kind !== "enabled" || sale.quote === null) return;
  try {
    await collectCounterSale(
      props.organisationId,
      sale,
      sale.quote.amount,
      props.collection.mutate,
    );
    setState({
      kind: "ready",
      sale: await readCounterSale(props.organisationId, props.checkoutId),
    });
    await props.onUpdated?.();
    toast.success(routeMessages().presented);
  } catch (cause) {
    toast.error(
      cause instanceof Error ? cause.message : routeMessages().notPresented,
    );
  }
}

async function refreshSale(
  props: CounterSaleRouteProps,
  setState: (state: SaleState) => void,
): Promise<void> {
  try {
    const sale =
      props.collection.kind === "enabled"
        ? await reconcileCounterSale(
            props.organisationId,
            props.checkoutId,
            props.collection.operate ?? requestOperation,
          )
        : await readCounterSale(props.organisationId, props.checkoutId);
    setState({ kind: "ready", sale });
    await props.onUpdated?.();
  } catch (cause) {
    toast.error(operationFailure(cause, routeMessages().notRefreshed));
  }
}

async function runAfterSale(
  props: CounterSaleRouteProps,
  setState: (state: SaleState) => void,
  action: "ready" | "handover" | "refund",
): Promise<void> {
  if (props.collection.kind !== "enabled") return;
  try {
    const sale =
      action === "ready"
        ? await markCounterSalePickupReady(
            props.organisationId,
            props.checkoutId,
            props.collection.mutate,
          )
        : action === "handover"
          ? await handOverCounterSale(
              props.organisationId,
              props.checkoutId,
              props.collection.mutate,
            )
          : await refundCounterSale(
              props.organisationId,
              props.checkoutId,
              props.collection.mutate,
            );
    setState({ kind: "ready", sale });
    await props.onUpdated?.();
    announceAfterSale(action, sale);
  } catch (cause) {
    if (action === "refund") {
      const refreshed = await readCounterSale(
        props.organisationId,
        props.checkoutId,
      );
      setState({ kind: "ready", sale: refreshed });
      if (refreshed.afterSale?.refundState === "pending") {
        toast.info(routeMessages().exactRefundPending);
        return;
      }
    }
    toast.error(
      cause instanceof Error ? cause.message : routeMessages().notUpdated,
    );
  }
}

function announceAfterSale(
  action: "ready" | "handover" | "refund",
  sale: CounterSale,
): void {
  const messages = routeMessages();
  switch (action) {
    case "ready":
      toast.success(messages.pickupReady);
      return;
    case "handover":
      toast.success(messages.handedOver);
      return;
    case "refund": {
      const refundState = sale.afterSale?.refundState;
      switch (refundState) {
        case "completed":
          toast.success(counterRefundGuidance(refundState));
          return;
        case "pending":
          toast.info(counterRefundGuidance(refundState));
          return;
        case "failed":
          toast.error(counterRefundGuidance(refundState));
          return;
        case "none":
        case undefined:
          toast.info(messages.refundNotConfirmed);
          return;
        default:
          return assertNever(refundState);
      }
    }
    default:
      return assertNever(action);
  }
}

function saleLabel(sale: CounterSale, messages: Messages): string {
  switch (sale.afterSale?.refundState) {
    case "completed":
      return messages.label.refunded;
    case "pending":
      return messages.label.refundPending;
    case "failed":
      return messages.label.refundFailed;
    default:
      return messages.label.state[sale.state];
  }
}

function saleTone(sale: CounterSale): "ready" | "busy" | "caution" | "quiet" {
  if (sale.afterSale?.refundState === "completed") return "quiet";
  if (sale.afterSale?.refundState === "pending") return "busy";
  if (sale.afterSale?.refundState === "failed") return "caution";
  switch (sale.state) {
    case "awaiting_collection":
      return "ready";
    case "complete":
      return "ready";
    case "collecting":
      return "busy";
    case "submission_unknown":
      return "caution";
    case "captured_unplaced":
      return "caution";
    case "declined":
      return "caution";
    case "expired":
      return "quiet";
  }
}

function loadSaleEffect(
  organisationId: string,
  checkoutId: string,
  setState: (state: SaleState) => void,
): () => void {
  setState({ kind: "loading" });
  let cancelled = false;
  readCounterSale(organisationId, checkoutId).then(
    (sale) => {
      if (!cancelled) setState({ kind: "ready", sale });
    },
    (cause: unknown) => {
      if (cancelled) return;
      const message =
        cause instanceof Error ? cause.message : routeMessages().unavailable;
      setState({ kind: "failed", message });
      toast.error(message);
    },
  );
  return () => {
    cancelled = true;
  };
}
