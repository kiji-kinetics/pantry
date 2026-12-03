import type React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Payments page (Plan 101): the payments that wait for the
 * buyer and the lanes of paid and declined payments. `period` is the words of
 * the period from `periodWords`, in the same language. Amounts and dates come
 * from `Intl` in the Portal's language.
 */
export const PAYMENT_MESSAGES = defineMessages({
  en: {
    page: "Payments",
    loading: "Loading the payments",
    failed: "The payments could not be read.",
    waiting: {
      title: "Waiting for the buyer",
      kind: "Voucher",
      name: "The payments that wait",
      noDeadline: "The deadline shows after the provider's first answer",
      payBy: (deadline: string) => `Pay by ${deadline}`,
    },
    truncated: (period: string) =>
      `The view shows the most recent payments ${period}. There are more.`,
    bought: {
      payment: "Payment",
      item: "Item",
      one: (title: string, quantity: number) =>
        `${title} × ${String(quantity)}`,
      more: (title: string, more: number) => `${title} + ${String(more)} more`,
    },
    reasons: {
      payment_method_required: "the card was refused",
      payment_declined: "the bank declined the card",
      card_declined: "the bank declined the card",
      payment_cancelled: "the payment was cancelled",
      payment_start_refused: "the provider refused to start the payment",
      payment_method_changed: "the buyer chose another way to pay",
      payment_expired: "nobody paid in time",
    },
    otherReason: "the provider gave no other reason",
    lanes: {
      sections: {
        open: "Not recovered",
        recovered: "Recovered",
        paid: "Paid",
      },
      payments: (count: number): React.ReactNode => (
        <>
          <b>{count}</b> {count === 1 ? "payment" : "payments"}
        </>
      ),
      taken: (money: string): React.ReactNode => (
        <>
          <b>{money}</b> paid
        </>
      ),
      notRecovered: (count: number): React.ReactNode => (
        <>
          <b>{count}</b> not recovered
        </>
      ),
      empty: (period: string) => `No payments ${period}`,
      emptyDetail:
        "A card payment shows here when the provider answers it, with each later try by the same buyer.",
      label: "Payments and how declined ones recover",
      cardDeclined: "Card declined",
      cardPaid: "Card paid",
      follows: "Follows",
      then: "Then",
      paid: (money: string) => `Paid ${money}`,
      paidOrder: (money: string, order: string) =>
        `Paid ${money} · order ${order}`,
      declined: (money: string, reason: string | null) =>
        `Declined ${money}${reason === null ? "" : `: ${reason}`}`,
      retry: (bought: string) => `${bought} · retry`,
      paidSuffix: "Paid",
      declinedSuffix: "Declined",
      online: "Online",
      counter: "At the counter",
    },
  },
  ja: {
    page: "決済",
    loading: "決済を読み込み中",
    failed: "決済を読み込めませんでした。",
    waiting: {
      title: "お客様の支払い待ち",
      kind: "払込票",
      name: "支払いを待っている決済",
      noDeadline: "支払い期限は、決済サービスの最初の応答の後に表示されます",
      payBy: (deadline) => `支払い期限 ${deadline}`,
    },
    truncated: (period) =>
      `${period}の最新の決済だけを表示しています。ほかにも決済があります。`,
    bought: {
      payment: "決済",
      item: "商品",
      one: (title, quantity) => `${title} × ${String(quantity)}`,
      more: (title, more) => `${title} ほか${String(more)}点`,
    },
    reasons: {
      payment_method_required: "カードが拒否されました",
      payment_declined: "銀行がカードを拒否しました",
      card_declined: "銀行がカードを拒否しました",
      payment_cancelled: "決済がキャンセルされました",
      payment_start_refused: "決済サービスが決済の開始を拒否しました",
      payment_method_changed: "お客様が別の支払い方法を選びました",
      payment_expired: "期限内に支払われませんでした",
    },
    otherReason: "決済サービスから理由の説明はありません",
    lanes: {
      sections: {
        open: "未回復",
        recovered: "回復済み",
        paid: "支払い済み",
      },
      payments: (count) => (
        <>
          決済 <b>{count}</b>件
        </>
      ),
      taken: (money) => (
        <>
          支払い済み <b>{money}</b>
        </>
      ),
      notRecovered: (count) => (
        <>
          未回復 <b>{count}</b>件
        </>
      ),
      empty: (period) => `${period}の決済はありません`,
      emptyDetail:
        "決済サービスがカード決済に応答すると、ここに表示されます。同じお客様のその後の試行も表示します。",
      label: "決済と、拒否された決済の回復",
      cardDeclined: "カード拒否",
      cardPaid: "カード支払い済み",
      follows: "前の試行",
      then: "次の試行",
      paid: (money) => `支払い済み ${money}`,
      paidOrder: (money, order) => `支払い済み ${money} · 注文 ${order}`,
      declined: (money, reason) =>
        `拒否 ${money}${reason === null ? "" : `: ${reason}`}`,
      retry: (bought) => `${bought} · 再試行`,
      paidSuffix: "支払い済み",
      declinedSuffix: "拒否",
      online: "オンライン",
      counter: "店頭",
    },
  },
});

export type PaymentText = (typeof PAYMENT_MESSAGES)["en"];
