import React from "react";
import type { AiBalance } from "@kiji-kinetics/control-api/portal/ai-balance";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  ButtonLink,
  WorkRows,
  type WorkListContent,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  SettingsAmount,
  SettingsCard,
  SettingsFacts,
  SettingsGroup,
  type SettingsFact,
} from "@kiji-kinetics/ui/settings-card";
import { useLatestRead } from "@kiji-kinetics/ui/use-latest-read";
import { billingDay } from "./day";
import { ReadState } from "./read-state";
import { readAiBalance } from "./api";

const MESSAGES = defineMessages({
  en: {
    title: "Kiji AI balance",
    loading: "Loading the Kiji AI balance…",
    failed: "Pantry could not load the Kiji AI balance.",
    balance: "Balance",
    free: "Free now",
    freeNote: "Your shop needs no balance for Kiji AI now.",
    left: (left: string, total: string) => `${left} left of ${total}`,
    leftNote:
      "When the balance is used up, Kiji AI stops. The rest of Pantry continues.",
    usedUp: "Used up. Kiji AI has stopped.",
    usedUpNote:
      "The rest of Pantry continues. New mail and messages wait in the Inbox. To get answers again, connect your own ChatGPT, Claude or Gemini account.",
    usedUpNoteSales:
      "The rest of Pantry continues. New mail and messages wait in the Inbox. To get answers again, choose a plan, buy credits, or connect your own ChatGPT, Claude or Gemini account.",
    amount: {
      trial: (left: string, day: string | null) =>
        day === null ? `Trial: ${left}.` : `Trial: ${left} until ${day}.`,
      plan: (left: string, day: string | null) =>
        day === null ? `Plan: ${left}.` : `Plan: ${left} until ${day}.`,
      credits: (left: string, day: string | null) =>
        day === null ? `Credits: ${left}.` : `Credits: ${left} until ${day}.`,
    } satisfies Readonly<
      Record<
        AiBalance["amounts"][number]["kind"],
        (left: string, day: string | null) => string
      >
    >,
    connect: "Open AI account",
    problem: "Problem",
    todayUsedUp: "Kiji AI has stopped",
    todayUsedUpNote:
      "The balance is used up. New mail and messages wait in the Inbox.",
    todayLow: "The Kiji AI balance is low",
    open: "Open Billing",
  },
  ja: {
    title: "Kiji AI の残高",
    loading: "Kiji AI の残高を読み込んでいます…",
    failed: "Kiji AI の残高を読み込めませんでした。",
    balance: "残高",
    free: "現在は無料です",
    freeNote: "現在、Kiji AI を使うための残高は必要ありません。",
    left: (left, total) => `残り ${left} / ${total}`,
    leftNote:
      "残高がなくなると Kiji AI は停止します。Pantry のほかの機能は使えます。",
    usedUp: "残高がなくなり、Kiji AI は停止しています。",
    usedUpNote:
      "Pantry のほかの機能は使えます。新しいメールとメッセージは受信トレイに残ります。もう一度回答を受け取るには、自社の ChatGPT、Claude、Gemini のアカウントを接続してください。",
    usedUpNoteSales:
      "Pantry のほかの機能は使えます。新しいメールとメッセージは受信トレイに残ります。もう一度回答を受け取るには、プランを選択するか、クレジットを購入するか、自社の ChatGPT、Claude、Gemini のアカウントを接続してください。",
    amount: {
      trial: (left, day) =>
        day === null ? `お試し：${left}。` : `お試し：${left}（${day}まで）。`,
      plan: (left, day) =>
        day === null ? `プラン：${left}。` : `プラン：${left}（${day}まで）。`,
      credits: (left, day) =>
        day === null
          ? `クレジット：${left}。`
          : `クレジット：${left}（${day}まで）。`,
    },
    connect: "AIアカウントを開く",
    problem: "問題",
    todayUsedUp: "Kiji AI が停止しています",
    todayUsedUpNote:
      "残高がなくなりました。新しいメールとメッセージは受信トレイに残ります。",
    todayLow: "Kiji AI の残高が少なくなっています",
    open: "請求を開く",
  },
});

type BalanceMessages = (typeof MESSAGES)["en"];

function useAiBalance(organisationId: string) {
  return useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readAiBalance(organisationId, signal),
      [organisationId],
    ),
  );
}

/** What the shop has left for Kiji AI, and what happens at the end of it (BIL-01). */
export function AiBalanceCard(
  props: Readonly<{
    organisationId: string;
    aiAccountHref: string;
    /** True when the shop can buy a plan and credits. */
    sells: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { read, retry } = useAiBalance(props.organisationId);
  return (
    <SettingsGroup title={messages.title}>
      <SettingsCard>
        {read.kind === "ready" ? (
          <SettingsFacts
            label={messages.title}
            rows={[balanceFact(messages, read.value.balance, props)]}
          />
        ) : (
          <ReadState
            kind={read.kind}
            loading={messages.loading}
            failed={messages.failed}
            retry={retry}
          />
        )}
      </SettingsCard>
    </SettingsGroup>
  );
}

function balanceFact(
  messages: BalanceMessages,
  balance: AiBalance | null,
  { aiAccountHref, sells }: Readonly<{ aiAccountHref: string; sells: boolean }>,
): SettingsFact {
  const label = messages.balance;
  if (balance === null)
    return { label, value: messages.free, note: messages.freeNote };
  if (balance.state === "used_up")
    return {
      label,
      value: <span className="pantry-settings-problem">{messages.usedUp}</span>,
      note: sells ? messages.usedUpNoteSales : messages.usedUpNote,
      action: <ButtonLink to={aiAccountHref}>{messages.connect}</ButtonLink>,
    };
  return {
    label,
    value: (
      <SettingsAmount
        used={balance.totalMinor - balance.leftMinor}
        limit={balance.totalMinor}
        bar="left"
      >
        {amountLeft(messages, balance)}
      </SettingsAmount>
    ),
    note: (
      <>
        {balance.amounts.map((amount, at) => (
          <React.Fragment key={at}>
            {messages.amount[amount.kind](
              formatMoneyMinor(amount.leftMinor, balance.currency),
              amount.endsAt === null
                ? null
                : billingDay(Date.parse(amount.endsAt)),
            )}{" "}
          </React.Fragment>
        ))}
        {messages.leftNote}
      </>
    ),
  };
}

/** The row of the Today list, while little or nothing is left. */
export function TodayAiBalance(
  props: Readonly<{ organisationId: string; billingHref: string }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { read } = useAiBalance(props.organisationId);
  return (
    <WorkRows
      kind={messages.problem}
      name={messages.title}
      content={
        read.kind === "ready"
          ? {
              kind: "ready",
              rows: todayRows(messages, read.value.balance, props.billingHref),
            }
          : { kind: read.kind === "loading" ? "loading" : "unavailable" }
      }
    />
  );
}

function todayRows(
  messages: BalanceMessages,
  balance: AiBalance | null,
  billingHref: string,
): Variant<WorkListContent, "ready">["rows"] {
  if (balance === null || balance.state === "ready") return [];
  const usedUp = balance.state === "used_up";
  return [
    {
      id: "ai_balance",
      title: usedUp ? messages.todayUsedUp : messages.todayLow,
      note: usedUp ? messages.todayUsedUpNote : messages.leftNote,
      amount: usedUp ? null : amountLeft(messages, balance),
      quiet: false,
      action: { kind: "open", label: messages.open, to: billingHref },
      problem: null,
    },
  ];
}

function amountLeft(messages: BalanceMessages, balance: AiBalance): string {
  return messages.left(
    formatMoneyMinor(balance.leftMinor, balance.currency),
    formatMoneyMinor(balance.totalMinor, balance.currency),
  );
}
