import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The text of the Workspace settings route: its states and the results of its
 * changes. The route, its loads and its actions share it. The first three
 * messages also show on the Integrations route.
 */
export const SETTINGS_MESSAGES = defineMessages({
  en: {
    tryAgain: "Try again",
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
    tryAgain: "再試行",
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
