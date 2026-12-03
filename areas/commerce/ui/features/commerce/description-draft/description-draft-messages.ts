import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the shared description draft of a product (Plan 101): the
 * section, the editor, its review, the Slack thread and the reasons that a
 * draft stops syncing. The draft itself and the product's text stay as
 * people wrote them.
 */
export const DESCRIPTION_DRAFT_MESSAGES = defineMessages({
  en: {
    title: "Description draft",
    edit: "Edit description draft",
    loadingEditor: "Loading shared editor…",
    sourceUnavailable:
      "The product’s source is unavailable. Keep this page open to copy any unsynced draft text.",
    slackDescription:
      "Owners and admins can connect one Slack thread to this draft. Its conversation and product-catalogue context may contribute to draft text visible to every portal collaborator. Other threads and sources stay restricted.",
    refreshSource: "Refresh the product’s source before opening its draft.",
    loadFailed: "Unable to load the current product description. Try again.",
    currentProduct: "Current product",
    productDescription: "Product description",
    loadingDescription: "Loading current description…",
    noDescriptionYet: "This product does not have a description yet.",
    referenceNote: "Draft edits do not change this product description.",
    slack: {
      loading: "Loading Slack authoring…",
      label: "Slack authoring",
      connected: "Connected Slack thread",
      connect: "Connect a Slack thread",
      change: "Change the Slack thread",
      link: "Slack thread link",
      connectAndShare: "Connect and share with collaborators",
      disconnect: "Disconnect thread",
      needsAdmin:
        "Slack authoring setup requires an owner or admin. Refresh to retry.",
      paste:
        "Paste the link to a Slack thread where Sous Chef has already replied.",
      notSaved:
        "Could not save. Use a thread from this workspace’s connected Slack channel, and sign in as an owner or admin.",
    },
    editor: {
      shared: "Shared description",
      syncHelp: "Changes sync automatically while this page is open.",
      agentAction: "Edit description",
      characters: (count: string, limit: string) =>
        `${count} / ${limit} characters`,
      changedAfterStart:
        "The product description changed after this draft started. This shared draft is preserved.",
      viewOnly:
        "You can view this draft. To change it, ask an owner or admin to give you an editing role.",
      sendForApproval: "Send for approval",
      grantScope: "for this product only",
      permissionRefused:
        "Send for approval needs a permission that was not allowed. The shared draft is preserved.",
      beforeChange: "Before it changes",
      reviewTitle: "Review the shared draft",
      reviewDraft: "Review draft",
      reviewLater:
        "Review becomes available after the draft is synced and the current product is loaded.",
      reviewedDraft: "Reviewed draft",
      frozen: (revision: number) => `Frozen at product revision ${revision}.`,
      changedAfterReview:
        "The shared draft changed after this review. Send the frozen version, or review again.",
      proposed:
        "Proposal ready for approval. The shared draft stays open for further edits.",
      reviewAgain: "Review current text again",
      sending: "Sending…",
      ownersOnly:
        "Approval is available to owners and admins on this workspace.",
      noDescription: "No description",
      submissionFailed:
        "Approval submission failed. Your shared draft is preserved, and the current product is unchanged. Review the latest product before retrying.",
      leaveTitle: "Leave this product?",
      leaveUnsynced:
        "Some edits have not been confirmed by the server. If you leave now, unsynced text may be lost.",
      leaveSynced:
        "All edits are now synced. You can leave this product safely.",
      keepEditing: "Keep editing",
      leaveNow: "Leave without waiting",
      leave: "Leave product",
      synced: "Synced",
      syncing: "Syncing…",
      reconnecting: "Reconnecting… Unsynced edits are held only on this page.",
      stopped: "Sync stopped",
      agentEdits: (name: string) => `${name} edits description`,
    },
    failures: {
      accessEnded:
        "Editing access has ended. Copy any unsynced text before leaving this page.",
      tooLong:
        "The shared description exceeds 10,000 characters. Copy your text before reopening the accepted draft.",
      limit:
        "This draft has reached its collaboration limit. Your text remains available to copy.",
      sourceUnverified:
        "The product’s source cannot be verified. Copy any unsynced text, then refresh the product.",
      roomFull:
        "This draft already has 20 connected sessions. Try again after a session closes.",
      storage:
        "The draft could not sync. Copy any unsynced text before reloading or checking your sign-in.",
      invalid:
        "This draft could not be synchronized safely. Copy any unsynced text before reopening it.",
    },
  },
  ja: {
    title: "説明文の下書き",
    edit: "説明文の下書きを編集",
    loadingEditor: "共有エディターを読み込み中…",
    sourceUnavailable:
      "商品の元データを利用できません。同期していない下書きをコピーできるよう、このページを開いたままにしてください。",
    slackDescription:
      "オーナーと管理者は、この下書きに Slack スレッドを1つ接続できます。その会話と商品カタログの内容が、Portal の共同編集者全員が見る下書きに使われることがあります。ほかのスレッドや情報源は制限されたままです。",
    refreshSource: "下書きを開く前に、商品の元データを更新してください。",
    loadFailed:
      "現在の商品説明を読み込めませんでした。もう一度お試しください。",
    currentProduct: "現在の商品",
    productDescription: "商品の説明",
    loadingDescription: "現在の説明を読み込み中…",
    noDescriptionYet: "この商品にはまだ説明がありません。",
    referenceNote: "下書きを編集しても、この商品の説明は変わりません。",
    slack: {
      loading: "Slack での作成を読み込み中…",
      label: "Slack での作成",
      connected: "接続した Slack スレッド",
      connect: "Slack スレッドを接続",
      change: "Slack スレッドを変更",
      link: "Slack スレッドのリンク",
      connectAndShare: "接続して共同編集者と共有",
      disconnect: "スレッドの接続を解除",
      needsAdmin:
        "Slack での作成の設定には、オーナーまたは管理者の権限が必要です。再読み込みして再試行してください。",
      paste:
        "Sous Chef がすでに返信した Slack スレッドのリンクを貼り付けてください。",
      notSaved:
        "保存できませんでした。このワークスペースに接続した Slack チャンネルのスレッドを使い、オーナーまたは管理者としてサインインしてください。",
    },
    editor: {
      shared: "共有の説明文",
      syncHelp: "このページを開いている間、変更は自動で同期されます。",
      agentAction: "説明文を編集",
      characters: (count, limit) => `${count} / ${limit}文字`,
      changedAfterStart:
        "この下書きを始めた後に、商品の説明が変更されました。共有の下書きはそのまま残っています。",
      viewOnly:
        "この下書きは表示だけできます。変更するには、オーナーまたは管理者に編集できる役割を依頼してください。",
      sendForApproval: "承認に送る",
      grantScope: "この商品だけを対象に",
      permissionRefused:
        "「承認に送る」に必要な権限が許可されませんでした。共有の下書きはそのまま残っています。",
      beforeChange: "変更の前に",
      reviewTitle: "共有の下書きを確認",
      reviewDraft: "下書きを確認",
      reviewLater:
        "下書きが同期され、現在の商品が読み込まれると、確認できるようになります。",
      reviewedDraft: "確認した下書き",
      frozen: (revision) => `商品のリビジョン${revision}で固定しました。`,
      changedAfterReview:
        "この確認の後に、共有の下書きが変更されました。固定した版を送るか、もう一度確認してください。",
      proposed:
        "提案を承認待ちにしました。共有の下書きは、引き続き編集できます。",
      reviewAgain: "現在の文章をもう一度確認",
      sending: "送信中…",
      ownersOnly: "承認は、このワークスペースのオーナーと管理者が使えます。",
      noDescription: "説明なし",
      submissionFailed:
        "承認への送信に失敗しました。共有の下書きは残っており、現在の商品は変わっていません。再試行の前に、最新の商品を確認してください。",
      leaveTitle: "この商品から移動しますか？",
      leaveUnsynced:
        "一部の編集は、まだサーバーで確定していません。今移動すると、同期していない文章が失われることがあります。",
      leaveSynced:
        "すべての編集が同期されました。この商品から安全に移動できます。",
      keepEditing: "編集を続ける",
      leaveNow: "待たずに移動",
      leave: "商品から移動",
      synced: "同期済み",
      syncing: "同期中…",
      reconnecting:
        "再接続中… 同期していない編集は、このページにだけあります。",
      stopped: "同期が停止しました",
      agentEdits: (name) => `${name}が説明文を編集中`,
    },
    failures: {
      accessEnded:
        "編集のアクセスは終了しました。このページを離れる前に、同期していない文章をコピーしてください。",
      tooLong:
        "共有の説明文が10,000文字を超えています。受け付けた下書きを開き直す前に、文章をコピーしてください。",
      limit: "この下書きは共同編集の上限に達しました。文章はコピーできます。",
      sourceUnverified:
        "商品の元データを確認できません。同期していない文章をコピーしてから、商品を更新してください。",
      roomFull:
        "この下書きにはすでに20のセッションが接続しています。セッションが閉じてから、もう一度お試しください。",
      storage:
        "下書きを同期できませんでした。再読み込みやサインインの確認の前に、同期していない文章をコピーしてください。",
      invalid:
        "この下書きを安全に同期できませんでした。開き直す前に、同期していない文章をコピーしてください。",
    },
  },
});

export type DescriptionDraftText = (typeof DESCRIPTION_DRAFT_MESSAGES)["en"];
