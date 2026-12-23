import type { VoiceRefusalCode } from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

import { voiceLanguageChoice } from "./setting";

/**
 * Each sentence that voice control speaks itself (VOX-01, Spoken answers and
 * Short commands), in the language of the commands. The voice language of the
 * device chooses the object, not the Portal's language: a baker hears the
 * language that the baker speaks. A spoken approval stays English, so its
 * sentences are not here (`session.ts`).
 */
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
    needsApproval: "This needs your approval on the screen.",
    /** After the question of a spoken command. */
    waitsOnToday: "Answer it on the Today page.",
    /** The person can answer the question with this phrase. */
    sayToConfirm: (wake: string, phrase: string) =>
      `To confirm, say ${wake}, ${phrase}.`,
    answerFailed: "That failed. Look at the screen.",
    didNotWork: "That did not work. Look at the screen.",
    /** What a member with no chat hears for speech that is no short command. */
    shortCommandsOnly: "Say a short command. For example: K-486 ready.",
    notSent: "I could not send that. Look at the screen.",
    openChat: "Open the chat, then say it again.",
    sayAgain: "Say that again.",
    chatDidNotOpen: "The chat did not open. Look at the screen.",
    chatNotReady: "The chat is not ready.",
    chatArchived: "This chat is archived.",
    waitForSend: "Wait for the current message to finish sending.",
    connectAi: "Connect an AI first.",
    /** The letters and digits of a code, letter by letter: "K486" is "K 4 8 6". */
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
    /** "Which one: Matcha financier or Matcha latte?" */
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
    nothingToUndo: "There is nothing to undo.",
    orderNoUndo: "An order does not go back. Look at the Order queue page.",
    bakeUndone: (pieces: number, name: string) =>
      `The bake of ${pieces} ${name} is undone.`,
    onSaleAgain: (title: string) => `${title} is on sale again.`,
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
    needsApproval: "画面で承認してください。",
    waitsOnToday: "「今日」のページで回答してください。",
    sayToConfirm: (wake, phrase) =>
      `確認するには、${wake}、${phrase}と言ってください。`,
    answerFailed: "失敗しました。画面を確認してください。",
    didNotWork: "うまくいきませんでした。画面を確認してください。",
    shortCommandsOnly: "短いコマンドを言ってください。例：K486 できました。",
    notSent: "送信できませんでした。画面を確認してください。",
    openChat: "チャットを開いてから、もう一度言ってください。",
    sayAgain: "もう一度言ってください。",
    chatDidNotOpen: "チャットが開きませんでした。画面を確認してください。",
    chatNotReady: "チャットの準備ができていません。",
    chatArchived: "このチャットはアーカイブ済みです。",
    waitForSend: "いまのメッセージの送信が終わるまでお待ちください。",
    connectAi: "先にAIを接続してください。",
    /** A code is spoken as the page writes it, with no hyphen: "K486". */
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
    nothingToUndo: "取り消せるものがありません。",
    orderNoUndo: "注文は元に戻せません。注文キューのページを確認してください。",
    bakeUndone: (pieces, name) => `${name}${pieces}個の焼成を取り消しました。`,
    onSaleAgain: (title) => `${title}の販売を再開しました。`,
  },
});

export type SpokenSentences = (typeof SPOKEN_SENTENCES)[Language];

/** The sentences that voice control speaks on this device, in its voice language. */
export function spokenSentences(organisationId: string): SpokenSentences {
  return SPOKEN_SENTENCES[voiceLanguageChoice(organisationId)];
}
