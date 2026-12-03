import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The text of the Workspace settings route: its states and the results of its
 * changes. The route, its loads and its actions share it. The first three
 * messages also show on the Integrations route, whose own text follows below.
 */
export const SETTINGS_MESSAGES = defineMessages({
  en: {
    settingsNotLoaded: "Settings could not be loaded. Try again.",
    changeNotSaved: "This change could not be saved. Try again.",
    loadingWorkspaceSettings: "Loading workspace settings",
    refreshingWorkspaceSettings: "Refreshing workspace settings…",
    workspaceSettingsUnavailable: "Workspace settings are unavailable",
    workspaceSettingsForbidden: "Your role cannot access workspace settings.",
    noWorkspaceMembers: "No workspace members",
    workspaceArchived:
      "Workspace archived. Restoration remains available until purge starts.",
    workspaceRestored: "Workspace restored to configuration.",
    roleUpdated: "Team role updated.",
    memberRemoved: "Team member removed.",
    invitationRevoked: "Invitation revoked.",
    invitationCreated: (email: string) => `Invitation created for ${email}.`,
    invitationInvalid: "Enter a valid email and team role.",
    /** Pantry shows an invitation link one time, so an open invitation has no link to show. */
    invitationOpen:
      "This email already has an invitation link. Revoke the invitation to make a new link.",
    invitationShare:
      "Share this link with the invited person. They must accept it with their Google account.",
    invitationLink: "Invitation link",
  },
  ja: {
    settingsNotLoaded: "設定を読み込めませんでした。もう一度お試しください。",
    changeNotSaved: "変更を保存できませんでした。もう一度お試しください。",
    loadingWorkspaceSettings: "ワークスペース設定を読み込んでいます",
    refreshingWorkspaceSettings: "ワークスペース設定を更新しています…",
    workspaceSettingsUnavailable: "ワークスペース設定を表示できません",
    workspaceSettingsForbidden:
      "この役割では、ワークスペース設定を表示できません。",
    noWorkspaceMembers: "ワークスペースにメンバーがいません",
    workspaceArchived:
      "ワークスペースをアーカイブしました。データの削除が始まるまでは復元できます。",
    workspaceRestored:
      "ワークスペースを復元しました。設定中の状態に戻っています。",
    roleUpdated: "役割を更新しました。",
    memberRemoved: "メンバーを削除しました。",
    invitationRevoked: "招待を取り消しました。",
    invitationCreated: (email) => `${email} への招待を作成しました。`,
    invitationInvalid: "有効なメールアドレスと役割を入力してください。",
    invitationOpen:
      "このメールアドレスには招待リンクがすでにあります。新しいリンクを作るには、招待を取り消してください。",
    invitationShare:
      "招待する相手にこのリンクを共有してください。相手は Google アカウントで招待を承諾します。",
    invitationLink: "招待リンク",
  },
});

export type SettingsMessages = (typeof SETTINGS_MESSAGES)["en"];

/** The settings text in the Portal's language, for code outside a component. */
export function settingsMessages(): SettingsMessages {
  return SETTINGS_MESSAGES[portalLanguage()];
}

/**
 * The text of the Integrations route and the mailbox settings route: their
 * states, the results of their changes and the end of a provider sign-in.
 */
export const INTEGRATIONS_ROUTE_MESSAGES = defineMessages({
  en: {
    connectedSystems: "Connected systems",
    loadingConnectedSystems: "Loading connected systems",
    refreshingConnectedSystems: "Refreshing connected systems…",
    refreshConnectedSystems: "Refresh connected systems",
    connectedSystemsUnavailable: "Connected systems are unavailable",
    noConnectedSystems: "No connected systems",
    connectedSystemsForbidden: "Your role cannot access connected systems.",
    connectedSystemsNotRefreshed: (problem: string) =>
      `Connected systems could not be refreshed. ${problem}`,
    detailNotLoaded:
      "This integration's details could not be loaded. Try again.",
    mailboxSettings: "Mailbox settings",
    loadingMailboxSettings: "Loading mailbox settings",
    mailboxSettingsUnavailable: "Mailbox settings are unavailable",
    mailboxNotConnected: "This mailbox is not connected",
    mailboxNotConnectedDetail:
      "Kiji Pantry has no Gmail connection for this mailbox now. Connect it again on the Integrations page.",
    commerceCurrent: "Commerce data is current.",
    checkoutReady: "Kiji Checkout is ready.",
    exportToolsReady: "Export tools are ready.",
    openAiSignIn: "OpenAI is ready for you to finish signing in.",
    openAiReconnect: "OpenAI is ready for you to reconnect.",
    chatGptDisconnected: "ChatGPT disconnected.",
    chatGptCancelled: "ChatGPT connection cancelled.",
    chatGptConnected: "ChatGPT connected.",
    enterShopifyDomain: "Enter the myshopify.com domain.",
    slackDmOrganisation: "New Slack DM Cases will use this organisation.",
    shopifySelected: "Shopify is now the selected commerce system.",
    integrationDisabled: "Integration disabled.",
    newKeyActive: "The new key is active.",
    connectionBusy:
      "Another change to this connection is in progress. Try again.",
    defaultAccountUpdated: "Default account updated.",
    resourcesRefreshed: "Provider resources refreshed.",
    slackWorkspaceRemoved: "Slack workspace removed.",
    integrationRemoved: "Integration removed.",
    workspaceActivated: "Workspace activated.",
    invalidSetupChoice: "Choose a valid policy and cue preset.",
    channelAdded: "Channel added.",
    selectSlackWorkspace: "Select a connected Slack workspace.",
    selectChannel: "Select a destination channel.",
    windowClosed: (service: string) =>
      `The ${service} window closed before sign-in finished. Nothing was changed. Try again when you're ready.`,
    sentBack: (service: string) =>
      `${service} sent you back without finishing the connection. Nothing was changed. Try again, and contact support if it keeps happening.`,
    /** The end of a sign-in; the provider is null when the window did not say. */
    connected: (provider: string | null) =>
      provider === null ? "Connection complete." : `${provider} connected.`,
    cancelled: (provider: string | null) =>
      `${provider ?? "Connection"} cancelled.`,
    expired: (provider: string | null) =>
      `${provider ?? "Connection"} expired. Start again when you’re ready.`,
    alreadyClaimed: (provider: string | null) =>
      `${provider ?? "Connection"} wasn’t connected. That account is already connected to another Kiji Pantry organisation.`,
    notConnected: (provider: string | null) =>
      `${provider ?? "Connection"} wasn’t connected. Review the provider window and try again.`,
    whatsappIneligible:
      "WhatsApp wasn’t connected. Reopen Meta and choose Edit settings. If Meta says it can’t onboard customers, Meta has not approved Kiji yet.",
    whatsappScopeMissing:
      "WhatsApp wasn’t connected. Reopen Meta, choose Edit settings, and approve all requested access.",
    whatsappAwaitingMeta: "WhatsApp setup is waiting for Meta to approve Kiji.",
  },
  ja: {
    connectedSystems: "接続したシステム",
    loadingConnectedSystems: "接続したシステムを読み込んでいます",
    refreshingConnectedSystems: "接続したシステムを更新しています…",
    refreshConnectedSystems: "接続したシステムを更新",
    connectedSystemsUnavailable: "接続したシステムを表示できません",
    noConnectedSystems: "接続したシステムはありません",
    connectedSystemsForbidden:
      "この役割では、接続したシステムを表示できません。",
    connectedSystemsNotRefreshed: (problem) =>
      `接続したシステムを更新できませんでした。${problem}`,
    detailNotLoaded:
      "この連携の詳細を読み込めませんでした。もう一度お試しください。",
    mailboxSettings: "メールボックスの設定",
    loadingMailboxSettings: "メールボックスの設定を読み込んでいます",
    mailboxSettingsUnavailable: "メールボックスの設定を表示できません",
    mailboxNotConnected: "このメールボックスは接続されていません",
    mailboxNotConnectedDetail:
      "現在、このメールボックスの Gmail 接続はありません。連携のページでもう一度接続してください。",
    commerceCurrent: "販売データは最新です。",
    checkoutReady: "Kiji Checkout の準備ができました。",
    exportToolsReady: "輸出ツールの準備ができました。",
    openAiSignIn: "OpenAI でログインを完了してください。",
    openAiReconnect: "OpenAI で再接続してください。",
    chatGptDisconnected: "ChatGPT の接続を解除しました。",
    chatGptCancelled: "ChatGPT の接続をキャンセルしました。",
    chatGptConnected: "ChatGPT を接続しました。",
    enterShopifyDomain: "myshopify.com のドメインを入力してください。",
    slackDmOrganisation:
      "Slack の DM から作る新しいケースは、この組織を使います。",
    shopifySelected: "Shopify を販売システムに選びました。",
    integrationDisabled: "連携を無効にしました。",
    newKeyActive: "新しいキーが有効になりました。",
    connectionBusy:
      "この接続では別の変更を処理しています。もう一度お試しください。",
    defaultAccountUpdated: "既定のアカウントを更新しました。",
    resourcesRefreshed: "連携先の情報を更新しました。",
    slackWorkspaceRemoved: "Slack ワークスペースを削除しました。",
    integrationRemoved: "連携を削除しました。",
    workspaceActivated: "ワークスペースを有効にしました。",
    invalidSetupChoice:
      "有効なポリシーとシグナルのプリセットを選んでください。",
    channelAdded: "チャンネルを追加しました。",
    selectSlackWorkspace: "接続した Slack ワークスペースを選んでください。",
    selectChannel: "送信先のチャンネルを選んでください。",
    windowClosed: (service) =>
      `ログインが終わる前に ${service} の画面が閉じました。何も変更していません。準備ができたら、もう一度お試しください。`,
    sentBack: (service) =>
      `${service} から、接続が終わらないまま戻りました。何も変更していません。もう一度お試しください。何度も起きる場合はサポートにお問い合わせください。`,
    connected: (provider) =>
      provider === null
        ? "接続が完了しました。"
        : `${provider} を接続しました。`,
    cancelled: (provider) =>
      provider === null
        ? "接続をキャンセルしました。"
        : `${provider} の接続をキャンセルしました。`,
    expired: (provider) =>
      `${provider === null ? "" : `${provider} の`}接続の期限が切れました。準備ができたら、もう一度始めてください。`,
    alreadyClaimed: (provider) =>
      `${provider === null ? "" : `${provider} を`}接続できませんでした。このアカウントは、すでに Kiji Pantry の別の組織に接続されています。`,
    notConnected: (provider) =>
      `${provider === null ? "" : `${provider} を`}接続できませんでした。連携先の画面を確認して、もう一度お試しください。`,
    whatsappIneligible:
      "WhatsApp を接続できませんでした。Meta をもう一度開き、「設定を編集」を選んでください。Meta がお客様をオンボーディングできないと表示する場合は、Meta が Kiji をまだ承認していません。",
    whatsappScopeMissing:
      "WhatsApp を接続できませんでした。Meta をもう一度開き、「設定を編集」を選んで、求められたアクセスをすべて承認してください。",
    whatsappAwaitingMeta:
      "WhatsApp の設定は、Meta による Kiji の承認を待っています。",
  },
});

export type IntegrationsRouteMessages =
  (typeof INTEGRATIONS_ROUTE_MESSAGES)["en"];

/** The Integrations route text in the Portal's language, outside a component. */
export function integrationsRouteMessages(): IntegrationsRouteMessages {
  return INTEGRATIONS_ROUTE_MESSAGES[portalLanguage()];
}
