import { defineMessages } from "@kiji-kinetics/std/language";

export const KITCHEN_MODE_MESSAGES = defineMessages({
  en: {
    name: "Kitchen mode",
    exit: "Exit",
    shopNow: "The shop now",
    nothingNeedsYou: "Nothing needs you now.",
    reading: "Reading what waits…",
    notRead: "Pantry does not answer. The decisions could not be read.",
    lastUpdate: (time: string) => `Last update ${time}.`,
    waiting: (count: number) =>
      count === 1 ? "1 decision waits" : `${count} decisions wait`,
    forLater: (count: number) => `${count} for later`,
    waitForLater: (count: number) =>
      count === 1
        ? "1 decision waits for later."
        : `${count} decisions wait for later.`,
    show: (count: number): string => (count === 1 ? "Show it" : "Show them"),
    elsewhere: (count: number) =>
      count === 1
        ? "1 more thing waits on another page."
        : `${count} more things wait on other pages.`,
    asks: "Sous Chef asks",
    change: "Change it",
    refuse: "Don\u2019t change it",
    later: "Later",
    answers: "Your answer",
    onOwnScreen: "It is on your own screen.",
    ownDevice: "Answer this on your own device.",
    done: "Done",
    approvedBy: (name: string, time: string) =>
      `${name} approved it at ${time}.`,
    next: "Next decision",
    backToShop: "Back to the shop",
    signedIn: (name: string) => `Signed in: ${name}.`,
  },
  ja: {
    name: "キッチンモード",
    exit: "終了",
    shopNow: "いまの店の状況",
    nothingNeedsYou: "いま対応が必要なことはありません。",
    reading: "確認が必要なことを読み込んでいます…",
    notRead: "Pantry から応答がありません。判断待ちを読み込めませんでした。",
    lastUpdate: (time) => `最終更新 ${time}。`,
    waiting: (count) => `判断待ち ${count}件`,
    forLater: (count) => `あとで ${count}件`,
    waitForLater: (count) => `あとで判断することが${count}件あります。`,
    show: () => "表示する",
    elsewhere: (count) => `ほかのページに対応待ちが${count}件あります。`,
    asks: "Sous Chef からの確認",
    change: "変更する",
    refuse: "変更しない",
    later: "あとで",
    answers: "回答",
    onOwnScreen: "ご自身の画面に表示されます。",
    ownDevice: "ご自身の端末で回答してください。",
    done: "完了",
    approvedBy: (name, time) => `${name} さんが ${time} に承認しました。`,
    next: "次の判断へ",
    backToShop: "店の状況に戻る",
    signedIn: (name) => `ログイン中: ${name}。`,
  },
});

export type KitchenModeMessages = (typeof KITCHEN_MODE_MESSAGES)["en"];
