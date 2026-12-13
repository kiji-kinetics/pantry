import React from "react";
import { Link } from "react-router";
import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import {
  JevFacts,
  type JevFact,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/facts";
import {
  JEV_PAID_USE_ID,
  cents,
  microDollars,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/paid-use";
import {
  JEV_MESSAGES,
  type JevMessages,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/messages";
import "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/styles.css";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { Button } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import {
  BillingUnavailableError,
  openBillingPayment,
  readBilling,
} from "./api";
import type { Language } from "@kiji-kinetics/std/language";
import { planName } from "../../pages/account-messages";
import "./billing.css";

const MESSAGES = defineMessages({
  en: {
    ownerOrAdminOnly: "Only the owner or an admin can see billing.",
    loading: "Loading billing…",
    changePaidUse: "Change paid use in Jev",
    notOpen:
      "Payment setup is not open yet. It opens when Kiji Pantry billing starts.",
    ownerOnly: "Only the owner can set up or manage payment.",
    setUpPayment: "Set up payment",
    managePayment: "Manage payment",
    stripeTakesCard: "Stripe takes the card. Pantry keeps no card data.",
    stripeShowsCard: "Stripe shows the card and the invoices.",
    paymentState: {
      none: "Not set up.",
      active: "Active.",
      past_due:
        "A payment failed. Paid use is stopped until the payment passes. Free use continues.",
      canceled: "Canceled. Paid use is stopped. Free use continues.",
    } satisfies Readonly<Record<BillingView["paymentState"], string>>,
    plan: "Plan",
    chatHistory: "Chat history",
    chatHistoryDays: (days: number) =>
      `A chat with no message for ${days} days is deleted. A pinned chat stays.`,
    chatHistoryKept: "Each chat stays.",
    chatHistoryHidden: (days: number, hiddenDays: number) =>
      `A chat with no message for ${days} days is hidden, and deleted ${hiddenDays} days later. A pinned chat stays.`,
    ownKeyBills: "Your own TypeSafe key. TypeSafe bills you.",
    payment: "Payment",
    freeJevUse: "Free Jev use",
    freeUseOf: (used: string, limit: string) =>
      `${used} of ${limit} this month`,
    freeUseStartsAgain: "Free use starts again",
    paidUseOn: "On. Jev keeps running above the free use.",
    paidUseOff: "Off. Jev stops at the free use.",
    paidChargeThisMonth: "Paid charge this month",
    limitReached: (limit: string) =>
      `${limit}. Jev reached the limit and stops until the next month.`,
    error: {
      unavailable: "Billing is unavailable.",
      closed: "Payment setup is not open yet.",
      alreadySetUp: "Payment is set up. Use Manage payment to change it.",
      accountMissing: "Set up payment first.",
      providerUnavailable: "Pantry could not reach Stripe. Try again.",
      pageFailed: "Pantry could not open the payment page. Try again.",
    },
  },
  ja: {
    ownerOrAdminOnly: "請求を見られるのは、オーナーと管理者だけです。",
    loading: "請求を読み込んでいます…",
    changePaidUse: "Jev で有料利用を変更",
    notOpen:
      "支払いの設定はまだ始まっていません。Kiji Pantry の請求が始まると設定できます。",
    ownerOnly: "支払いを設定・管理できるのはオーナーだけです。",
    setUpPayment: "支払いを設定",
    managePayment: "支払いを管理",
    stripeTakesCard:
      "カードは Stripe が受け付けます。Pantry はカードの情報を保存しません。",
    stripeShowsCard: "カードと請求書は Stripe に表示されます。",
    paymentState: {
      none: "未設定です。",
      active: "有効です。",
      past_due:
        "支払いに失敗しました。支払いが通るまで有料利用は停止します。無料利用は続きます。",
      canceled: "解約済みです。有料利用は停止しています。無料利用は続きます。",
    },
    plan: "プラン",
    chatHistory: "チャット履歴",
    chatHistoryDays: (days) =>
      `${days}日間メッセージがないチャットは削除されます。ピン留めしたチャットは残ります。`,
    chatHistoryKept: "すべてのチャットが残ります。",
    chatHistoryHidden: (days, hiddenDays) =>
      `${days}日間メッセージがないチャットは非表示になり、その${hiddenDays}日後に削除されます。ピン留めしたチャットは残ります。`,
    ownKeyBills: "自社の TypeSafe キーです。TypeSafe から請求されます。",
    payment: "支払い",
    freeJevUse: "Jev の無料利用",
    freeUseOf: (used, limit) => `今月 ${used} / ${limit}`,
    freeUseStartsAgain: "無料利用のリセット日",
    paidUseOn: "オン。無料利用分を超えても Jev は動き続けます。",
    paidUseOff: "オフ。無料利用分で Jev は停止します。",
    paidChargeThisMonth: "今月の有料利用額",
    limitReached: (limit) =>
      `${limit}。Jev は上限額に達したため、来月まで停止します。`,
    error: {
      unavailable: "請求を表示できません。",
      closed: "支払いの設定はまだ始まっていません。",
      alreadySetUp:
        "支払いは設定済みです。変更するには「支払いを管理」を使ってください。",
      accountMissing: "先に支払いを設定してください。",
      providerUnavailable:
        "Pantry は Stripe に接続できませんでした。もう一度お試しください。",
      pageFailed:
        "Pantry は支払いのページを開けませんでした。もう一度お試しください。",
    },
  },
});

type BillingMessages = (typeof MESSAGES)["en"];

/**
 * Settings › Billing (Plan 95 step 6): the plan with its chat history (Plan
 * 112), the payment state, the free and paid Jev use of the month and the
 * spending limit. The owner opens
 * Stripe Checkout with "Set up payment" and the Stripe Customer Portal with
 * "Manage payment". Pantry shows no card form and keeps no card data. The
 * owner and an admin read the page.
 */
type LoadState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; view: BillingView }>;

export function BillingRoute(props: {
  readonly organisationId: string;
  readonly isOwner: boolean;
  /** The owner or an admin. Another member cannot read billing. */
  readonly canRead: boolean;
  /** Settings › Jev, where the owner turns paid use on. */
  readonly jevHref: string;
}): React.ReactNode {
  const { organisationId, canRead } = props;
  const language = useLanguage();
  const messages = MESSAGES[language];
  const jev = JEV_MESSAGES[language];
  const [load, setLoad] = React.useState<LoadState>({ kind: "loading" });

  const reload = React.useCallback(async () => {
    if (!canRead) return;
    setLoad({ kind: "loading" });
    try {
      setLoad({ kind: "ready", view: await readBilling(organisationId) });
    } catch (error) {
      setLoad({
        kind: "failed",
        message: billingErrorMessage(messages, error),
      });
    }
  }, [organisationId, canRead, messages]);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  if (!canRead)
    return (
      <div className="jev-page">
        <p className="jev-muted">{messages.ownerOrAdminOnly}</p>
      </div>
    );
  if (load.kind === "loading")
    return (
      <div className="jev-page">
        <p className="jev-muted" role="status">
          {messages.loading}
        </p>
      </div>
    );
  if (load.kind === "failed")
    return (
      <div className="jev-page">
        <p role="alert">
          {load.message}{" "}
          <Button onClick={() => void reload()}>{jev.retry}</Button>
        </p>
      </div>
    );

  const { view } = load;
  return (
    <div className="jev-page billing-page">
      <JevFacts
        label={workspacePageText("billing", language).title}
        rows={billingRows(messages, jev, view, language)}
      />
      {/* An Organisation on its own key pays TypeSafe, and needs no payment here. */}
      {view.freeUse === null && view.paymentState === "none" ? null : (
        <PaymentAction
          organisationId={organisationId}
          view={view}
          isOwner={props.isOwner}
        />
      )}
      {view.freeUse === null ? null : (
        <p className="jev-muted">
          <Link to={`${props.jevHref}#${JEV_PAID_USE_ID}`}>
            {messages.changePaidUse}
          </Link>
        </p>
      )}
    </div>
  );
}

/**
 * "Set up payment" before payment is set up, and "Manage payment" after it.
 * Each one opens a Stripe page in this tab; Stripe returns the owner here.
 */
function PaymentAction(props: {
  readonly organisationId: string;
  readonly view: BillingView;
  readonly isOwner: boolean;
}): React.ReactNode {
  const { view } = props;
  const messages = useMessages(MESSAGES);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const page =
    view.paymentState === "active" || view.paymentState === "past_due"
      ? "portal"
      : "checkout";

  if (!view.open) return <p className="jev-muted">{messages.notOpen}</p>;
  if (!props.isOwner) return <p className="jev-muted">{messages.ownerOnly}</p>;

  const open = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign(
        await openBillingPayment(
          props.organisationId,
          page,
          `${window.location.pathname}${window.location.search}`,
        ),
      );
    } catch (caught) {
      setError(billingErrorMessage(messages, caught));
      setBusy(false);
    }
  };

  return (
    <div className="billing-action">
      <Button
        variant={page === "checkout" ? "primary" : "secondary"}
        disabled={busy}
        onClick={() => void open()}
      >
        {page === "checkout" ? messages.setUpPayment : messages.managePayment}
      </Button>
      <span className="jev-muted">
        {page === "checkout"
          ? messages.stripeTakesCard
          : messages.stripeShowsCard}
      </span>
      {error === null ? null : (
        <p className="jev-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Each billing fact of the month as one row. */
function billingRows(
  messages: BillingMessages,
  jev: JevMessages,
  view: BillingView,
  language: Language,
): readonly JevFact[] {
  const { freeUse, paidUse } = view;
  const plan: JevFact = [messages.plan, planName(view.plan, language)];
  const history = view.plan.chatHistory;
  const chatHistory: JevFact = [
    messages.chatHistory,
    history === null
      ? messages.chatHistoryKept
      : history.hiddenDays === undefined
        ? messages.chatHistoryDays(history.listDays + history.oldDays)
        : messages.chatHistoryHidden(
            history.listDays + history.oldDays,
            history.hiddenDays,
          ),
  ];
  if (freeUse === null)
    return [plan, chatHistory, [jev.whoPays, messages.ownKeyBills]];
  return [
    plan,
    chatHistory,
    [
      messages.payment,
      view.paymentState === "past_due" ? (
        <span className="jev-warning">{messages.paymentState.past_due}</span>
      ) : (
        messages.paymentState[view.paymentState]
      ),
    ],
    [
      messages.freeJevUse,
      messages.freeUseOf(
        microDollars(freeUse.usedMicrousd),
        microDollars(freeUse.limitMicrousd),
      ),
    ],
    [messages.freeUseStartsAgain, resetDay(freeUse.resetsAt)],
    [jev.paidUse, paidUse.enabled ? messages.paidUseOn : messages.paidUseOff],
    [messages.paidChargeThisMonth, cents(paidUse.spentMinor)],
    [
      jev.monthlyLimit,
      paidUse.limitReached
        ? messages.limitReached(cents(paidUse.spendingLimitMinor))
        : cents(paidUse.spendingLimitMinor),
    ],
  ];
}

/** A short sentence for a refused read or a payment page that did not open. */
function billingErrorMessage(
  messages: BillingMessages,
  error: unknown,
): string {
  if (error instanceof BillingUnavailableError)
    return messages.error.unavailable;
  const code =
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
      ? error.details.error
      : null;
  // The control role check hides a route from a member who may not use it.
  if (error instanceof ControlApiError && error.status === 404)
    return messages.ownerOnly;
  switch (code) {
    case "billing_closed":
      return messages.error.closed;
    case "billing_payment_already_set_up":
      return messages.error.alreadySetUp;
    case "billing_account_missing":
      return messages.error.accountMissing;
    case "billing_provider_refused":
    case "billing_provider_unavailable":
    case "billing_unavailable":
      return messages.error.providerUnavailable;
    default:
      return error instanceof Error ? error.message : messages.error.pageFailed;
  }
}

function resetDay(resetsAt: number): string {
  return new Date(resetsAt).toLocaleDateString(portalLocale(), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}
