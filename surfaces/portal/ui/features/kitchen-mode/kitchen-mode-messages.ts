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
    leftKey: "Left key",
    rightKey: "Right key",
    onOwnScreen: "It is on your own screen.",
    ownDevice: "Answer this on your own device.",
    done: "Done",
    approvedBy: (name: string, time: string) =>
      `${name} approved it at ${time}.`,
    undo: "Undo",
    undone: "Undone",
    undoneBy: (name: string, time: string) =>
      `${name} took it back at ${time}.`,
    notUndone: "It is not undone. Try again.",
    next: "Next decision",
    backToShop: "Back to the shop",
    approvedHere: (time: string) => `Approved on this screen at ${time}.`,
    undoneHere: (time: string) => `Taken back on this screen at ${time}.`,
    signedIn: (name: string) => `Signed in: ${name}`,
    sharedScreen: (name: string) => `Kitchen screen: ${name}`,
    onOwnDevice: (count: number) =>
      count === 1
        ? "1 more decision waits for a person on their own device."
        : `${count} more decisions wait for a person on their own device.`,
    voiceIsOff: "Voice is off. Tap the microphone to turn it on.",
    openVoice: "Open voice control",
    holdToSpeak: "Hold to speak",
    sayOrHold: (wakePhrase: string) =>
      `Say \u201c${wakePhrase}\u201d, or hold the button.`,
    holdToAsk: "Hold the button to ask again.",
    holdLonger: "Hold the button while you speak.",
    heardNothing: "I heard no words. Hold the button and speak.",
    youSaid: "You said",
    quoted: (words: string) => `\u201c${words}\u201d`,
    works: "Sous Chef works on it",
    oneMoment: "One moment\u2026",
    answersYou: "Sous Chef answers",
    stop: "Stop",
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
    leftKey: "左のキー",
    rightKey: "右のキー",
    onOwnScreen: "ご自身の画面に表示されます。",
    ownDevice: "ご自身の端末で回答してください。",
    done: "完了",
    approvedBy: (name, time) => `${name} さんが ${time} に承認しました。`,
    undo: "元に戻す",
    undone: "元に戻しました",
    undoneBy: (name, time) => `${name} さんが ${time} に元に戻しました。`,
    notUndone: "元に戻せませんでした。もう一度お試しください。",
    next: "次の判断へ",
    backToShop: "店の状況に戻る",
    approvedHere: (time) => `${time} にこの画面で承認しました。`,
    undoneHere: (time) => `${time} にこの画面で元に戻しました。`,
    signedIn: (name) => `ログイン中: ${name}`,
    sharedScreen: (name) => `キッチンの画面: ${name}`,
    onOwnDevice: (count) =>
      `ほかに${count}件の判断が、担当者の端末で回答を待っています。`,
    voiceIsOff: "音声操作はオフです。マイクをタップしてオンにできます。",
    openVoice: "音声操作を開く",
    holdToSpeak: "押したまま話す",
    sayOrHold: (wakePhrase) =>
      `「${wakePhrase}」と話しかけるか、ボタンを押したまま話してください。`,
    holdToAsk: "もう一度聞くには、ボタンを押したまま話してください。",
    holdLonger: "話している間、ボタンを押し続けてください。",
    heardNothing: "聞き取れませんでした。ボタンを押したまま話してください。",
    youSaid: "聞き取った内容",
    quoted: (words) => `「${words}」`,
    works: "Sous Chef が確認中",
    oneMoment: "少しお待ちください…",
    answersYou: "Sous Chef の回答",
    stop: "停止",
  },
});

export type KitchenModeMessages = (typeof KITCHEN_MODE_MESSAGES)["en"];
