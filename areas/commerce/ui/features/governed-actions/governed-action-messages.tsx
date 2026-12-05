import type React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  webhookPreviousSecretText,
  webhookSecretNotice,
  webhookTopicsText,
} from "@kiji-kinetics/control-api/portal/webhook-change";

/*
 * The text of a governed commerce change (Plan 101): the status band, the
 * trace, the chat card and the facts of each kind of change. The title and
 * the state come from the commerce contract (`commerce.ts`), and the decision
 * labels from `decision-labels.ts`. Dates and amounts come from `Intl` in the
 * Portal's language.
 */

function checkoutsEnglish(count: number): string {
  return count === 1 ? "1 checkout" : `${count} checkouts`;
}

export const GOVERNED_ACTION_MESSAGES = defineMessages({
  en: {
    yes: "Yes",
    no: "No",
    tryAgain: "Try again",
    reason: "Reason",
    offer: "Offer",
    refund: "Refund",
    revision: "revision",
    ownerOrAdmin: "An owner or admin can approve this change.",
    status: {
      authority: (name: string) => `Authority: ${name}`,
      connectedAccount: "Connected commerce account",
      reconcile: "Reconcile approved change",
      retrySlack: "Retry Slack notification",
      decisionGroup: "Action decision",
      receipt: {
        confirmed: (provider: string, at: string) =>
          `Confirmed by ${provider} at ${at}.`,
        refused: (provider: string, at: string) =>
          `Refused by ${provider} at ${at}.`,
        sent: (provider: string, at: string) =>
          `Sent to ${provider} at ${at}. The result is not known.`,
      },
    },
    summary: {
      publish_catalog_listing:
        "Publish the selected catalog listing to its sales channel.",
      update_product_description: "Update the selected product description.",
      cancel_order: "Cancel the selected customer order.",
      attach_tracking:
        "Attach the frozen tracking reference to the selected fulfillment.",
      patch_commerce_list_entry: "Patch the selected commerce-list entry.",
      adjust_offer_price:
        "Change the price of the selected offer, within its allowance.",
      publish_cafe_menu:
        "Publish this menu to the shop's screens and order page.",
      change_menu_price:
        "Change this item's price on every menu, screen and the order page.",
      refundToPayment: "Return this money to the customer's payment.",
      refundRecorded:
        "Record a refund that staff already made in KOMOJU. No money moves.",
      captureRefunded:
        "Record that this payment with no order went back to the buyer in the provider's dashboard.",
      captureOrdered:
        "Record that staff made the order for this payment by hand.",
      change_checkout_payment_routes:
        "Publish and activate a checkout that sends each payment method to this account.",
      change_webhook_subscription: "Change where the shop posts its events.",
      change_storefront_site_origins:
        "Change the sites that may show this storefront's checkout.",
      stock_operation: "Change this stock or purchasing record.",
      install_merchant_plugin:
        "Install a plugin that checks every checkout of the shop.",
    },
    facts: {
      product: "Product",
      variant: "Variant",
      salesChannel: "Sales channel",
      newDescription: "New description",
      noDescription: "No description",
      refundAmount: "Refund amount",
      restockItems: "Restock items",
      notifyCustomer: "Notify customer",
      tracking: "Tracking",
      fulfillment: "Fulfillment",
      shipment: "Shipment",
      batch: "Batch",
      list: "List",
      entry: "Entry",
      entryRevision: "Entry revision",
      listRevision: "List revision",
      addsRecords: "Adds records",
      keepsOn: {
        customer: "Keeps on each customer",
        product: "Keeps on each product",
        variant: "Keeps on each variant",
      },
      maySubmit: "May submit",
      on: "On",
      action: "Action",
      newPrice: "New price",
      offerRevision: "Offer revision",
      allowanceRevision: "Price allowance revision",
    },
    cancellation: {
      provider_managed:
        "Merchant approval status is provider-managed; automatic eligibility is not asserted.",
      commerce_full_refund:
        "Merchant approval is required before this full refund can run.",
      reasons: {
        customer_requested: "Customer requested cancellation",
        fraud_suspected: "Suspected fraud",
        inventory_unavailable: "Inventory unavailable",
      },
      refunds: { none: "No refund", full: "Full refund" },
    },
    preview: {
      checking: "Checking recent checkouts…",
      unavailable: "The check of recent checkouts is unavailable.",
      nothing: "No recent checkouts to check.",
      recent: "Recent checkouts",
      ranOn: (count: number) => `: the rule ran on the last ${count}.`,
      refusesNone: " It refuses none of them.",
      refuses: (count: number) => `Refuses ${checkoutsEnglish(count)}:`,
      failsOn: (count: number) => `Fails on ${checkoutsEnglish(count)}:`,
    },
    trace: {
      label: "Commerce activity",
      recorded: "Proposed change recorded",
      titles: {
        proposed: "Awaiting your approval",
        approval_requested: "Awaiting your approval",
        signed: "Approved · ready to apply",
        executing: "Apply the approved change",
        confirmed: "Change accepted by the commerce system",
        failed: "Change failed",
        rejected: "Change declined",
        expired: "Approval expired",
        indeterminate: "Outcome unknown",
      },
      guidance: {
        proposed:
          "Approval lets Pantry apply this change in the commerce system.",
        approval_requested:
          "Approval lets Pantry apply this change in the commerce system.",
        signed: "This change is approved and ready to run.",
        executing:
          "The approved change is in progress. Await the recorded outcome.",
        confirmed:
          "The commerce system accepted this change. This state does not confirm a separate customer notification.",
        failed:
          "The recorded action failed. Review its details before you propose another change.",
        rejected:
          "The proposal was declined. This approval does not authorize execution.",
        expired:
          "This approval is no longer valid. Review a new proposal before execution.",
        indeterminate:
          "The provider outcome is unknown. Reconciliation checks the existing action and retries only if the provider confirms no effect occurred.",
      },
      providerReceipt: "Provider receipt",
      /** The provider's own status word. */
      receiptStatus: {
        accepted: "accepted",
        settled: "settled",
        failed: "failed",
        indeterminate: "indeterminate",
      },
      provider: "Provider",
      receipt: "Receipt",
      recordedAt: "Recorded",
      jobPending:
        "The provider accepted the job. Its completion is still pending.",
      refundAttempt: (id: string) =>
        `Refund attempt ${id} was recorded. Payment settlement follows the provider’s records.`,
    },
    chat: {
      proposedChange: "Proposed change",
      loading: "Loading the proposed change…",
      cannotRead:
        "Kiji Pantry cannot read this proposed change now, so it cannot be approved yet.",
      decideGroup: "Decide on this change",
      applying: "Applying…",
      live: "The change is live.",
      failed: "The change failed. Check the card for the recorded outcome.",
      notConfirmed:
        "The shop has not confirmed the change yet. Check this card again later.",
      notApprovedAndApplied:
        "The change could not be approved and applied. Try again.",
      signInUnfinished:
        "The sign-in did not finish, so nothing changed. Try again.",
      notApproved: "The change could not be approved. Try again.",
      rejected: "Change rejected. Nothing changed in the shop.",
      notRejected: "The change could not be rejected. Try again.",
      notApplied: "The change could not be applied. Try again.",
    },
    refundCard: {
      inKomoju: "Refund made in KOMOJU",
      wholeOrder: "Refund the whole order",
      shipping: "Shipping",
      komojuRefund: "KOMOJU refund",
      refundedInProvider: "Refunded in the provider's dashboard",
      madeByHand: "Order made by hand",
      providerPayment: "Provider payment",
      note: "Note",
    },
    stock: {
      receive: (amount: string, item: string) => `Receive ${amount} of ${item}`,
      setCounted: (item: string, amount: string) =>
        `Set ${item} to the counted ${amount}`,
      adjust: (increase: boolean, amount: string, item: string) =>
        `${increase ? "Add" : "Remove"} ${amount} of ${item}`,
      make: (amount: string, item: string) => `Make ${amount} of ${item}`,
      advance: (item: string, status: "accepted" | "scheduled") =>
        `Mark the request for ${item} as ${status}`,
      recordPurchase: (item: string) => `Record the purchase of ${item}`,
      location: "Location",
      lot: "Lot",
      expires: "Expires",
      received: "Received",
      whenApproved: "When you approve",
      purchaseRequest: "Purchase request",
      none: "None",
      linked: "Linked",
      recordNow: "Record now",
      notRecorded: "Not recorded",
      type: "Type",
      adjustments: {
        correction: "correction",
        waste: "waste",
        damage: "damage",
      },
      recipe: "Recipe",
      neededBy: "Needed by",
      quantity: "Quantity",
      owner: "Owner",
      expectedDelivery: "Expected delivery",
      notKnown: "Not known",
      notes: "Notes",
    },
    webhook: {
      address: "Address",
      events: "Events",
      oldSecret: "Old secret",
      topics: webhookTopicsText,
      previousSecret: webhookPreviousSecretText,
      secretNotice: webhookSecretNotice,
    },
    sites: {
      heading: (storefront: React.ReactNode): React.ReactNode => (
        <>Sites that may show the checkout of {storefront}</>
      ),
      add: "Add",
      remove: "Remove",
      after: "Sites after",
      onlyKiji: "Only Kiji's own pages",
    },
    menuPrice: {
      was: (price: string) => `Was ${price}`,
      kinds: {
        deal: "Deal on",
        end_deal: "End the deal on",
        price: "New price for",
      },
      before: "Before",
      after: "After",
      showsOn: "Shows on",
      everywhere: "Every menu, screen and the QR order page",
    },
    menu: {
      menu: "Menu",
      added: " (new)",
      removed: "Removed from the live menu",
      optionGroups: "Options that change",
      optionPrices: "Option prices",
      newOption: "new",
    },
    routes: {
      off: "Off",
      heading: (
        profile: React.ReactNode,
        storefront: React.ReactNode,
      ): React.ReactNode => (
        <>
          Payment methods of {profile} on {storefront}
        </>
      ),
    },
  },
  ja: {
    yes: "はい",
    no: "いいえ",
    tryAgain: "再試行",
    reason: "理由",
    offer: "販売条件",
    refund: "返金",
    revision: "リビジョン",
    ownerOrAdmin: "この変更は、オーナーまたは管理者が承認できます。",
    status: {
      authority: (name) => `適用先: ${name}`,
      connectedAccount: "接続した販売アカウント",
      reconcile: "承認済みの変更を照合",
      retrySlack: "Slack への通知を再試行",
      decisionGroup: "変更の判断",
      receipt: {
        confirmed: (provider, at) => `${at}に${provider}が確認しました。`,
        refused: (provider, at) => `${at}に${provider}が拒否しました。`,
        sent: (provider, at) =>
          `${at}に${provider}へ送信しました。結果はまだわかりません。`,
      },
    },
    summary: {
      publish_catalog_listing: "選んだ商品の掲載を、販売チャネルに公開します。",
      update_product_description: "選んだ商品の説明を更新します。",
      cancel_order: "選んだお客様の注文をキャンセルします。",
      attach_tracking: "確定した追跡番号を、選んだお渡しに追加します。",
      patch_commerce_list_entry: "選んだ販売リストの項目を変更します。",
      adjust_offer_price: "選んだ販売条件の価格を、許容範囲の中で変更します。",
      publish_cafe_menu: "このメニューを、お店の画面と注文ページに公開します。",
      change_menu_price:
        "この商品の価格を、すべてのメニュー、画面、注文ページで変更します。",
      refundToPayment: "この金額を、お客様の支払い方法に返金します。",
      refundRecorded:
        "スタッフが KOMOJU ですでに行った返金を記録します。お金は動きません。",
      captureRefunded:
        "注文のないこの決済が、決済サービスの管理画面で購入者に返金されたことを記録します。",
      captureOrdered:
        "スタッフがこの決済の注文を手作業で作ったことを記録します。",
      change_checkout_payment_routes:
        "各支払い方法をこのアカウントで受け付けるチェックアウトを公開し、有効にします。",
      change_webhook_subscription: "お店がイベントを送る先を変更します。",
      change_storefront_site_origins:
        "このストアフロントのチェックアウトを表示できるサイトを変更します。",
      stock_operation: "この在庫または仕入れの記録を変更します。",
      install_merchant_plugin:
        "お店のすべてのチェックアウトを確認するプラグインをインストールします。",
    },
    facts: {
      product: "商品",
      variant: "バリエーション",
      salesChannel: "販売チャネル",
      newDescription: "新しい説明",
      noDescription: "説明なし",
      refundAmount: "返金額",
      restockItems: "在庫に戻す",
      notifyCustomer: "お客様に通知",
      tracking: "追跡番号",
      fulfillment: "お渡し",
      shipment: "発送",
      batch: "バッチ",
      list: "リスト",
      entry: "項目",
      entryRevision: "項目のリビジョン",
      listRevision: "リストのリビジョン",
      addsRecords: "追加する記録",
      keepsOn: {
        customer: "各お客様に保存",
        product: "各商品に保存",
        variant: "各バリエーションに保存",
      },
      maySubmit: "送信できるコマンド",
      on: "実行するイベント:",
      action: "アクション",
      newPrice: "新しい価格",
      offerRevision: "販売条件のリビジョン",
      allowanceRevision: "価格の許容範囲のリビジョン",
    },
    cancellation: {
      provider_managed:
        "承認の状態は決済サービスが管理します。自動で対象になるとは限りません。",
      commerce_full_refund: "この全額返金を行うには、お店の承認が必要です。",
      reasons: {
        customer_requested: "お客様がキャンセルを希望",
        fraud_suspected: "不正の疑い",
        inventory_unavailable: "在庫切れ",
      },
      refunds: { none: "返金なし", full: "全額返金" },
    },
    preview: {
      checking: "最近のチェックアウトを確認しています…",
      unavailable: "最近のチェックアウトを確認できません。",
      nothing: "確認する最近のチェックアウトはありません。",
      recent: "最近のチェックアウト",
      ranOn: (count) => `: 直近の${count}件でルールを実行しました。`,
      refusesNone: "拒否するものはありません。",
      refuses: (count) => `${count}件を拒否:`,
      failsOn: (count) => `${count}件で失敗:`,
    },
    trace: {
      label: "販売のアクティビティ",
      recorded: "変更の提案を記録しました",
      titles: {
        proposed: "承認を待っています",
        approval_requested: "承認を待っています",
        signed: "承認済み · 適用できます",
        executing: "承認した変更を適用",
        confirmed: "販売システムが変更を受け付けました",
        failed: "変更に失敗しました",
        rejected: "変更は却下されました",
        expired: "承認の期限が切れました",
        indeterminate: "結果が不明",
      },
      guidance: {
        proposed: "承認すると、Pantry が販売システムにこの変更を適用します。",
        approval_requested:
          "承認すると、Pantry が販売システムにこの変更を適用します。",
        signed: "この変更は承認済みで、実行できます。",
        executing:
          "承認した変更を実行しています。記録される結果をお待ちください。",
        confirmed:
          "販売システムがこの変更を受け付けました。お客様への通知が送られたかどうかは、この状態ではわかりません。",
        failed:
          "記録した操作は失敗しました。別の変更を提案する前に、詳細を確認してください。",
        rejected: "提案は却下されました。この承認では実行できません。",
        expired:
          "この承認は有効ではなくなりました。実行する前に、新しい提案を確認してください。",
        indeterminate:
          "決済サービスでの結果がわかりません。照合では既存の操作を確認し、決済サービスが何も起きていないと確認した場合にだけ再試行します。",
      },
      providerReceipt: "サービスの受領記録",
      receiptStatus: {
        accepted: "受付済み",
        settled: "完了",
        failed: "失敗",
        indeterminate: "不明",
      },
      provider: "サービス",
      receipt: "受領番号",
      recordedAt: "記録日時",
      jobPending: "サービスが処理を受け付けました。完了はまだです。",
      refundAttempt: (id) =>
        `返金処理 ${id} を記録しました。決済の確定は決済サービスの記録に従います。`,
    },
    chat: {
      proposedChange: "変更の提案",
      loading: "変更の提案を読み込み中…",
      cannotRead:
        "Kiji Pantry は今この変更の提案を読み込めないため、まだ承認できません。",
      decideGroup: "この変更を判断",
      applying: "適用中…",
      live: "変更を反映しました。",
      failed: "変更に失敗しました。カードで記録された結果を確認してください。",
      notConfirmed:
        "お店はまだ変更を確認していません。後でこのカードをもう一度確認してください。",
      notApprovedAndApplied:
        "変更を承認して適用できませんでした。もう一度お試しください。",
      signInUnfinished:
        "サインインが完了しなかったため、何も変更していません。もう一度お試しください。",
      notApproved: "変更を承認できませんでした。もう一度お試しください。",
      rejected: "変更を却下しました。お店では何も変わっていません。",
      notRejected: "変更を却下できませんでした。もう一度お試しください。",
      notApplied: "変更を適用できませんでした。もう一度お試しください。",
    },
    refundCard: {
      inKomoju: "KOMOJU で行った返金",
      wholeOrder: "注文全体を返金",
      shipping: "送料",
      komojuRefund: "KOMOJU の返金",
      refundedInProvider: "決済サービスの管理画面で返金済み",
      madeByHand: "手作業で注文を作成",
      providerPayment: "決済サービスの支払い",
      note: "メモ",
    },
    stock: {
      receive: (amount, item) => `${item}を${amount}入荷`,
      setCounted: (item, amount) => `${item}を数えた数量 ${amount} にする`,
      adjust: (increase, amount, item) =>
        `${item}を${amount}${increase ? "追加" : "削減"}`,
      make: (amount, item) => `${item}を${amount}製造`,
      advance: (item, status) =>
        `${item}の依頼を「${status === "scheduled" ? "計画済み" : "受付済み"}」にする`,
      recordPurchase: (item) => `${item}の購入を記録`,
      location: "場所",
      lot: "ロット",
      expires: "期限",
      received: "入荷日時",
      whenApproved: "承認したとき",
      purchaseRequest: "発注依頼",
      none: "なし",
      linked: "リンク済み",
      recordNow: "現在の記録",
      notRecorded: "記録なし",
      type: "種類",
      adjustments: {
        correction: "修正",
        waste: "廃棄",
        damage: "破損",
      },
      recipe: "レシピ",
      neededBy: "必要日時",
      quantity: "数量",
      owner: "担当者",
      expectedDelivery: "納品予定",
      notKnown: "未定",
      notes: "メモ",
    },
    webhook: {
      address: "送信先",
      events: "イベント",
      oldSecret: "以前のシークレット",
      topics: (topics) =>
        topics.includes("*") ? "すべてのイベント" : topics.join(", "),
      previousSecret: (hours) =>
        hours === 0
          ? "以前のシークレットはすぐに使えなくなります"
          : `以前のシークレットも${hours}時間は署名に使われます`,
      secretNotice: (change) =>
        webhookSecretNotice(change) === null
          ? null
          : "承認後、オーナーまたは管理者が「Webhook」を開き、新しいシークレットを一度だけ表示します。",
    },
    sites: {
      heading: (storefront) => (
        <>{storefront} のチェックアウトを表示できるサイト</>
      ),
      add: "追加",
      remove: "削除",
      after: "変更後のサイト",
      onlyKiji: "Kiji のページのみ",
    },
    menuPrice: {
      was: (price) => `通常価格 ${price}`,
      kinds: {
        deal: "セール",
        end_deal: "セールを終了",
        price: "新しい価格",
      },
      before: "変更前",
      after: "変更後",
      showsOn: "表示する場所",
      everywhere: "すべてのメニュー、画面、QR注文ページ",
    },
    menu: {
      menu: "メニュー",
      added: "（新規）",
      removed: "公開中のメニューから削除",
      optionGroups: "変更されるオプション",
      optionPrices: "オプションの価格",
      newOption: "新規",
    },
    routes: {
      off: "オフ",
      heading: (profile, storefront) => (
        <>
          {storefront} の {profile} の支払い方法
        </>
      ),
    },
  },
});

export type GovernedActionText = (typeof GOVERNED_ACTION_MESSAGES)["en"];
