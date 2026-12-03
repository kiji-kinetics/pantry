import { SLACK_BOT_NAME } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The text of the page that links a Slack account to a Pantry person (Plan
 * 101). The page has no account scope, so it shows the device's last language.
 */
const IDENTITY_MESSAGES = defineMessages({
  en: {
    linkExpired: (bot: string) =>
      `This link has expired. Return to Slack and mention ${bot} again to get a new one.`,
    linkUsed:
      "This link has already been used. Return to Slack and try your request again.",
    signInFirst: "Sign in with Google before you connect Slack.",
    noAccess:
      "This Google account does not have access to this Kiji Pantry workspace. Sign in with the account you use for Pantry, or ask a workspace owner for access.",
    conflict:
      "This Slack account is connected to another Kiji Pantry account. Ask a workspace owner for help.",
    useGoogle: "Use Google to connect this Slack account.",
    linkGone: (bot: string) =>
      `This link is no longer available. Return to Slack and mention ${bot} again to get a new one.`,
    notConfirmed:
      "For your security, the connection could not be confirmed. Refresh this page and try again.",
    failed: (bot: string) =>
      `Unable to connect Slack. Refresh this page and try again. If the problem continues, return to Slack and mention ${bot} again.`,
    unableToConnect: "Unable to connect Slack",
    linkIncomplete: (bot: string) =>
      `This link is incomplete. Return to Slack and mention ${bot} again to get a new one.`,
    checking: "Checking your link",
    moment: "This will only take a moment.",
    connected: "Slack account connected",
    returnToSlack: (bot: string) =>
      `Return to Slack, mention ${bot}, and try your request again.`,
    connectTitle: "Connect your Slack account",
    connectSummary:
      "Sign in with the Google account you use for Kiji Pantry, then confirm the connection.",
    workspace: "Workspace",
    slackAccount: "Slack account",
    useBy: "Use this link by",
    signInWithGoogle: "Sign in with Google",
    afterSignIn:
      "After signing in, you will return here to confirm the Slack connection.",
    connecting: "Connecting Slack…",
    connectSlackAccount: "Connect Slack account",
  },
  ja: {
    linkExpired: (bot) =>
      `このリンクは有効期限が切れています。Slack に戻り、もう一度 ${bot} をメンションして新しいリンクを受け取ってください。`,
    linkUsed:
      "このリンクはすでに使われています。Slack に戻り、もう一度依頼してください。",
    signInFirst: "Slack を接続する前に、Google でログインしてください。",
    noAccess:
      "この Google アカウントは、この Kiji Pantry のワークスペースにアクセスできません。Pantry で使っているアカウントでログインするか、ワークスペースのオーナーにアクセスを依頼してください。",
    conflict:
      "この Slack アカウントは、別の Kiji Pantry アカウントに接続されています。ワークスペースのオーナーに相談してください。",
    useGoogle: "この Slack アカウントは Google で接続してください。",
    linkGone: (bot) =>
      `このリンクはもう使えません。Slack に戻り、もう一度 ${bot} をメンションして新しいリンクを受け取ってください。`,
    notConfirmed:
      "安全のため、接続を確認できませんでした。このページを再読み込みして、もう一度お試しください。",
    failed: (bot) =>
      `Slack を接続できませんでした。このページを再読み込みして、もう一度お試しください。問題が続く場合は、Slack に戻り、もう一度 ${bot} をメンションしてください。`,
    unableToConnect: "Slack を接続できません",
    linkIncomplete: (bot) =>
      `このリンクは不完全です。Slack に戻り、もう一度 ${bot} をメンションして新しいリンクを受け取ってください。`,
    checking: "リンクを確認しています",
    moment: "少しお待ちください。",
    connected: "Slack アカウントを接続しました",
    returnToSlack: (bot) =>
      `Slack に戻り、${bot} をメンションして、もう一度依頼してください。`,
    connectTitle: "Slack アカウントを接続",
    connectSummary:
      "Kiji Pantry で使っている Google アカウントでログインしてから、接続を確定してください。",
    workspace: "ワークスペース",
    slackAccount: "Slack アカウント",
    useBy: "リンクの有効期限",
    signInWithGoogle: "Google でログイン",
    afterSignIn:
      "ログインすると、この画面に戻って Slack の接続を確定できます。",
    connecting: "Slack を接続しています…",
    connectSlackAccount: "Slack アカウントを接続",
  },
});

type IdentityMessages = (typeof IDENTITY_MESSAGES)["en"];

/** The link page's text in the device's language. */
export function identityMessages(): IdentityMessages {
  return IDENTITY_MESSAGES[portalLanguage()];
}

export function identityServiceErrorMessage(
  code = "identity_request_failed",
): string {
  const messages = identityMessages();
  switch (code) {
    case "link_expired":
      return messages.linkExpired(SLACK_BOT_NAME);
    case "link_consumed":
    case "link_race_lost":
      return messages.linkUsed;
    case "control_session_missing":
    case "control_session_expired":
      return messages.signInFirst;
    case "organisation_membership_missing":
      return messages.noAccess;
    case "identity_conflict":
      return messages.conflict;
    case "identity_provider_unsupported":
      return messages.useGoogle;
    case "link_not_found":
    case "not_found":
      return messages.linkGone(SLACK_BOT_NAME);
    case "origin_invalid":
    case "csrf_invalid":
      return messages.notConfirmed;
    default:
      return messages.failed(SLACK_BOT_NAME);
  }
}
