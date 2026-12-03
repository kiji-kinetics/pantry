import {
  JEV_FEATURE_SENDS,
  type JevRelatedCasesMode,
} from "@kiji-kinetics/control-api/portal/jev-features";
import { defineMessages } from "@kiji-kinetics/std/language";

/**
 * The text of Settings › Jev: the feature switches, who pays, the free use and
 * paid use. The route, the Paid use section and the error messages share it.
 * A contract reads no Portal state, so each caller passes the language.
 */
export const JEV_MESSAGES = defineMessages({
  en: {
    saving: "Saving…",
    on: "On",
    off: "Off",
    save: "Save",
    saved: "Saved.",
    retry: "Retry",
    loading: "Loading Jev settings…",
    adminOnlySwitches: "Only an admin can change these switches.",
    features: {
      mail_classification: {
        title: "Mail classification",
        does: "Sorts each new email against your mail rules.",
      },
      related_cases: {
        title: "Related Cases",
        does: "Suggests open Cases that relate to new email.",
      },
      screen_relevance: {
        title: "Screen relevance",
        does: "Finds the part of the screen that your chat question is about.",
      },
    },
    /** What each feature sends to TypeSafe: the wording of the control API. */
    sends: JEV_FEATURE_SENDS,
    sendsLabel: "Sends",
    modes: {
      metadata_only: "Suggestions",
      shadow: "Measure only",
      party_context: "Reply context",
    } satisfies Readonly<Record<JevRelatedCasesMode, string>>,
    mode: "Mode",
    chooseMode: "Choose a mode",
    noMailbox: "No Gmail mailbox is connected.",
    mailboxes: "Mailboxes",
    mailboxNotOn: "Not on",
    includeMailbox: "To include it, turn the switch off and on.",
    whoPays: "Who pays for Jev",
    paidBy: "Paid by",
    kijiKey: "The Kiji TypeSafe key",
    featureUse: "Feature use",
    countsTowardAllowance:
      "Counts toward the monthly Jev allowance in your subscription",
    kijiKeyNotSet:
      "The Kiji key is not set. Jev calls stop until the key is set.",
    freeUsedPaidUse: (date: string) =>
      `The free use of this month is used. Paid use covers the Jev features until ${date}.`,
    freeUsedPause: (date: string) =>
      `The free use of this month is used. Jev features pause until ${date}.`,
    ownKey: "Your own TypeSafe key",
    integrationsTypeSafe: "Integrations › TypeSafe",
    ownKeyNotSet: "Your key is not set. Jev calls stop until you set the key.",
    freeUseThisMonth: "Free use this month",
    freeUse: (used: string, limit: string, date: string) =>
      `${used} of ${limit} · starts again on ${date}`,
    usePrompt: (reached: boolean, date: string) =>
      `You have used ${reached ? "all of" : "80 % of"} the free Jev use of this month. It starts again on ${date}.`,
    askOwner: " Ask the owner to turn on paid use.",
    turnOnPaidUse: "Turn on paid use",
    notPriced:
      "Paid Jev use is not open yet. It opens when Kiji Pantry billing starts.",
    limitReached: (date: string | null) =>
      `Jev reached the spending limit. ${
        date === null
          ? "Jev features pause until the next month."
          : `Jev features pause until ${date}.`
      } A higher limit starts them again.`,
    paidUse: "Paid use",
    paidUseDescription:
      "Jev keeps running above the free use, and the use is billed.",
    price: "Price",
    priceValue: "$0.084 for each million input tokens",
    howYouPay: "How you pay",
    payByInvoice:
      "Stripe sends an invoice each month. The owner sets up payment in Settings › Billing first.",
    payNotStarted: "Through Kiji Pantry billing, which has not started yet.",
    spentThisMonth: "Spent this month",
    spentOf: (spent: string, limit: string) => `${spent} of ${limit}`,
    monthlyLimit: "Monthly spending limit",
    limitHint: (highest: string) =>
      `Enter a spending limit from $0.01 to ${highest}.`,
    limitStop: (highest: string) =>
      `At the limit, Jev stops until the next month. The highest limit is ${highest}.`,
    ownerOnlyPaidUse: "Only the owner can turn on paid use.",
    paidUseInvalid: "Enter a spending limit that your plan allows.",
    paymentSetupRequired: "Set up payment in Settings › Billing first.",
    settingsUnavailable: "Jev settings are unavailable.",
    adminOnlySwitch: "Only an admin can change this switch.",
    keyUnavailable: "Set a TypeSafe key first.",
    sourceUnavailable: "Connect a Gmail mailbox first.",
    changeInvalid:
      "Pantry could not read this change. Reload the page and try again.",
    featuresUnavailable: "Pantry could not reach the Jev settings. Try again.",
    changeFailed: "Pantry could not change this switch. Try again.",
  },
  ja: {
    saving: "保存しています…",
    on: "オン",
    off: "オフ",
    save: "保存",
    saved: "保存しました。",
    retry: "再試行",
    loading: "Jev の設定を読み込んでいます…",
    adminOnlySwitches: "これらのスイッチを変更できるのは管理者だけです。",
    features: {
      mail_classification: {
        title: "メールの分類",
        does: "新しいメールを、メールのルールに沿って分類します。",
      },
      related_cases: {
        title: "関連するケース",
        does: "新しいメールに関連する、未完了のケースを提案します。",
      },
      screen_relevance: {
        title: "画面の関連箇所",
        does: "チャットの質問が指している画面の部分を見つけます。",
      },
    },
    sends: {
      mail_classification: "新しいメールの件名、送信者、本文",
      related_cases: "メールの一部とケースの概要",
      screen_relevance: "ページのタイトルと、表示中のラベル",
    },
    sendsLabel: "送信するデータ",
    modes: {
      metadata_only: "提案",
      shadow: "測定のみ",
      party_context: "返信の文脈",
    },
    mode: "モード",
    chooseMode: "モードを選択",
    noMailbox: "Gmail のメールボックスが接続されていません。",
    mailboxes: "メールボックス",
    mailboxNotOn: "対象外",
    includeMailbox:
      "対象にするには、スイッチをオフにしてから、もう一度オンにしてください。",
    whoPays: "Jev の支払い",
    paidBy: "支払い元",
    kijiKey: "Kiji の TypeSafe キー",
    featureUse: "機能の利用",
    countsTowardAllowance: "ご契約の Jev の月間利用枠に含まれます",
    kijiKeyNotSet:
      "Kiji のキーが設定されていません。キーが設定されるまで、Jev は呼び出されません。",
    freeUsedPaidUse: (date) =>
      `今月の無料利用分を使い切りました。${date}までは、有料利用で Jev の機能を使えます。`,
    freeUsedPause: (date) =>
      `今月の無料利用分を使い切りました。Jev の機能は${date}まで停止します。`,
    ownKey: "自社の TypeSafe キー",
    integrationsTypeSafe: "連携 › TypeSafe",
    ownKeyNotSet:
      "キーが設定されていません。キーを設定するまで、Jev は呼び出されません。",
    freeUseThisMonth: "今月の無料利用",
    freeUse: (used, limit, date) => `${used} / ${limit} · ${date}にリセット`,
    usePrompt: (reached, date) =>
      `今月の Jev の無料利用分を${reached ? "すべて" : "80%"}使いました。${date}にリセットされます。`,
    askOwner: "有料利用をオンにするよう、オーナーに依頼してください。",
    turnOnPaidUse: "有料利用をオンにする",
    notPriced:
      "Jev の有料利用はまだ始まっていません。Kiji Pantry の請求が始まると利用できます。",
    limitReached: (date) =>
      `Jev が上限額に達しました。${
        date === null
          ? "Jev の機能は来月まで停止します。"
          : `Jev の機能は${date}まで停止します。`
      }上限額を上げると再開します。`,
    paidUse: "有料利用",
    paidUseDescription:
      "無料利用分を超えても Jev は動き続け、その分が請求されます。",
    price: "料金",
    priceValue: "入力100万トークンあたり $0.084",
    howYouPay: "支払い方法",
    payByInvoice:
      "Stripe から毎月請求書が届きます。先にオーナーが 設定 › 請求 で支払いを設定してください。",
    payNotStarted:
      "Kiji Pantry の請求で支払います。請求はまだ始まっていません。",
    spentThisMonth: "今月の使用額",
    spentOf: (spent, limit) => `${spent} / ${limit}`,
    monthlyLimit: "月の上限額",
    limitHint: (highest) =>
      `上限額は $0.01 から ${highest} の範囲で入力してください。`,
    limitStop: (highest) =>
      `上限額に達すると、Jev は来月まで停止します。設定できる上限額は最大 ${highest} です。`,
    ownerOnlyPaidUse: "有料利用をオンにできるのはオーナーだけです。",
    paidUseInvalid: "プランで設定できる上限額を入力してください。",
    paymentSetupRequired: "先に 設定 › 請求 で支払いを設定してください。",
    settingsUnavailable: "Jev の設定を表示できません。",
    adminOnlySwitch: "このスイッチを変更できるのは管理者だけです。",
    keyUnavailable: "先に TypeSafe のキーを設定してください。",
    sourceUnavailable: "先に Gmail のメールボックスを接続してください。",
    changeInvalid:
      "Pantry はこの変更を読み取れませんでした。ページを再読み込みして、もう一度お試しください。",
    featuresUnavailable:
      "Pantry は Jev の設定を読み込めませんでした。もう一度お試しください。",
    changeFailed:
      "Pantry はこのスイッチを変更できませんでした。もう一度お試しください。",
  },
});

export type JevMessages = (typeof JEV_MESSAGES)["en"];

/** The state beside a switch: "Saving…" while it changes, else On or Off. */
export function jevSwitchState(
  messages: JevMessages,
  busy: boolean,
  checked: boolean,
): string {
  if (busy) return messages.saving;
  return checked ? messages.on : messages.off;
}
