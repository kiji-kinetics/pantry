import React from "react";
import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type {
  BillingSales,
  BillingView,
} from "@kiji-kinetics/control-api/portal/billing";
import { planName } from "@kiji-kinetics/area-billing-contract/ui/plan-name";
import { defineMessages } from "@kiji-kinetics/std/language";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Button } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { SegmentedChoice } from "@kiji-kinetics/ui/segmented-choice";
import {
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  type SettingsFact,
} from "@kiji-kinetics/ui/settings-card";
import { billingDay } from "./day";
import "./billing.css";
import { useStripePage } from "./stripe-page";

const MESSAGES = defineMessages({
  en: {
    title: "Plan",
    titleWithCredits: "Plan and credits",
    plan: "Your plan",
    chatHistory: "Chat history",
    chatHistoryDays: (days: number) =>
      `A chat with no message for ${days} days is deleted. A pinned chat stays.`,
    chatHistoryKept: "Each chat stays.",
    currency: "Currency",
    currencies: { JPY: "Yen", USD: "US dollars" } satisfies Readonly<
      Record<AiCurrency, string>
    >,
    currencyNote: "Your first payment sets the currency of your shop.",
    price: (price: string) => `${price} each month`,
    included: (amount: string) => `With ${amount} of Kiji AI each month`,
    choose: "Choose",
    chooseLabel: (plan: string) => `Choose ${plan}`,
    renews: (day: string) => `The next payment is on ${day}.`,
    ends: (day: string) => `The plan ends on ${day}.`,
    pastDue:
      "A payment failed. Until it passes, you can use the Kiji AI of the new month for 7 days only.",
    cardOfOther:
      "Another person set up the card. Use Manage payment to change it.",
    ownerOnly: "Only the owner can choose or change the plan.",
    credits: "Credits",
    creditsNote: (days: number) =>
      `Credits pay for Kiji AI when the amount of the plan is used up. You can buy them without a plan. They end ${days} days after the payment, and Kiji refunds them only where the law requires it.`,
    creditsOwnerOnly:
      "The owner buys credits. The owner can give an admin this right on the Access page.",
    buy: (price: string) => `Buy ${price}`,
    showsSoon:
      "Stripe takes each payment. A payment shows here within a minute.",
  },
  ja: {
    title: "プラン",
    titleWithCredits: "プランとクレジット",
    plan: "現在のプラン",
    chatHistory: "チャット履歴",
    chatHistoryDays: (days) =>
      `${days}日間メッセージがないチャットは削除されます。ピン留めしたチャットは残ります。`,
    chatHistoryKept: "すべてのチャットが残ります。",
    currency: "通貨",
    currencies: { JPY: "円", USD: "米ドル" },
    currencyNote: "最初のお支払いでショップの通貨が決まります。",
    price: (price) => `月額 ${price}`,
    included: (amount) => `毎月 ${amount} 分の Kiji AI を含みます`,
    choose: "選択",
    chooseLabel: (plan) => `${plan}を選択`,
    renews: (day) => `次のお支払いは${day}です。`,
    ends: (day) => `プランは${day}に終了します。`,
    pastDue:
      "支払いに失敗しました。支払いが通るまで、新しい月の Kiji AI を使えるのは 7 日間だけです。",
    cardOfOther:
      "カードは別の人が登録しました。変更するには「支払いを管理」を使ってください。",
    ownerOnly: "プランを選択・変更できるのはオーナーだけです。",
    credits: "クレジット",
    creditsNote: (days) =>
      `プランに含まれる分を使い切ると、クレジットで Kiji AI を使えます。プランがなくても購入できます。有効期限はお支払いから${days}日間です。法律で定められた場合を除き、返金はできません。`,
    creditsOwnerOnly:
      "クレジットを購入できるのはオーナーです。オーナーは「アクセス」ページで管理者にこの権限を付与できます。",
    buy: (price) => `${price} を購入`,
    showsSoon: "お支払いは Stripe で行います。1分ほどでここに反映されます。",
  },
});

type PlanMessages = (typeof MESSAGES)["en"];

/** The plan of the shop, and the plans and credits that it can buy (BIL-01). */
export function Plans(
  props: Readonly<{
    organisationId: string;
    view: BillingView;
    isOwner: boolean;
  }>,
): React.ReactNode {
  const { view, isOwner } = props;
  const { sales } = view;
  const language = useLanguage();
  const messages = MESSAGES[language];
  const stripe = useStripePage(props.organisationId);
  const [chosen, setChosen] = React.useState<AiCurrency>("JPY");
  const currency = sales?.currency ?? chosen;
  const mayBuyCredits = sales !== null && sales.mayBuy !== "none";
  const history = view.plan.chatHistory;
  const paid =
    sales?.subscription == null ||
    sales.subscription.paymentState === "canceled"
      ? null
      : sales.subscription;
  const offers = sales === null || paid !== null ? [] : sales.plans;
  const rows: readonly SettingsFact[] = [
    {
      label: messages.plan,
      value: planName(view.plan, language),
      note:
        paid !== null ? (
          <PaidPlanNote messages={messages} plan={paid} isOwner={isOwner} />
        ) : sales !== null && !isOwner ? (
          messages.ownerOnly
        ) : null,
      action:
        paid !== null && isOwner ? (
          <Button
            variant="secondary"
            disabled={stripe.busy}
            onClick={() => stripe.open("portal")}
          >
            {stripe.messages.managePayment}
          </Button>
        ) : null,
    },
    {
      label: messages.chatHistory,
      value:
        history === null
          ? messages.chatHistoryKept
          : messages.chatHistoryDays(history.listDays + history.oldDays),
    },
    ...(mayBuyCredits && sales.currency === null
      ? [
          {
            label: messages.currency,
            value: (
              <SegmentedChoice
                label={messages.currency}
                options={[
                  { value: "JPY", label: messages.currencies.JPY },
                  { value: "USD", label: messages.currencies.USD },
                ]}
                value={currency}
                onChange={setChosen}
              />
            ),
            note: messages.currencyNote,
          },
        ]
      : []),
    ...offers.map((offer) => {
      const name = planName({ id: offer.id, name: offer.id }, language);
      return {
        label: name,
        value: messages.price(
          formatMoneyMinor(offer.priceMinor[currency], currency),
        ),
        note: messages.included(
          formatMoneyMinor(offer.includedAiMinor[currency], currency),
        ),
        action: isOwner ? (
          <Button
            variant="secondary"
            aria-label={messages.chooseLabel(name)}
            disabled={stripe.busy}
            onClick={() =>
              stripe.open({ kind: "plan", planId: offer.id, currency })
            }
          >
            {messages.choose}
          </Button>
        ) : null,
      };
    }),
    ...(sales === null
      ? []
      : [
          {
            label: messages.credits,
            value: mayBuyCredits ? (
              <div className="pantry-billing-packs">
                {sales.packs.map((pack) => (
                  <Button
                    key={pack.id}
                    variant="secondary"
                    disabled={stripe.busy}
                    onClick={() =>
                      stripe.open({
                        kind: "credits",
                        packId: pack.id,
                        currency,
                      })
                    }
                  >
                    {messages.buy(
                      formatMoneyMinor(pack.priceMinor[currency], currency),
                    )}
                  </Button>
                ))}
              </div>
            ) : (
              messages.creditsOwnerOnly
            ),
            note: messages.creditsNote(sales.creditDays),
          },
        ]),
  ];
  const title = sales === null ? messages.title : messages.titleWithCredits;
  return (
    <SettingsGroup title={title}>
      <SettingsCard>
        <SettingsFacts label={title} rows={rows} />
        {mayBuyCredits ? (
          <p className="pantry-settings-muted">{messages.showsSoon}</p>
        ) : null}
        {stripe.problem}
      </SettingsCard>
    </SettingsGroup>
  );
}

function PaidPlanNote(
  props: Readonly<{
    messages: PlanMessages;
    plan: NonNullable<BillingSales["subscription"]>;
    isOwner: boolean;
  }>,
): React.ReactNode {
  const { messages, plan } = props;
  const day = billingDay(plan.periodEnd);
  return (
    <>
      {plan.paymentState === "past_due" ? (
        <span className="pantry-settings-problem">{messages.pastDue}</span>
      ) : plan.renews ? (
        messages.renews(day)
      ) : (
        messages.ends(day)
      )}
      {props.isOwner && plan.cardOfOther ? ` ${messages.cardOfOther}` : null}
    </>
  );
}
