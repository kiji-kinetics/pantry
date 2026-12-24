import React from "react";
import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import {
  JEV_PAID_USE_ID,
  cents,
  microDollars,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/money";
import { JEV_MESSAGES } from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/messages";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { Button, ButtonLink } from "@kiji-kinetics/ui/index";
import {
  SettingsAmount,
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  type SettingsFact,
} from "@kiji-kinetics/ui/settings-card";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { AiBalanceCard } from "./ai-balance";
import { AiUse } from "./ai-use";
import {
  BillingUnavailableError,
  openBillingPayment,
  readBilling,
} from "./api";
import { planName } from "@kiji-kinetics/area-billing-contract/ui/plan-name";

const MESSAGES = defineMessages({
  en: {
    ownerOrAdminOnly:
      "Only the owner or an admin can see the plan and the payment.",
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
    planAndPayment: "Plan and payment",
    plan: "Plan",
    chatHistory: "Chat history",
    chatHistoryDays: (days: number) =>
      `A chat with no message for ${days} days is deleted. A pinned chat stays.`,
    chatHistoryKept: "Each chat stays.",
    ownKeyBills: "Your own TypeSafe key. TypeSafe bills you.",
    payment: "Payment",
    jevUse: "Jev use",
    freeUse: "Free use",
    freeUseOf: (used: string, limit: string) =>
      `${used} of ${limit} this month`,
    freeUseStartsAgain: (day: string) => `Free use starts again on ${day}.`,
    paidUseOn: "Jev keeps running above the free use.",
    paidUseOff: "Jev stops at the free use.",
    paidCharge: "Paid charge",
    paidChargeOf: (spent: string, limit: string) =>
      `${spent} of the ${limit} monthly limit`,
    limitReached: "Jev reached the limit and stops until the next month.",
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
    ownerOrAdminOnly:
      "プランと支払いを見られるのは、オーナーと管理者だけです。",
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
    planAndPayment: "プランと支払い",
    plan: "プラン",
    chatHistory: "チャット履歴",
    chatHistoryDays: (days) =>
      `${days}日間メッセージがないチャットは削除されます。ピン留めしたチャットは残ります。`,
    chatHistoryKept: "すべてのチャットが残ります。",
    ownKeyBills: "自社の TypeSafe キーです。TypeSafe から請求されます。",
    payment: "支払い",
    jevUse: "Jev の利用",
    freeUse: "無料利用",
    freeUseOf: (used, limit) => `今月 ${used} / ${limit}`,
    freeUseStartsAgain: (day) => `無料利用は${day}にリセットされます。`,
    paidUseOn: "無料利用分を超えても Jev は動き続けます。",
    paidUseOff: "無料利用分で Jev は停止します。",
    paidCharge: "有料利用額",
    paidChargeOf: (spent, limit) => `今月 ${spent} / 月の上限額 ${limit}`,
    limitReached: "Jev は上限額に達したため、来月まで停止します。",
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
 * Settings › Billing (BIL-01): the balance of Kiji AI, the plan with its chat
 * history, the payment state, the use of Kiji AI, the free and paid Jev use of
 * the month and the spending limit. The owner opens Stripe Checkout with "Set
 * up payment" and the Stripe Customer Portal with "Manage payment". Pantry
 * shows no card form and keeps no card data. The owner and an admin read the
 * page. Another member reads their own use of Kiji AI.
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
  /** The AI account of the shop, where an admin connects their own provider. */
  readonly aiAccountHref: string;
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
      <div className="pantry-settings-page">
        <p className="pantry-settings-muted">{messages.ownerOrAdminOnly}</p>
        <AiUse organisationId={organisationId} of="you" />
      </div>
    );
  if (load.kind === "loading")
    return (
      <p className="pantry-settings-muted" role="status">
        {messages.loading}
      </p>
    );
  if (load.kind === "failed")
    return (
      <p role="alert">
        {load.message}{" "}
        <Button onClick={() => void reload()}>{jev.retry}</Button>
      </p>
    );

  const { view } = load;
  return (
    <div className="pantry-settings-page">
      <AiBalanceCard
        organisationId={organisationId}
        aiAccountHref={props.aiAccountHref}
      />
      <PlanAndPayment
        organisationId={organisationId}
        view={view}
        isOwner={props.isOwner}
      />
      <AiUse organisationId={organisationId} of="organisation" />
      <SettingsGroup title={messages.jevUse}>
        <SettingsCard>
          <SettingsFacts
            label={messages.jevUse}
            rows={jevRows(
              messages,
              jev,
              view,
              `${props.jevHref}#${JEV_PAID_USE_ID}`,
            )}
          />
        </SettingsCard>
      </SettingsGroup>
    </div>
  );
}

/**
 * The plan, its chat history and the payment. The owner gets "Set up
 * payment" before payment is set up, and "Manage payment" after it. Each one
 * opens a Stripe page in this tab; Stripe returns the owner here.
 */
function PlanAndPayment(props: {
  readonly organisationId: string;
  readonly view: BillingView;
  readonly isOwner: boolean;
}): React.ReactNode {
  const { view } = props;
  const language = useLanguage();
  const messages = MESSAGES[language];
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const page =
    view.paymentState === "active" || view.paymentState === "past_due"
      ? "portal"
      : "checkout";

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

  const history = view.plan.chatHistory;
  const state = messages.paymentState[view.paymentState];
  const payment: SettingsFact = {
    label: messages.payment,
    value:
      view.paymentState === "past_due" ? (
        <span className="pantry-settings-problem">{state}</span>
      ) : (
        state
      ),
    note: !view.open
      ? messages.notOpen
      : !props.isOwner
        ? messages.ownerOnly
        : page === "checkout"
          ? messages.stripeTakesCard
          : messages.stripeShowsCard,
    action:
      view.open && props.isOwner ? (
        <Button
          variant={page === "checkout" ? "primary" : "secondary"}
          disabled={busy}
          onClick={() => void open()}
        >
          {page === "checkout" ? messages.setUpPayment : messages.managePayment}
        </Button>
      ) : null,
  };
  return (
    <SettingsGroup title={messages.planAndPayment}>
      <SettingsCard>
        <SettingsFacts
          label={messages.planAndPayment}
          rows={[
            { label: messages.plan, value: planName(view.plan, language) },
            {
              label: messages.chatHistory,
              value:
                history === null
                  ? messages.chatHistoryKept
                  : messages.chatHistoryDays(
                      history.listDays + history.oldDays,
                    ),
            },
            // An Organisation on its own key pays TypeSafe, and needs no payment here.
            ...(view.freeUse === null && view.paymentState === "none"
              ? []
              : [payment]),
          ]}
        />
        {error === null ? null : (
          <p className="pantry-settings-problem" role="alert">
            {error}
          </p>
        )}
      </SettingsCard>
    </SettingsGroup>
  );
}

/** The free use, paid use and the charge of the month. */
function jevRows(
  messages: BillingMessages,
  jev: (typeof JEV_MESSAGES)["en"],
  view: BillingView,
  paidUseHref: string,
): readonly SettingsFact[] {
  const { freeUse, paidUse } = view;
  if (freeUse === null)
    return [{ label: jev.paidBy, value: messages.ownKeyBills }];
  return [
    {
      label: messages.freeUse,
      value: (
        <SettingsAmount
          used={freeUse.usedMicrousd}
          limit={freeUse.limitMicrousd}
        >
          {messages.freeUseOf(
            microDollars(freeUse.usedMicrousd),
            microDollars(freeUse.limitMicrousd),
          )}
        </SettingsAmount>
      ),
      note: messages.freeUseStartsAgain(resetDay(freeUse.resetsAt)),
    },
    {
      label: jev.paidUse,
      value: paidUse.enabled ? jev.on : jev.off,
      note: paidUse.enabled ? messages.paidUseOn : messages.paidUseOff,
      action: (
        <ButtonLink to={paidUseHref}>{messages.changePaidUse}</ButtonLink>
      ),
    },
    {
      label: messages.paidCharge,
      value: (
        <SettingsAmount
          used={paidUse.spentMinor}
          limit={paidUse.spendingLimitMinor}
        >
          {messages.paidChargeOf(
            cents(paidUse.spentMinor),
            cents(paidUse.spendingLimitMinor),
          )}
        </SettingsAmount>
      ),
      note: paidUse.limitReached ? (
        <span className="pantry-settings-problem">{messages.limitReached}</span>
      ) : null,
    },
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
