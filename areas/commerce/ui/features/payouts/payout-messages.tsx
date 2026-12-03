import type React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the payouts (Plan 101): the supplier payouts of the Suppliers
 * page and the bank payouts of the Payouts page. `period` is the words of the
 * period from `periodWords`, in the same language. Amounts and dates come from
 * `Intl` in the Portal's language; a provider and a bank keep their names.
 */
export const PAYOUT_MESSAGES = defineMessages({
  en: {
    loading: "Loading the payouts",
    truncated: (period: string) =>
      `The view shows the most recent payouts ${period}. There are more.`,
    notPaid: "Not paid",
    onItsWay: "On its way",
    downloadAudit: "Download audit",
    payable: (id: string) => `payable ${id}`,
    supplier: {
      views: { queue: "Outstanding", timeline: "Timeline" },
      loading: "Loading payouts…",
      retry: "Retry payouts",
      unavailable: "Payouts are unavailable.",
      hidden:
        "Supplier payouts are hidden. Your role is not allowed to read them.",
      allowReads: "Allow payout reads",
      showAs: "Show payouts as",
      noneOutstanding: "No outstanding supplier payouts.",
      heading: "Supplier payouts",
      conflicts: (count: number) =>
        `${count} ${count === 1 ? "evidence conflict" : "evidence conflicts"}`,
      waitingOnSomeone: (count: number) => `${count} waiting on someone`,
      notApproved: "Not approved",
      exceptionsTitle: "Evidence conflicts",
      exceptionsDetail:
        "These provider records contradict stored payout evidence. The payable stays blocked while they are investigated.",
      providerEvent: (id: string) => `Provider event ${id}`,
      states: {
        approval_pending: "Needs approval",
        approved: "Ready to send",
        submitting: "Sending",
        provider_action_required: "Bank action needed",
        provider_pending: "With the provider",
        settled: "Sent",
        return_pending: "Being returned",
        returned: "Returned",
        reversal_pending: "Being reversed",
        reversed: "Reversed",
        failed: "Refused",
        indeterminate: "Unknown",
        cancelled: "Cancelled",
      },
      lanes: {
        needsPerson: "Needs a person",
        sent: "Sent",
        proposed: "Proposed",
        outcomeUnknown: "Outcome not known yet",
        sentConfirmed: "Sent and confirmed",
        endedUnpaid: "Ended unpaid",
        sentCount: (count: number): React.ReactNode => (
          <>
            <b>{count}</b> sent
          </>
        ),
        paid: (money: string): React.ReactNode => (
          <>
            <b>{money}</b> paid
          </>
        ),
        waiting: (count: number): React.ReactNode => (
          <>
            <b>{count}</b> {count === 1 ? "waits" : "wait"} for a person
          </>
        ),
        failed: "The payout timeline could not be read.",
        empty: (period: string) => `No supplier payouts ${period}`,
        emptyDetail: "A payout shows here from the time that it is proposed.",
        label: "Supplier payouts from proposal to their last change",
        personActs: "A person acts",
      },
      permission: {
        read: "Read supplier payouts",
        roles: { owner: "Owner role", admin: "Admin role" },
        title: (role: string) => `Allow the ${role} to read supplier payouts?`,
        subtitle: (role: "owner" | "admin", workspace: string) =>
          `Every ${role} will see what ${workspace} pays its suppliers, here and in direct messages with Sous Chef in Slack.`,
        listHeading: "This will:",
        description: (role: string) =>
          `Turn on payout reads and grant them to the ${role}. A Slack channel still needs its own grant.`,
        allow: "Allow",
        notNow: "Not now",
        footnote: "You can take this away on the Access page.",
        roleMissing:
          "Your role is not available in Access settings. Refresh and try again.",
      },
    },
    bank: {
      page: "Payouts",
      failed: "The payouts could not be read.",
      inTheBank: "In the bank",
      arrived: (day: string) => `arrived ${day}`,
      due: (day: string) => `due ${day}`,
      failedSuffix: "failed",
      cancelledSuffix: "cancelled",
      notAccepted: "The bank did not accept this payout.",
      cancelled: "This payout was cancelled before it left.",
      tookBack: (provider: string) =>
        `${provider} took this money back from the bank account.`,
      noSales: (provider: string) =>
        `${provider} does not list the sales of this payout.`,
      firstSale: "First sale",
      lastSale: "Last sale",
      sentIt: (provider: string) => `${provider} sent it`,
      dueAtBank: "Due at the bank",
      meta: (provider: string, id: string) => `${provider} payout · ${id}`,
      connect: (provider: string) =>
        `Connect ${provider} again in Integrations`,
      noAnswer: (provider: string) =>
        `${provider} did not answer. This view shows the payouts that Kiji Pantry read last.`,
      needsPermission: (
        provider: string,
        connect: React.ReactNode,
      ): React.ReactNode => (
        <>
          {provider} does not let Kiji Pantry read payouts yet. {connect} and
          accept the new permission.
        </>
      ),
      refreshFailed: (
        provider: string,
        connect: React.ReactNode,
      ): React.ReactNode => (
        <>
          {provider} did not renew the Kiji Pantry sign-in. {connect} to read
          payouts.
        </>
      ),
      revoked: (
        provider: string,
        connect: React.ReactNode,
      ): React.ReactNode => (
        <>
          Kiji Pantry was removed from your {provider} account. {connect} to
          read payouts.
        </>
      ),
      inTheBankTotal: (money: string): React.ReactNode => (
        <>
          <b>{money}</b> in the bank
        </>
      ),
      onItsWayTotal: (money: string): React.ReactNode => (
        <>
          <b>{money}</b> on its way
        </>
      ),
      count: (count: number): React.ReactNode => (
        <>
          <b>{count}</b> {count === 1 ? "payout" : "payouts"}
        </>
      ),
      noProvider: "No card provider is connected",
      noProviderDetail:
        "Connect Stripe or Square to see when your card sales reach the bank.",
      openIntegrations: "Open Integrations",
      empty: (period: string) => `No payouts ${period}`,
      emptyDetail:
        "A payout shows here from the day that your provider sends it.",
      label: "Bank payouts from their first sale to their day at the bank",
    },
  },
  ja: {
    loading: "入金を読み込み中",
    truncated: (period) =>
      `${period}の最新の入金だけを表示しています。ほかにも入金があります。`,
    notPaid: "未払い",
    onItsWay: "入金予定",
    downloadAudit: "監査記録をダウンロード",
    payable: (id) => `支払い対象 ${id}`,
    supplier: {
      views: { queue: "未完了", timeline: "タイムライン" },
      loading: "支払いを読み込み中…",
      retry: "支払いを再読み込み",
      unavailable: "支払いを読み込めません。",
      hidden:
        "仕入れ先への支払いは非表示です。あなたの役割には表示する権限がありません。",
      allowReads: "支払いの表示を許可",
      showAs: "支払いの表示方法",
      noneOutstanding: "未完了の仕入れ先への支払いはありません。",
      heading: "仕入れ先への支払い",
      conflicts: (count) => `記録の食い違い ${count}件`,
      waitingOnSomeone: (count) => `対応待ち ${count}件`,
      notApproved: "未承認",
      exceptionsTitle: "記録の食い違い",
      exceptionsDetail:
        "これらのサービスの記録は、保存している支払いの記録と食い違っています。調査が終わるまで、支払い対象は止めたままにします。",
      providerEvent: (id) => `サービスのイベント ${id}`,
      states: {
        approval_pending: "承認待ち",
        approved: "送金待ち",
        submitting: "送金中",
        provider_action_required: "銀行での対応が必要",
        provider_pending: "サービスで処理中",
        settled: "送金済み",
        return_pending: "返却中",
        returned: "返却済み",
        reversal_pending: "取り消し中",
        reversed: "取り消し済み",
        failed: "拒否",
        indeterminate: "不明",
        cancelled: "キャンセル済み",
      },
      lanes: {
        needsPerson: "対応が必要",
        sent: "送金済み",
        proposed: "提案",
        outcomeUnknown: "結果はまだわかりません",
        sentConfirmed: "送金して確認済み",
        endedUnpaid: "未払いで終了",
        sentCount: (count) => (
          <>
            送金済み <b>{count}</b>件
          </>
        ),
        paid: (money) => (
          <>
            支払い済み <b>{money}</b>
          </>
        ),
        waiting: (count) => (
          <>
            対応待ち <b>{count}</b>件
          </>
        ),
        failed: "支払いのタイムラインを読み込めませんでした。",
        empty: (period) => `${period}の仕入れ先への支払いはありません`,
        emptyDetail: "支払いは、提案された時点からここに表示されます。",
        label: "仕入れ先への支払い（提案から最後の変更まで）",
        personActs: "人の対応",
      },
      permission: {
        read: "仕入れ先への支払いを表示",
        roles: { owner: "オーナーの役割", admin: "管理者の役割" },
        title: (role) => `${role}に仕入れ先への支払いの表示を許可しますか？`,
        subtitle: (role, workspace) =>
          `すべての${role === "owner" ? "オーナー" : "管理者"}が、${workspace} が仕入れ先に支払う金額を確認できます。この画面と、Slack での Sous Chef とのダイレクトメッセージで表示されます。`,
        listHeading: "実行する内容:",
        description: (role) =>
          `支払いの表示を有効にし、${role}に許可します。Slack のチャンネルには別の許可が必要です。`,
        allow: "許可",
        notNow: "後で",
        footnote: "この許可は「アクセス」ページで取り消せます。",
        roleMissing:
          "あなたの役割がアクセスの設定にありません。更新して、もう一度お試しください。",
      },
    },
    bank: {
      page: "入金",
      failed: "入金を読み込めませんでした。",
      inTheBank: "入金済み",
      arrived: (day) => `${day}入金済み`,
      due: (day) => `${day}入金予定`,
      failedSuffix: "失敗",
      cancelledSuffix: "キャンセル",
      notAccepted: "銀行がこの入金を受け付けませんでした。",
      cancelled: "この入金は送金前にキャンセルされました。",
      tookBack: (provider) =>
        `${provider}がこの金額を銀行口座から引き戻しました。`,
      noSales: (provider) => `${provider}はこの入金の売上を示していません。`,
      firstSale: "最初の売上",
      lastSale: "最後の売上",
      sentIt: (provider) => `${provider}が送金`,
      dueAtBank: "銀行に入金予定",
      meta: (provider, id) => `${provider}の入金 · ${id}`,
      connect: (provider) => `連携で${provider}を再接続`,
      noAnswer: (provider) =>
        `${provider}から応答がありません。Kiji Pantry が最後に読み取った入金を表示しています。`,
      needsPermission: (provider, connect) => (
        <>
          {provider}では、まだ Kiji Pantry が入金を読み取れません。{connect}
          して、新しい権限を承認してください。
        </>
      ),
      refreshFailed: (provider, connect) => (
        <>
          {provider}が Kiji Pantry
          のサインインを更新しませんでした。入金を読み取るには、
          {connect}してください。
        </>
      ),
      revoked: (provider, connect) => (
        <>
          Kiji Pantry は{provider}
          アカウントから削除されました。入金を読み取るには、
          {connect}してください。
        </>
      ),
      inTheBankTotal: (money) => (
        <>
          入金済み <b>{money}</b>
        </>
      ),
      onItsWayTotal: (money) => (
        <>
          入金予定 <b>{money}</b>
        </>
      ),
      count: (count) => (
        <>
          入金 <b>{count}</b>件
        </>
      ),
      noProvider: "カード決済サービスが接続されていません",
      noProviderDetail:
        "Stripe または Square を接続すると、カード売上が銀行に入金される日を確認できます。",
      openIntegrations: "連携を開く",
      empty: (period) => `${period}の入金はありません`,
      emptyDetail: "入金は、決済サービスが送金した日からここに表示されます。",
      label: "銀行への入金（最初の売上から銀行への入金日まで）",
    },
  },
});

export type PayoutText = (typeof PAYOUT_MESSAGES)["en"];
