import type {
  ActionState,
  OnboardingStepProjection,
} from "@kiji-kinetics/contracts";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const JAPANESE_COMMERCE_ACTION_STATES: Readonly<Record<ActionState, string>> = {
  proposed: "提案中",
  approval_requested: "承認待ち",
  signed: "署名済み",
  executing: "実行中",
  confirmed: "完了",
  failed: "失敗",
  rejected: "却下済み",
  expired: "期限切れ",
  indeterminate: "結果不明",
};

/**
 * The text of the Portal around its pages (Plan 101): the sign-in page, the
 * load and route failures, the unavailable pages, the onboarding steps, the
 * document titles and the results of the app's own actions. The sign-in page
 * and the failures show before an account loads, in the device's last
 * language.
 */
export const PORTAL_MESSAGES = defineMessages({
  en: {
    brandSubtitle: "Bakery operating system",
    signInTitle: "Sign in to Kiji Pantry",
    signInIntro: "Open your workspace and continue operating.",
    continueWithGoogle: "Continue with Google",
    signInNote:
      "Sign in to open your organisation or create one. If you have an invitation, use the invited Google account.",
    storyTitle: "One place to run your café",
    storyBody:
      "Commerce, inventory, daily operations, and approval requests stay connected.",
    somethingWentWrong: "Something went wrong",
    tryAgain: "Try again",
    allOrganisations: "All organisations",
    pageFailed:
      "This page could not load. Try again to reload it. Unsaved changes may be lost.",
    requestFailed: "Pantry could not complete this request.",
    returnToOrganisations: "Return to organisations",
    openAvailableWorkspace: "Open available workspace",
    openPage: (page: string) => `Open ${page}`,
    organisationUnavailable: "Organisation unavailable",
    workspaceUnavailable: "Workspace unavailable",
    pageNotFound: "Page not found",
    organisationGone:
      "This organisation does not exist or your account no longer has access to it.",
    workspaceGone:
      "This workspace does not exist or your account no longer has access to it.",
    noSuchPage: "This address does not match a page in Kiji Pantry.",
    onboarding: "Onboarding",
    onboardingSteps: {
      workspace: "Workspace",
      inference: "AI account",
      commerce: "Commerce",
      conversations: "Communication",
      operating_profile: "Slack updates",
      review_activation: "Review and activate",
    } satisfies Record<OnboardingStepProjection["step"], string>,
    signInDocument: "Sign in",
    organisationsDocument: "Organisations",
    loadingSimulator: "Loading workflow simulator",
    loadingChat: "Loading chat",
    loadingMailboxSettings: "Loading mailbox settings",
    conflict:
      "This workspace was changed in another session. The page has been refreshed. Try again.",
    enterWorkspaceId: "Enter the full workspace ID.",
    olderWorkspaceArchived: "Older workspace archived.",
    workspaceActivated: "Workspace activated.",
    actionApproved: "Action approved.",
    approvedElsewhere:
      "The action in the other organisation is approved, but not applied. Open it there to apply it.",
    failedElsewhere:
      "The action in the other organisation did not finish. Open it there to see its state.",
    signInNotFinished:
      "The sign-in did not finish, so nothing changed. Try again.",
    actionRejected: "Action rejected. No provider change was made.",
    outcomeUnknown:
      "The provider outcome is still unknown. Check this action again later.",
    commerceActionFailed:
      "The commerce action failed. Review the recorded outcome.",
    commerceActionAccepted: "Commerce action accepted.",
    commerceActionState: (state: ActionState) => `Commerce action is ${state}.`,
  },
  ja: {
    brandSubtitle: "ベーカリー運営システム",
    signInTitle: "Kiji Pantry にログイン",
    signInIntro: "ワークスペースを開いて、お店の運営を続けます。",
    continueWithGoogle: "Google で続ける",
    signInNote:
      "ログインして、組織を開くか新しく作成します。招待を受けた場合は、招待された Google アカウントを使ってください。",
    storyTitle: "カフェの運営を、ひとつの場所で",
    storyBody: "販売、在庫、毎日の業務、承認リクエストがつながります。",
    somethingWentWrong: "問題が発生しました",
    tryAgain: "再試行",
    allOrganisations: "すべての組織",
    pageFailed:
      "このページを読み込めませんでした。再試行すると再読み込みします。保存していない変更は失われることがあります。",
    requestFailed: "Pantry はこのリクエストを完了できませんでした。",
    returnToOrganisations: "組織一覧に戻る",
    openAvailableWorkspace: "利用できるワークスペースを開く",
    openPage: (page) => `「${page}」を開く`,
    organisationUnavailable: "組織を表示できません",
    workspaceUnavailable: "ワークスペースを表示できません",
    pageNotFound: "ページが見つかりません",
    organisationGone:
      "この組織は存在しないか、あなたのアカウントではアクセスできなくなりました。",
    workspaceGone:
      "このワークスペースは存在しないか、あなたのアカウントではアクセスできなくなりました。",
    noSuchPage: "このアドレスに一致するページは Kiji Pantry にありません。",
    onboarding: "初期設定",
    onboardingSteps: {
      workspace: "ワークスペース",
      inference: "AIアカウント",
      commerce: "販売",
      conversations: "お客様との連絡",
      operating_profile: "Slack への通知",
      review_activation: "確認と有効化",
    },
    signInDocument: "ログイン",
    organisationsDocument: "組織一覧",
    loadingSimulator: "ワークフローシミュレーターを読み込み中",
    loadingChat: "チャットを読み込み中",
    loadingMailboxSettings: "メールボックスの設定を読み込み中",
    conflict:
      "このワークスペースは別のセッションで変更されました。ページを更新しました。もう一度お試しください。",
    enterWorkspaceId: "ワークスペース ID をすべて入力してください。",
    olderWorkspaceArchived: "古いワークスペースをアーカイブしました。",
    workspaceActivated: "ワークスペースを有効にしました。",
    actionApproved: "操作を承認しました。",
    approvedElsewhere:
      "別の組織の操作は承認されましたが、まだ適用されていません。適用するには、その組織で開いてください。",
    failedElsewhere:
      "別の組織の操作が完了しませんでした。状態を確認するには、その組織で開いてください。",
    signInNotFinished:
      "ログインが完了しなかったため、何も変更していません。もう一度お試しください。",
    actionRejected: "操作を却下しました。連携先には何も変更していません。",
    outcomeUnknown:
      "連携先での結果はまだわかりません。あとでこの操作をもう一度確認してください。",
    commerceActionFailed:
      "販売の操作に失敗しました。記録された結果を確認してください。",
    commerceActionAccepted: "販売の操作を受け付けました。",
    commerceActionState: (state) =>
      `販売の操作の状態: ${JAPANESE_COMMERCE_ACTION_STATES[state]}`,
  },
});

type PortalMessages = (typeof PORTAL_MESSAGES)["en"];

/** The Portal text in its language, for code outside a component. */
export function portalMessages(): PortalMessages {
  return PORTAL_MESSAGES[portalLanguage()];
}

/** A document title: the page's name, then the product's. */
export function portalDocumentTitle(name: string): string {
  return `${name} · Kiji Pantry`;
}
