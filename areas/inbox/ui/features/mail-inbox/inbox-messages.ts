import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The words that several files of the Inbox share: the conversation pane, the
 * lists, the reply and the agent's state.
 */
export const INBOX_TEXT = defineMessages({
  en: {
    inbox: "Inbox",
    email: "Email",
    channel: "Channel",
    agent: "Agent",
    noSubject: "No subject",
    replyDraft: "Reply draft",
    tryAgain: "Try again",
    cancel: "Cancel",
    close: "Close",
    edit: "Edit",
    send: "Send",
    conversation: "Conversation",
    conversationOptions: "Conversation options",
    moreConversationTools: "More conversation tools",
    loadingConversation: "Loading conversation…",
    suggestedReply: "Suggested reply",
    waitsForApproval: "Not sent. It waits for your approval.",
    sendNotConfirmed: "Send not confirmed",
    saveDraft: "Save draft",
    draftReplyActions: "Draft reply actions",
    replyMessage: "Reply message",
    yourReply: "Your reply",
    writeYourReply: "Write your reply",
    replySent: "Reply sent.",
    replyApproved: "Reply approved.",
    draftRejected: "Draft rejected.",
    waitingForYou: "Waiting for you",
    otherMail: "Other mail",
    allMail: "All mail",
    spam: "Spam",
    important: "Important",
    priority: "Priority",
    supplierDelayReply: "Supplier delay reply",
    mailboxSettings: "Mailbox settings",
    openInGmail: "Open in Gmail",
    turnOn: "Turn on",
    correctPurchasingLink: "Correct purchasing link",
    typeSafeApproval:
      "This mailbox needs current approval for TypeSafe email processing.",
    readsNewMailAt: (time: string) => `Reads new mail at ${time}`,
    agentState: {
      on: "Agent on",
      paused: "Agent paused",
      held: "Agent waiting",
      off: "Agent off",
    },
    /** A rule's result on one message, in a sentence. */
    outcome: {
      matched: "matched",
      not_matched: "not matched",
      needs_review: "needs review",
    },
    /** The refused action and the reach of its grant, in a permission prompt. */
    whatsappAccess: {
      readConversations: "Read WhatsApp conversations",
      readConversation: "Read this conversation",
      numberOnly: "for this WhatsApp number only",
    },
  },
  ja: {
    inbox: "受信トレイ",
    email: "メール",
    channel: "チャネル",
    agent: "エージェント",
    noSubject: "（件名なし）",
    replyDraft: "返信の下書き",
    tryAgain: "再試行",
    cancel: "キャンセル",
    close: "閉じる",
    edit: "編集",
    send: "送信",
    conversation: "会話",
    conversationOptions: "会話のオプション",
    moreConversationTools: "その他の会話ツール",
    loadingConversation: "会話を読み込み中…",
    suggestedReply: "返信の提案",
    waitsForApproval: "未送信です。あなたの承認を待っています。",
    sendNotConfirmed: "送信を確認できません",
    saveDraft: "下書きを保存",
    draftReplyActions: "返信の下書きの操作",
    replyMessage: "返信のメッセージ",
    yourReply: "あなたの返信",
    writeYourReply: "返信を入力",
    replySent: "返信を送信しました。",
    replyApproved: "返信を承認しました。",
    draftRejected: "下書きを却下しました。",
    waitingForYou: "あなたの対応待ち",
    otherMail: "その他のメール",
    allMail: "すべてのメール",
    spam: "迷惑メール",
    important: "重要",
    priority: "優先",
    supplierDelayReply: "仕入れ先の遅延への返信",
    mailboxSettings: "メールボックスの設定",
    openInGmail: "Gmail で開く",
    turnOn: "オンにする",
    correctPurchasingLink: "仕入れの紐付けを修正",
    typeSafeApproval:
      "このメールボックスには、TypeSafe によるメール処理の最新の承認が必要です。",
    readsNewMailAt: (time) => `${time}に新しいメールを読みます`,
    agentState: {
      on: "エージェント: オン",
      paused: "エージェント: 一時停止中",
      held: "エージェント: 待機中",
      off: "エージェント: オフ",
    },
    outcome: {
      matched: "一致",
      not_matched: "一致しない",
      needs_review: "要確認",
    },
    whatsappAccess: {
      readConversations: "WhatsApp の会話を読む",
      readConversation: "この会話を読む",
      numberOnly: "この WhatsApp 番号だけに",
    },
  },
});

export type InboxText = (typeof INBOX_TEXT)["en"];

/**
 * The text of the Inbox page: its lists, views, notices and the rule results
 * of an open thread. It lives here, beside the shared words, so that the
 * route stays under the size limit of a file.
 */
export const ROUTE_TEXT = defineMessages({
  en: {
    allChannels: "All channels",
    correction: {
      matched: "Matches",
      not_matched: "Does not match",
      needs_review: "Needs review",
    },
    mailboxListUnavailable: "Mailbox list unavailable.",
    inboxUnavailable: "Inbox unavailable.",
    conversationUnavailable: "Conversation unavailable.",
    spamUnavailable: "Spam unavailable.",
    decisionUnavailable: "Decision details unavailable.",
    mailNotLoaded: "Mail could not be loaded. Try again.",
    yourCorrection: "Your correction",
    jevResult: "JEV result",
    decisionDetailsFor: (name: string) => `Decision details for ${name}`,
    decisionDetailsLabel: (name: string, subject: string) =>
      `Decision details for ${name}: ${subject}`,
    classificationAndCorrections: "Classification and corrections",
    correctionsApply:
      "Corrections apply to these messages and this rule revision.",
    loadingMailboxes: "Loading mailboxes…",
    connectMailbox: "Connect your mailbox",
    connectMailboxDetail:
      "Connect a Gmail mailbox that Kiji Pantry may read. Send-only accounts stay available for operational email.",
    connectGmail: "Connect Gmail",
    mailInbox: "Mail inbox",
    chooseConversation: "Choose a conversation.",
    chooseEmail: "Choose an email.",
    emailFailed: "Email could not load. Other channels still show here.",
    whatsappFailed: "WhatsApp could not load. Other channels still show here.",
    whatsappTruncated:
      "More WhatsApp conversations exist than this list shows.",
    whatsappAccess: "WhatsApp access",
    whatsappRefused: "You cannot read this WhatsApp number yet.",
    requestAccess: "Request access",
    loadingProcessing: "Loading processing settings",
    updatingProcessing: "Updating processing settings",
    agentSetting: "Agent setting",
    search: "Search",
    searchMail: "Search mail",
    loadingWaits: "Loading what waits…",
    agentAnswered: "The agent answered",
    loadingMail: "Loading mail…",
    otherViews: "Other views",
    done: "Done",
    whatsappDone: "WhatsApp conversations that are done",
    loadingDecisions: "Loading decisions…",
    loadingMessages: "Loading messages…",
    messagesOnPage: (count: number) =>
      `${count} ${count === 1 ? "message" : "messages"} on this page`,
    firstPage: "First page",
    nextPage: "Next page",
    noMatches: "No messages match this view",
    tryAnotherSearch: "Try another search or another view.",
    nextPageHasMore:
      "No available messages on this page. Continue to the next page.",
    emailMessages: "Email messages",
    searchResults: "Search results",
    closeView: "Close this view",
    thisMailbox: "This mailbox",
    inboxViews: "Inbox views",
    all: "All",
    selectedConversation: "Selected conversation",
    closeJev: "Close JEV",
    unread: "Unread: ",
    replyWaits: "Reply waits",
    reconnectRefused: (address: string) =>
      `Google refused the Gmail sign-in for ${address}. Kiji Pantry cannot read this mailbox until it is connected again. Your mail stays in Gmail.`,
    reconnectGmail: "Reconnect Gmail",
    askToReconnect:
      "Ask an owner or an admin of this workspace to reconnect Gmail.",
    readingWhatNeedsYou: "Reading what needs you…",
    noDecisions: "No decisions wait for you.",
    waitForManager: (count: number) =>
      count === 1
        ? "1 conversation waits for an owner or an admin."
        : `${count} conversations wait for an owner or an admin.`,
    decisionsNeedYou: (count: number, waited: string) =>
      count === 1
        ? `1 decision needs you. It has waited ${waited}.`
        : `${count} decisions need you. The oldest has waited ${waited}.`,
    replySentTo: (sender: string) => `Reply sent to ${sender}.`,
    replyApprovedFor: (sender: string) => `Reply to ${sender} approved.`,
    draftRejectedFor: (sender: string) => `Draft for ${sender} rejected.`,
    spamNote:
      "The agent does not read Spam. Open a message in Gmail and mark it “Not spam”: the agent then answers it, if it arrived in the last 3 days.",
    noSpam: "No spam",
    gmailHoldsNoSpam: "Gmail holds no spam for this mailbox.",
    noSpamOnPage: "No spam on this page. Continue to the next page.",
    spamMessages: "Spam messages",
    opensInGmail: ", opens in Gmail",
    checkingEvidence: "Checking classification evidence…",
    decisionDetails: "Decision details",
    criterion: "Criterion:",
    evidenceCurrent: "Email matches the evidence used for classification.",
    evidenceChanged:
      "Email changed since classification. This result may be out of date.",
    decisionNote:
      "Decision details show the saved result and criterion. JEV does not return a written rationale.",
    classified: "Classified",
    coverage: {
      unavailable: "JEV status unavailable. Refresh the Inbox to retry.",
      checking: "Checking JEV availability…",
      eligibility: "JEV needs processing approval. Open JEV for details.",
      typesafe: "Classification unavailable. Connect TypeSafe in Integrations.",
      history: "Gmail history expired. Review coverage in JEV before resuming.",
      paused: "Rules paused. Browsing is available.",
      empty: "Open JEV to set up categories and priorities.",
      counts: (pending: number, failed: number, budgetPaused: number) =>
        `${pending} pending · ${failed} unavailable · ${budgetPaused} waiting for budget`,
    },
  },
  ja: {
    allChannels: "すべてのチャネル",
    correction: {
      matched: "一致",
      not_matched: "一致しない",
      needs_review: "要確認",
    },
    mailboxListUnavailable: "メールボックスの一覧を表示できません。",
    inboxUnavailable: "受信トレイを表示できません。",
    conversationUnavailable: "会話を表示できません。",
    spamUnavailable: "迷惑メールを表示できません。",
    decisionUnavailable: "判定の詳細を表示できません。",
    mailNotLoaded: "メールを読み込めませんでした。もう一度お試しください。",
    yourCorrection: "あなたの修正",
    jevResult: "JEV の結果",
    decisionDetailsFor: (name) => `${name}の判定の詳細`,
    decisionDetailsLabel: (name, subject) => `${name}の判定の詳細: ${subject}`,
    classificationAndCorrections: "分類と修正",
    correctionsApply:
      "修正は、これらのメッセージとこのルールの版にだけ適用されます。",
    loadingMailboxes: "メールボックスを読み込み中…",
    connectMailbox: "メールボックスを接続",
    connectMailboxDetail:
      "Kiji Pantry が読める Gmail のメールボックスを接続してください。送信専用のアカウントは、業務メールの送信に引き続き使えます。",
    connectGmail: "Gmail を接続",
    mailInbox: "メールの受信トレイ",
    chooseConversation: "会話を選んでください。",
    chooseEmail: "メールを選んでください。",
    emailFailed:
      "メールを読み込めませんでした。ほかのチャネルはここに表示されます。",
    whatsappFailed:
      "WhatsApp を読み込めませんでした。ほかのチャネルはここに表示されます。",
    whatsappTruncated: "この一覧に表示しきれない WhatsApp の会話があります。",
    whatsappAccess: "WhatsApp へのアクセス",
    whatsappRefused: "この WhatsApp の番号はまだ読めません。",
    requestAccess: "アクセスをリクエスト",
    loadingProcessing: "処理の設定を読み込み中",
    updatingProcessing: "処理の設定を更新中",
    agentSetting: "エージェントの設定",
    search: "検索",
    searchMail: "メールを検索",
    loadingWaits: "対応待ちを読み込み中…",
    agentAnswered: "エージェントが返信済み",
    loadingMail: "メールを読み込み中…",
    otherViews: "その他の表示",
    done: "完了",
    whatsappDone: "完了した WhatsApp の会話",
    loadingDecisions: "判断の記録を読み込み中…",
    loadingMessages: "メッセージを読み込み中…",
    messagesOnPage: (count) => `このページのメッセージ: ${count}件`,
    firstPage: "最初のページ",
    nextPage: "次のページ",
    noMatches: "この表示に一致するメッセージはありません",
    tryAnotherSearch: "別の検索語か、別の表示をお試しください。",
    nextPageHasMore:
      "このページに表示できるメッセージはありません。次のページへ進んでください。",
    emailMessages: "メールのメッセージ",
    searchResults: "検索結果",
    closeView: "この表示を閉じる",
    thisMailbox: "このメールボックス",
    inboxViews: "受信トレイの表示",
    all: "すべて",
    selectedConversation: "選択中の会話",
    closeJev: "JEV を閉じる",
    unread: "未読: ",
    replyWaits: "返信待ち",
    reconnectRefused: (address) =>
      `Google が ${address} の Gmail ログインを拒否しました。再接続するまで、Kiji Pantry はこのメールボックスを読めません。メールは Gmail に残っています。`,
    reconnectGmail: "Gmail を再接続",
    askToReconnect:
      "Gmail の再接続は、このワークスペースのオーナーか管理者に依頼してください。",
    readingWhatNeedsYou: "対応が必要なものを確認中…",
    noDecisions: "あなたの判断を待つものはありません。",
    waitForManager: (count) =>
      `${count}件の会話がオーナーか管理者の対応を待っています。`,
    decisionsNeedYou: (count, waited) =>
      count === 1
        ? `あなたの判断が必要なものが1件あります。${waited}待っています。`
        : `あなたの判断が必要なものが${count}件あります。最も古いものは${waited}待っています。`,
    replySentTo: (sender) => `${sender} への返信を送信しました。`,
    replyApprovedFor: (sender) => `${sender} への返信を承認しました。`,
    draftRejectedFor: (sender) => `${sender} への下書きを却下しました。`,
    spamNote:
      "エージェントは迷惑メールを読みません。Gmail でメッセージを開き、「迷惑メールではない」にしてください。過去3日以内に届いたメールであれば、エージェントが返信します。",
    noSpam: "迷惑メールはありません",
    gmailHoldsNoSpam: "このメールボックスの迷惑メールは Gmail にありません。",
    noSpamOnPage:
      "このページに迷惑メールはありません。次のページへ進んでください。",
    spamMessages: "迷惑メールのメッセージ",
    opensInGmail: "、Gmail で開きます",
    checkingEvidence: "分類の根拠を確認中…",
    decisionDetails: "判定の詳細",
    criterion: "条件:",
    evidenceCurrent: "メールは、分類に使った根拠と一致しています。",
    evidenceChanged:
      "分類の後にメールが変わりました。この結果は古い可能性があります。",
    decisionNote:
      "判定の詳細には、保存された結果と条件を表示します。JEV は理由の説明文を返しません。",
    classified: "分類済み",
    coverage: {
      unavailable:
        "JEV の状態を表示できません。受信トレイを更新して再試行してください。",
      checking: "JEV を使えるか確認中…",
      eligibility:
        "JEV には処理の承認が必要です。詳しくは JEV を開いてください。",
      typesafe: "分類を使えません。連携で TypeSafe を接続してください。",
      history:
        "Gmail の履歴の期限が切れました。再開する前に、JEV で対象の範囲を確認してください。",
      paused: "ルールは一時停止中です。メールは閲覧できます。",
      empty: "JEV を開いて、カテゴリと優先度を設定してください。",
      counts: (pending, failed, budgetPaused) =>
        `保留 ${pending}件 · 利用不可 ${failed}件 · 予算待ち ${budgetPaused}件`,
    },
  },
});

export type RouteText = (typeof ROUTE_TEXT)["en"];

/** The page's text in the Portal's language, for code outside a component. */
export function routeText(): RouteText {
  return ROUTE_TEXT[portalLanguage()];
}

/** The shared words in the Portal's language, for code outside a component. */
export function inboxText(): InboxText {
  return INBOX_TEXT[portalLanguage()];
}

/** A rule's result on one message. An unknown result keeps its own words. */
export function outcomeText(outcome: string): string {
  const words = inboxText().outcome;
  return Object.hasOwn(words, outcome)
    ? words[outcome as keyof typeof words]
    : outcome.replaceAll("_", " ");
}
