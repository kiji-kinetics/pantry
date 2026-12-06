import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The words that several screens of the Integrations area share: the common
 * words of the Portal (`COMMON_MESSAGES`), the state of a connection and the
 * common actions. Each screen keeps its other text in its own catalogue.
 */
export const INTEGRATIONS_MESSAGES = defineMessages({
  en: {
    ...COMMON_MESSAGES.en,
    connect: "Connect",
    /** The button of an app whose sign-in opens in a popup. */
    connectApp: (app: string) => `Connect ${app}`,
    connectAppInPopup: (app: string) => `Connect ${app} in a popup`,
    connectAnotherAccount: (app: string) => `Connect another ${app} account`,
    connecting: "Connecting…",
    connected: "Connected",
    notConnected: "Not connected",
    needsAttention: "Needs attention",
    reconnectNeeded: "Reconnect needed",
    disabled: "Disabled",
    turnedOff: "Turned off",
    finishSetup: "Finish setup",
    adminsOnly: "Admins only",
    loading: "Loading",
    /** The tag of the default account beside another account of its app. */
    defaultAccount: "Default",
    reconnect: "Reconnect",
    disconnect: "Disconnect",
    disconnecting: "Disconnecting…",
    manage: "Manage",
    view: "View",
    setUp: "Set up",
    save: "Save",
    saving: "Saving…",
    remove: "Remove",
    on: "On",
    off: "Off",
    continue: "Continue",
    optional: "Optional",
  },
  ja: {
    ...COMMON_MESSAGES.ja,
    connect: "接続",
    connectApp: (app) => `${app} を接続`,
    connectAppInPopup: (app) => `ポップアップで ${app} を接続`,
    connectAnotherAccount: (app) => `別の ${app} アカウントを接続`,
    connecting: "接続しています…",
    connected: "接続済み",
    notConnected: "未接続",
    needsAttention: "要確認",
    reconnectNeeded: "再接続が必要",
    disabled: "無効",
    turnedOff: "オフ",
    finishSetup: "設定を完了",
    adminsOnly: "管理者のみ",
    loading: "読み込み中",
    defaultAccount: "既定",
    reconnect: "再接続",
    disconnect: "接続を解除",
    disconnecting: "接続を解除しています…",
    manage: "管理",
    view: "表示",
    setUp: "設定する",
    save: "保存",
    saving: "保存しています…",
    remove: "削除",
    on: "オン",
    off: "オフ",
    continue: "続ける",
    optional: "任意",
  },
});

export type IntegrationsMessages = (typeof INTEGRATIONS_MESSAGES)["en"];

/** The shared words in the Portal's language, for code outside a component. */
export function integrationsMessages(): IntegrationsMessages {
  return INTEGRATIONS_MESSAGES[portalLanguage()];
}

/**
 * A name before a Japanese particle: a name that ends in a Latin letter or a
 * figure gets a space ("Slack を接続"), a name in Japanese gets none.
 */
export function nameBeforeParticle(name: string): string {
  return /[A-Za-z0-9)]$/u.test(name) ? `${name} ` : name;
}
