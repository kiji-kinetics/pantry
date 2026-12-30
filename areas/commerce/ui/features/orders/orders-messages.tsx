import type React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Orders page (Plan 101): the views, the timeline, Needs
 * review, and on an order's page its payments, the refund record and the
 * cancellation. Dates and amounts come from `Intl` in the Portal's language.
 */

export const ORDERS_MESSAGES = defineMessages({
  en: {
    showAs: "Show orders as",
    views: { list: "List", timeline: "Timeline", review: "Needs review" },
    sentForApproval: "Sent for approval. An owner or admin approves it.",
    sendForApproval: "Send for approval",
    sending: "Sending…",
    notSent:
      "This could not be sent for approval. Read the page again and try again.",
    open: "Open",
    order: "Order",
    payment: "Payment",
    reason: "Reason",
    refund: "Refund",
    fullRefund: "Full refund",
    restockItems: "Restock items",
    recordKomojuRefund: "Record a refund made in KOMOJU",
    timeline: {
      sections: {
        late: "Late",
        preparing: "Preparing",
        ready: "Ready",
        finished: "Finished",
        cancelled: "Cancelled",
      },
      item: "Item",
      oneLine: (title: string, quantity: string) => `${title} × ${quantity}`,
      moreLines: (title: string, more: string) => `${title} + ${more} more`,
      placed: "Placed",
      promisedBy: "Promised by",
      stillPreparing: "Still preparing",
      readyForBuyer: "Ready for the buyer",
      handedOver: "Handed over",
      late: (duration: string) => `${duration} late`,
      /** Where each order was sold, and its letter in a lane. */
      channels: {
        counter: "At the counter",
        online: "Online",
        marketplace: "Marketplace",
        agent: "Agent",
      },
      channelLetters: {
        counter: "C",
        online: "O",
        marketplace: "M",
        agent: "A",
      },
      lateNote:
        "A hand-over time can include the time that the buyer took to come.",
      openOrder: "Open order",
      orders: (count: number): React.ReactNode => (
        <>
          <b>{count}</b> {count === 1 ? "order" : "orders"}
        </>
      ),
      lateCount: (count: number): React.ReactNode => (
        <>
          <b>{count}</b> late
        </>
      ),
      average: (duration: string): React.ReactNode => (
        <>
          <b>{duration}</b> on average
        </>
      ),
      truncated: (period: string) =>
        `The view shows the most recent orders ${period}. There are more.`,
      empty: (period: string) => `No orders ${period}`,
      emptyDetail: "An order shows here from the time it is placed.",
      label: "How long each order took, with late orders first",
      loading: "Loading the order times",
      failed: "The order times could not be read.",
    },
    review: {
      empty:
        "Nothing needs review. A payment that placed no order, or a buyer's dispute, shows here.",
      paymentKind: "Payment",
      payments: "The payments with no order",
      disputeKind: "Dispute",
      disputes: "The disputes",
      providerPayment: "Provider payment",
      ownerResolves: "An owner or admin resolves it",
      resolve: "Resolve",
      paidAfterCheckout: "Paid after the checkout ended",
      paidButRefused: "Paid, but the order was refused",
      refundWithNoAnswer: "Refund with no answer for a day",
      dispute: (reason: string) => `Buyer disputes a payment: ${reason}`,
      evidenceDue: (date: string) => `Evidence due ${date}`,
      providerReviews: "The provider reviews it",
    },
    resolution: {
      title: "Resolve a payment with no order",
      intro:
        "Refund the buyer or make the order in the provider's dashboard or on the Register first. Then record what you did. An owner or admin approves the record.",
      refundTitle: "Record a refund with no answer",
      refundIntro:
        "Pantry sent this refund and got no answer, so it does not send it again. Look for the refund in the provider's dashboard, and make it there if it is missing. Then record it here. An owner or admin approves the record.",
      refund: "Refund",
      whatStaffDid: "What staff did",
      choices: {
        refunded: "Refunded in the provider's dashboard",
        placed_by_hand: "Order made by hand",
      },
      note: "Note (optional)",
    },
    providerRefund: {
      intro:
        "KOMOJU refunds a konbini, bank transfer or Pay-easy payment only in its own dashboard. Make the refund there first, then record it here. No money moves. An owner or admin approves the record.",
      amount: (most: string) => `Amount refunded (at most ${most})`,
      refundId: "KOMOJU refund ID",
      defaultReason: "Refunded in KOMOJU",
    },
    /** The products of an order on its page. */
    products: {
      title: "Products",
      reading: "Reading the products…",
      notRead: "The products of this order could not be read.",
    },
    slip: {
      title: "Packing slip",
      backToOrder: "Back to the order",
      print: "Print",
      printCard: "Print card",
      reading: "Reading the packing slip…",
      notRead: "The packing slip could not be read.",
      notFound: "This order is no longer available.",
      tryAgain: "Try again",
      order: "Order number",
      pickupCode: "Pickup code",
      placed: "Order date",
      delivery: "Delivery date",
      deliveryAnyDay: "No date asked",
      deliveryWithSlot: (date: string, hours: string) => `${date}, ${hours}`,
      shipOn: "Ship on",
      pickup: "Pickup",
      item: "Item",
      quantity: "Qty",
      unitPrice: "Unit price",
      amount: "Amount",
      subtotal: "Subtotal",
      discount: "Discount",
      shipping: "Shipping",
      tax: "Tax",
      taxIncluded: "Tax (included)",
      total: "Total",
      lines: "What is in the box",
      giftInstructions: "Gift instructions",
      giftNoPrices: "This order is a gift. The slip shows no prices.",
      cardPreview: "Card",
      cardNote: "The card prints at 100 × 148 mm, the size of a postcard.",
    },
    payments: {
      notRead: "The payment could not be read.",
      paidWith: "Paid with",
      inPerson: "In person",
      amount: "Amount",
      state: "State",
      refunded: "Refunded",
      komojuRefund: "KOMOJU refund",
      states: {
        captured: "Paid",
        partially_refunded: "Partly refunded",
        refunded: "Refunded",
        authorized: "Authorized, not taken yet",
        pending: "Waiting",
        failed: "Failed",
      },
    },
    cancellation: {
      cancelOrder: "Cancel order",
      proposalReady: "Cancellation proposal ready for review.",
      intro:
        "This asks an owner or admin to approve the cancellation. Nothing changes at the connected store until they do.",
      inventory: "Inventory",
      customerNotification: "Customer notification",
      managedOutside: "Managed outside this cancellation",
      notifyCustomer: "Notify customer",
      internalNote: "Internal note (optional)",
      keepOrder: "Keep order",
      creating: "Creating proposal…",
      review: "Review cancellation",
      grantScope: "for this order only",
      sent: "Cancellation sent for approval.",
      needsPermission:
        "Sending this cancellation for approval needs a permission that was not allowed.",
      notSent:
        "The cancellation could not be sent for approval. Refresh the order and try again.",
      refused: {
        commerce_action_order_handed_over:
          "This order is already handed over, so it cannot be cancelled. Refund it instead.",
        commerce_action_order_cancelled: "This order is already cancelled.",
        commerce_action_order_has_prepared_lines:
          "An item of this order is already made, so the order cannot be cancelled. Refund it first, then cancel it to close the pickup.",
        commerce_action_order_refund_incomplete:
          "A refund of this order is not complete. Refund the rest or wait for the refund, then cancel the order.",
      },
      refundRest:
        "All of the money that the customer has not got back. An order that is refunded already gets no second refund.",
      reasons: {
        customer_requested: "Customer requested",
        fraud_suspected: "Fraud suspected",
        inventory_unavailable: "Inventory unavailable",
      },
      noRefund: "No refund",
    },
  },
  ja: {
    showAs: "注文の表示方法",
    views: { list: "一覧", timeline: "タイムライン", review: "要確認" },
    sentForApproval: "承認を依頼しました。オーナーまたは管理者が承認します。",
    sendForApproval: "承認を依頼",
    sending: "送信中…",
    notSent:
      "承認を依頼できませんでした。ページを読み込み直して、もう一度お試しください。",
    open: "開く",
    order: "注文",
    payment: "決済",
    reason: "理由",
    refund: "返金",
    fullRefund: "全額返金",
    restockItems: "在庫に戻す",
    recordKomojuRefund: "KOMOJUで行った返金を記録",
    timeline: {
      sections: {
        late: "遅延",
        preparing: "準備中",
        ready: "準備完了",
        finished: "お渡し済み",
        cancelled: "キャンセル済み",
      },
      item: "商品",
      oneLine: (title, quantity) => `${title} × ${quantity}`,
      moreLines: (title, more) => `${title} 他${more}点`,
      placed: "注文",
      promisedBy: "お渡し予定",
      stillPreparing: "準備中",
      readyForBuyer: "お渡し準備完了",
      handedOver: "お渡し",
      late: (duration) => `${duration}の遅れ`,
      channels: {
        counter: "店頭",
        online: "オンライン",
        marketplace: "モール",
        agent: "エージェント",
      },
      channelLetters: {
        counter: "店",
        online: "オ",
        marketplace: "モ",
        agent: "エ",
      },
      lateNote:
        "お渡しの時間には、お客様が来店するまでの時間が含まれることがあります。",
      openOrder: "注文を開く",
      orders: (count) => (
        <>
          <b>{count}</b>件の注文
        </>
      ),
      lateCount: (count) => (
        <>
          <b>{count}</b>件が遅延
        </>
      ),
      average: (duration) => (
        <>
          平均 <b>{duration}</b>
        </>
      ),
      truncated: (period) =>
        `${period}の最新の注文だけを表示しています。ほかにも注文があります。`,
      empty: (period) => `${period}の注文はありません`,
      emptyDetail: "注文は、受け付けた時点からここに表示されます。",
      label: "各注文にかかった時間（遅れた注文が先頭）",
      loading: "注文の時間を読み込み中",
      failed: "注文の時間を読み込めませんでした。",
    },
    review: {
      empty:
        "確認が必要なものはありません。注文にならなかった決済や、お客様の異議申し立てがここに表示されます。",
      paymentKind: "決済",
      payments: "注文のない決済",
      disputeKind: "異議",
      disputes: "異議申し立て",
      providerPayment: "決済サービスの決済ID",
      ownerResolves: "オーナーまたは管理者が対応します",
      resolve: "対応する",
      paidAfterCheckout: "チェックアウトの終了後に支払い",
      paidButRefused: "支払い済みですが、注文は受け付けられませんでした",
      refundWithNoAnswer: "1日以上応答のない返金",
      dispute: (reason) => `お客様が決済に異議を申し立てました: ${reason}`,
      evidenceDue: (date) => `証拠の提出期限 ${date}`,
      providerReviews: "決済サービスが審査中です",
    },
    resolution: {
      title: "注文のない決済に対応する",
      intro:
        "先に、決済サービスの管理画面でお客様に返金するか、管理画面かレジで注文を作成してください。その後、対応した内容を記録します。記録はオーナーまたは管理者が承認します。",
      refundTitle: "応答のない返金を記録する",
      refundIntro:
        "Pantryはこの返金を送信しましたが応答がなかったため、再送信しません。決済サービスの管理画面で返金を確認し、なければそこで返金してください。その後、ここで記録します。記録はオーナーまたは管理者が承認します。",
      refund: "返金",
      whatStaffDid: "スタッフの対応",
      choices: {
        refunded: "決済サービスの管理画面で返金済み",
        placed_by_hand: "注文を手作業で作成済み",
      },
      note: "メモ（任意）",
    },
    providerRefund: {
      intro:
        "KOMOJUでは、コンビニ・銀行振込・ペイジーの決済はKOMOJUの管理画面でしか返金できません。先にそこで返金してから、ここで記録してください。この記録でお金は動きません。記録はオーナーまたは管理者が承認します。",
      amount: (most) => `返金額（上限 ${most}）`,
      refundId: "KOMOJUの返金ID",
      defaultReason: "KOMOJUで返金済み",
    },
    products: {
      title: "商品",
      reading: "商品を読み込み中…",
      notRead: "この注文の商品を読み込めませんでした。",
    },
    slip: {
      title: "納品書",
      backToOrder: "注文に戻る",
      print: "印刷",
      printCard: "カードを印刷",
      reading: "納品書を読み込み中…",
      notRead: "納品書を読み込めませんでした。",
      notFound: "この注文は利用できなくなりました。",
      tryAgain: "もう一度試す",
      order: "注文番号",
      pickupCode: "受け取り番号",
      placed: "注文日",
      delivery: "お届け日",
      deliveryAnyDay: "指定なし",
      deliveryWithSlot: (date, hours) => `${date} ${hours}時`,
      shipOn: "発送日",
      pickup: "受け取り",
      item: "商品",
      quantity: "数量",
      unitPrice: "単価",
      amount: "金額",
      subtotal: "小計",
      discount: "割引",
      shipping: "送料",
      tax: "消費税",
      taxIncluded: "消費税（内税）",
      total: "合計",
      lines: "箱に入れる商品",
      giftInstructions: "ギフトの指示",
      giftNoPrices: "この注文はギフトです。納品書に金額は表示されません。",
      cardPreview: "カード",
      cardNote: "カードは100 × 148 mm（はがきサイズ）で印刷されます。",
    },
    payments: {
      notRead: "決済を読み込めませんでした。",
      paidWith: "支払い方法",
      inPerson: "店頭",
      amount: "金額",
      state: "状態",
      refunded: "返金額",
      komojuRefund: "KOMOJUの返金",
      states: {
        captured: "支払い済み",
        partially_refunded: "一部返金済み",
        refunded: "返金済み",
        authorized: "与信済み（未確定）",
        pending: "処理待ち",
        failed: "失敗",
      },
    },
    cancellation: {
      cancelOrder: "注文をキャンセル",
      proposalReady: "キャンセルの提案を作成しました。確認を待っています。",
      intro:
        "オーナーまたは管理者にキャンセルの承認を依頼します。承認されるまで、接続先のストアでは何も変わりません。",
      inventory: "在庫",
      customerNotification: "お客様への通知",
      managedOutside: "このキャンセルとは別に対応",
      notifyCustomer: "お客様に通知",
      internalNote: "社内メモ（任意）",
      keepOrder: "注文を残す",
      creating: "提案を作成中…",
      review: "キャンセルを確認",
      grantScope: "この注文に限り",
      sent: "キャンセルの承認を依頼しました。",
      needsPermission:
        "このキャンセルの承認を依頼するには、許可されていない権限が必要です。",
      notSent:
        "キャンセルの承認を依頼できませんでした。注文を読み込み直して、もう一度お試しください。",
      refused: {
        commerce_action_order_handed_over:
          "この注文はすでにお渡し済みのため、キャンセルできません。返金で対応してください。",
        commerce_action_order_cancelled: "この注文はすでにキャンセル済みです。",
        commerce_action_order_has_prepared_lines:
          "この注文の商品はすでに作られているため、キャンセルできません。先に返金し、その後キャンセルして受け取り待ちを閉じてください。",
        commerce_action_order_refund_incomplete:
          "この注文の返金が完了していません。残りを返金するか、返金の完了を待ってからキャンセルしてください。",
      },
      refundRest:
        "お客様にまだ返金していない全額。返金済みの注文は、二重に返金されません。",
      reasons: {
        customer_requested: "お客様の希望",
        fraud_suspected: "不正の疑い",
        inventory_unavailable: "在庫切れ",
      },
      noRefund: "返金なし",
    },
  },
});

export type OrdersText = (typeof ORDERS_MESSAGES)["en"];
