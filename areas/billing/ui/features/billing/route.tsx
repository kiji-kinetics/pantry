import React from "react";
import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import {
  JEV_PAID_USE_ID,
  cents,
  microDollars,
} from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/money";
import { JEV_MESSAGES } from "@kiji-kinetics/area-integrations-contract/ui/features/jev-features/messages";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button, ButtonLink } from "@kiji-kinetics/ui/index";
import {
  SettingsAmount,
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  type SettingsFact,
} from "@kiji-kinetics/ui/settings-card";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { AiBalanceCard } from "./ai-balance";
import { AiUse } from "./ai-use";
import { billingDay } from "./day";
import { readBilling } from "./api";
import { Plans } from "./plans";
import { billingErrorMessage, useStripePage } from "./stripe-page";

const MESSAGES = defineMessages({
  en: {
    ownerOrAdminOnly:
      "Only the owner or an admin can see the plan and the payment.",
    loading: "Loading billing…",
    changePaidUse: "Change paid use in Jev",
    notOpen:
      "Payment setup is not open yet. It opens when Kiji Pantry billing starts.",
    setUpPayment: "Set up payment",
    stripeTakesCard: "Stripe takes the card. Pantry keeps no card data.",
    stripeShowsCard: "Stripe shows the card and the invoices.",
    paymentState: {
      none: "Not set up.",
      active: "Active.",
      past_due:
        "A payment failed. Paid use is stopped until the payment passes. Free use continues.",
      canceled: "Canceled. Paid use is stopped. Free use continues.",
    } satisfies Readonly<Record<BillingView["paymentState"], string>>,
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
  },
  ja: {
    ownerOrAdminOnly:
      "プランと支払いを見られるのは、オーナーと管理者だけです。",
    loading: "請求を読み込んでいます…",
    changePaidUse: "Jev で有料利用を変更",
    notOpen:
      "支払いの設定はまだ始まっていません。Kiji Pantry の請求が始まると設定できます。",
    setUpPayment: "支払いを設定",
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
  },
});

type BillingMessages = (typeof MESSAGES)["en"];

/**
 * Settings › Billing (BIL-01): the balance of Kiji AI with the credits, the
 * plans, the use of Kiji AI, and Jev with its own payment. Each payment opens
 * a Stripe page: Pantry shows no card form and keeps no card data. The owner
 * and an admin read the page. Another member reads their own use of Kiji AI.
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
        message: billingErrorMessage(language, error),
      });
    }
  }, [organisationId, canRead, language]);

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
        sells={view.sales !== null}
      />
      <Plans
        organisationId={organisationId}
        view={view}
        isOwner={props.isOwner}
      />
      <AiUse organisationId={organisationId} of="organisation" />
      <JevUse
        organisationId={organisationId}
        view={view}
        isOwner={props.isOwner}
        paidUseHref={`${props.jevHref}#${JEV_PAID_USE_ID}`}
      />
    </div>
  );
}

/**
 * The payment of paid Jev use. The owner gets "Set up payment" before payment
 * is set up, and "Manage payment" after it. Stripe returns the owner here.
 */
function jevPaymentFact(
  messages: BillingMessages,
  view: BillingView,
  isOwner: boolean,
  stripe: ReturnType<typeof useStripePage>,
): SettingsFact {
  const page =
    view.paymentState === "active" || view.paymentState === "past_due"
      ? "portal"
      : "checkout";
  const state = messages.paymentState[view.paymentState];
  return {
    label: messages.payment,
    value:
      view.paymentState === "past_due" ? (
        <span className="pantry-settings-problem">{state}</span>
      ) : (
        state
      ),
    note: !view.open
      ? messages.notOpen
      : !isOwner
        ? stripe.messages.ownerOnly
        : page === "checkout"
          ? messages.stripeTakesCard
          : messages.stripeShowsCard,
    action:
      view.open && isOwner ? (
        <Button
          variant={page === "checkout" ? "primary" : "secondary"}
          disabled={stripe.busy}
          onClick={() => stripe.open(page)}
        >
          {page === "checkout"
            ? messages.setUpPayment
            : stripe.messages.managePayment}
        </Button>
      ) : null,
  };
}

/** The use of Jev in the month and its payment. */
function JevUse(
  props: Readonly<{
    organisationId: string;
    view: BillingView;
    isOwner: boolean;
    paidUseHref: string;
  }>,
): React.ReactNode {
  const { view } = props;
  const language = useLanguage();
  const messages = MESSAGES[language];
  const stripe = useStripePage(props.organisationId);
  return (
    <SettingsGroup title={messages.jevUse}>
      <SettingsCard>
        <SettingsFacts
          label={messages.jevUse}
          rows={[
            ...jevRows(
              messages,
              JEV_MESSAGES[language],
              view,
              props.paidUseHref,
            ),
            // An Organisation on its own key pays TypeSafe, and needs no payment here.
            ...(view.freeUse === null && view.paymentState === "none"
              ? []
              : [jevPaymentFact(messages, view, props.isOwner, stripe)]),
          ]}
        />
        {stripe.problem}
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
      note: messages.freeUseStartsAgain(billingDay(freeUse.resetsAt)),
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
