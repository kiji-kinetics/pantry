import type { SignInProblem } from "@kiji-kinetics/control/portal/strong-sign-in";
import { defineMessages } from "@kiji-kinetics/std/language";

const PROBLEMS_EN: Readonly<Record<SignInProblem, string>> = {
  passkey: "The passkey was not used. Try again.",
  google: "The sign-in did not finish. Try again.",
  blocked:
    "Your browser stopped the sign-in window. Allow pop-ups for this site, then try again.",
  not_created: "The passkey was not created. Try again.",
};

export const SIGN_IN_MESSAGES = defineMessages({
  en: {
    confirmTitle: "Confirm that it is you",
    withPasskey: "This change needs your passkey or a new Google sign-in.",
    withGoogle: "This change needs a new Google sign-in.",
    passkey: "Use your passkey",
    google: "Sign in with Google",
    offerTitle: "Use a passkey next time",
    offer:
      "Your fingerprint, face or screen lock then confirms a change in one tap.",
    create: "Create a passkey",
    notNow: "Not now",
    passkeys: "Passkeys",
    about:
      "A passkey confirms an important change with your fingerprint, face or screen lock.",
    none: "You have no passkey.",
    unreadable: "Your passkeys did not load.",
    unsupported: "This browser cannot create a passkey.",
    add: "Add a passkey",
    googleFirst: "You sign in with Google first.",
    added: (date: string) => `Added ${date}`,
    used: (date: string) => `Last used ${date}`,
    remove: "Remove",
    removeQuestion: (name: string) => `Remove the passkey of ${name}?`,
    removeResult: "That device then confirms no more changes.",
    notRemoved: "The passkey was not removed. Try again.",
    problems: PROBLEMS_EN,
  },
  ja: {
    confirmTitle: "本人確認",
    withPasskey: "この変更には、パスキーまたはGoogleでの再ログインが必要です。",
    withGoogle: "この変更には、Googleでの再ログインが必要です。",
    passkey: "パスキーを使う",
    google: "Googleでログイン",
    offerTitle: "次回からパスキーを使う",
    offer: "指紋、顔認証、画面ロックで、すぐに本人確認ができます。",
    create: "パスキーを作成",
    notNow: "今はしない",
    passkeys: "パスキー",
    about: "重要な変更のとき、指紋、顔認証、画面ロックで本人確認ができます。",
    none: "パスキーはありません。",
    unreadable: "パスキーを読み込めませんでした。",
    unsupported: "このブラウザーではパスキーを作成できません。",
    add: "パスキーを追加",
    googleFirst: "先にGoogleでログインします。",
    added: (date) => `追加日: ${date}`,
    used: (date) => `最終使用日: ${date}`,
    remove: "削除",
    removeQuestion: (name) => `${name}のパスキーを削除しますか？`,
    removeResult: "その端末では本人確認ができなくなります。",
    notRemoved: "パスキーを削除できませんでした。もう一度お試しください。",
    problems: {
      passkey: "パスキーを確認できませんでした。もう一度お試しください。",
      google: "ログインが完了しませんでした。もう一度お試しください。",
      blocked:
        "ログイン画面を開けませんでした。ポップアップを許可してから、もう一度お試しください。",
      not_created: "パスキーを作成できませんでした。もう一度お試しください。",
    },
  },
});
