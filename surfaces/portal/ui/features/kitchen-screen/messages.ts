import { defineMessages } from "@kiji-kinetics/std/language";

export const KITCHEN_SCREEN_MESSAGES = defineMessages({
  en: {
    title: "Kitchen screen",
    starting: "One moment…",
    noAnswer: "Pantry does not answer. This screen tries again in a moment.",
    gettingCode: "Getting a code…",
    limit:
      "Too many screens on this network wait for a code. This screen tries again in a minute.",
    enterCode:
      "In Kiji Pantry, an owner or admin opens Settings › Kitchen screens and types this code:",
    code: (code: string) => `Code ${code}`,
    lasts:
      "The code lasts 10 minutes. This screen then gets a new one. Nobody signs in here.",
    signsOut: (name: string) =>
      `${name} is signed in on this tablet now. When you pair it, ${name} is signed out here.`,
    ownAccount: "Open Pantry with your own account",
    today: (day: string) => `Today, ${day}`,
  },
  ja: {
    title: "キッチンの画面",
    starting: "少しお待ちください…",
    noAnswer: "Pantry から応答がありません。まもなくもう一度試します。",
    gettingCode: "コードを取得中…",
    limit:
      "このネットワークでコードを待っている画面が多すぎます。1分後にもう一度試します。",
    enterCode:
      "Kiji Pantry で、オーナーか管理者が「設定」›「キッチンの画面」を開き、このコードを入力してください:",
    code: (code) => `コード ${code}`,
    lasts:
      "コードの有効時間は10分です。そのあと、新しいコードが表示されます。この画面には誰もサインインしません。",
    signsOut: (name) =>
      `このタブレットには${name}さんがサインインしています。ペアリングすると、ここではサインアウトされます。`,
    ownAccount: "自分のアカウントで Pantry を開く",
    today: (day) => `今日、${day}`,
  },
});
