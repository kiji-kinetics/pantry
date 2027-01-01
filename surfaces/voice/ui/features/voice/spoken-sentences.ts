import type { VoiceRefusalCode } from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

import { voiceLanguageChoice } from "./setting";

const SPOKEN_SENTENCES = defineMessages({
  en: {
    refusal: {
      voice_disabled: "Voice control is off for this workspace.",
      too_long: "That was too long. Say it in a shorter way.",
      rate_limited: "That is too many commands. Wait a few minutes.",
      transcription_unavailable:
        "I could not hear that. Type it, or try again.",
    } satisfies Record<VoiceRefusalCode, string>,
    moreOnScreen: "More on screen.",
    moreInChat: "The rest is in the chat.",
    notAloud: "The answer is on your screen.",
    notAloudInChat: "The answer is in the chat.",
    needsApproval: "This needs your approval.",
    needsApprovalInChat: "This needs your approval in the chat.",
    allowOnCard: "Allow it on the card.",
    sayToConfirm: (phrase: string) => `To confirm, say: ${phrase}.`,
    cardGone: "That card is gone.",
    phraseMissed: "That did not match. The card stays open.",
    cardFailed: "That did not work. The card stays open.",
    refused: "I did not do it. Nothing changed.",
    done: "Done.",
    answerFailed: "That failed. Look at the screen.",
    answerFailedInChat: "That failed. Look at the chat.",
    stopped: "Stopped.",
    didNotWork: "That did not work. Look at the screen.",
    shortCommandsOnly: "Say a short command. For example: K-486 ready.",
    notSent: "I could not send that. Look at the screen.",
    notSentSayAgain: "I could not send that. Say it again.",
    openChat: "Open the chat, then say it again.",
    sayAgain: "Say that again.",
    chatDidNotOpen: "The chat did not open. Look at the screen.",
    chatNotReady: "The chat is not ready.",
    chatArchived: "This chat is archived.",
    waitForSend: "Wait for the current message to finish sending.",
    connectAi: "Connect an AI first.",
    code: (code: string) => [...code].join(" "),
    noOrder: (code: string) => `No order ${code} is in the queue.`,
    severalOrders: (count: number, code: string) =>
      `${count} orders have the number ${code}. Say the letter too.`,
    readyAlready: (code: string) => `${code} is ready already.`,
    ready: (code: string, left: number) =>
      `${code} is ready. ${left === 0 ? "Nothing more to make." : `${left} to make.`}`,
    notReadyYet: (code: string) =>
      `${code} is not ready yet. Say: ${code} ready.`,
    handedOver: (code: string) => `${code} is handed over.`,
    whichOne: (names: readonly string[]) =>
      `Which one: ${names.slice(0, -1).join(", ")} or ${names.at(-1)}?`,
    noProduct: (name: string) =>
      `I found no product ${name} on the Bakes page.`,
    bakeRefused: (name: string) =>
      `Pantry refused the bake of ${name}. Look at the Bakes page.`,
    bakeRecorded: (pieces: number, name: string) =>
      `${pieces} ${name} recorded. Say undo to take it back.`,
    noMenuItem: (name: string) => `I found no menu item ${name}.`,
    soldOutAlready: (title: string) => `${title} is sold out already.`,
    soldOut: (title: string) =>
      `${title} is sold out today. Say undo to take it back.`,
    bakeUndone: (pieces: number, name: string) =>
      `The bake of ${pieces} ${name} is undone.`,
  },
  ja: {
    refusal: {
      voice_disabled: "このワークスペースでは音声操作がオフです。",
      too_long: "長すぎました。もう少し短く言ってください。",
      rate_limited: "コマンドが多すぎます。数分お待ちください。",
      transcription_unavailable:
        "聞き取れませんでした。入力するか、もう一度お試しください。",
    },
    moreOnScreen: "続きは画面をご覧ください。",
    moreInChat: "続きはチャットをご覧ください。",
    notAloud: "答えは画面に表示しています。",
    notAloudInChat: "答えはチャットに表示しています。",
    needsApproval: "承認が必要です。",
    needsApprovalInChat: "チャットで承認してください。",
    allowOnCard: "カードで許可してください。",
    sayToConfirm: (phrase) =>
      `確認するには「${phrase}」と言ってください。`,
    cardGone: "そのカードはもうありません。",
    phraseMissed:
      "確認の言葉が合いませんでした。カードはそのまま残っています。",
    cardFailed: "うまくいきませんでした。カードはそのまま残っています。",
    refused: "取りやめました。何も変更していません。",
    done: "完了しました。",
    answerFailed: "失敗しました。画面を確認してください。",
    answerFailedInChat: "失敗しました。チャットを確認してください。",
    stopped: "停止しました。",
    didNotWork: "うまくいきませんでした。画面を確認してください。",
    shortCommandsOnly: "短いコマンドを言ってください。例：K486 できました。",
    notSent: "送信できませんでした。画面を確認してください。",
    notSentSayAgain: "送信できませんでした。もう一度言ってください。",
    openChat: "チャットを開いてから、もう一度言ってください。",
    sayAgain: "もう一度言ってください。",
    chatDidNotOpen: "チャットが開きませんでした。画面を確認してください。",
    chatNotReady: "チャットの準備ができていません。",
    chatArchived: "このチャットはアーカイブ済みです。",
    waitForSend: "いまのメッセージの送信が終わるまでお待ちください。",
    connectAi: "先にAIを接続してください。",
    code: (code) => code,
    noOrder: (code) => `${code}の注文は、注文キューにありません。`,
    severalOrders: (count, code) =>
      `番号${code}の注文が${count}件あります。アルファベットも言ってください。`,
    readyAlready: (code) => `${code}は、すでにできあがっています。`,
    ready: (code, left) =>
      `${code}、できあがりです。${left === 0 ? "作る注文はもうありません。" : `残りは${left}件です。`}`,
    notReadyYet: (code) =>
      `${code}は、まだできあがっていません。「${code} できました」と言ってください。`,
    handedOver: (code) => `${code}をお渡し済みにしました。`,
    whichOne: (names) => `どれですか。${names.join("、")}。`,
    noProduct: (name) => `「${name}」は焼成ページに見つかりませんでした。`,
    bakeRefused: (name) =>
      `${name}の焼成を記録できませんでした。焼成ページを確認してください。`,
    bakeRecorded: (pieces, name) =>
      `${name}を${pieces}個、記録しました。取り消すには「取り消し」と言ってください。`,
    noMenuItem: (name) => `「${name}」というメニューは見つかりませんでした。`,
    soldOutAlready: (title) => `${title}は、すでに売り切れです。`,
    soldOut: (title) =>
      `${title}を本日売り切れにしました。取り消すには「取り消し」と言ってください。`,
    bakeUndone: (pieces, name) => `${name}${pieces}個の焼成を取り消しました。`,
  },
});

export type SpokenSentences = (typeof SPOKEN_SENTENCES)[Language];

export function spokenSentences(organisationId: string): SpokenSentences {
  return SPOKEN_SENTENCES[voiceLanguageChoice(organisationId)];
}
