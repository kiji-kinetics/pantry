import type { Language } from "@kiji-kinetics/std/language";

import { normalizeVoicePhrase } from "../voice.ts";
import { holdsJapaneseScript, plainWords } from "../voice-text-check.ts";
import { japaneseForm, withDigits } from "./japanese.ts";

export const WAKE_PHRASE = "Hey Sous Chef";

const SAID_FIRST =
  /^(?:(?:hey|hi|ok|okay)[\s,]+(?:sous|soo|sue|sioux)[\s-]?(?:chef|shef)[\s,.!]+|sous[\s-]?chef[,.!]\s*|(?:ヘイ|へい|ねえ)[\s、,]*スー・?シェフ[\s、。,]*|スー・?シェフ[、。,]\s*)(?=\S)/iu;

export function withoutWakePhrase(text: string): string {
  return text.replace(SAID_FIRST, "");
}

type PhraseWords = Readonly<{
  heads: Readonly<Record<"change" | "message" | "email", string>>;
  digits: Readonly<Record<3 | 5 | 6 | 7 | 9, string>>;
  join: string;
}>;

const PHRASES: Readonly<Record<Language, PhraseWords>> = {
  en: {
    heads: {
      change: "confirm change",
      message: "send message",
      email: "send email",
    },
    digits: { 3: "three", 5: "five", 6: "six", 7: "seven", 9: "nine" },
    join: " ",
  },
  ja: {
    heads: {
      change: "変更を確認",
      message: "メッセージを送信",
      email: "メールを送信",
    },
    digits: { 3: "3", 5: "5", 6: "6", 7: "7", 9: "9" },
    join: " ",
  },
};

export type PhraseHead = keyof PhraseWords["heads"];

const PHRASE_DIGITS = [3, 5, 6, 7, 9] as const;

export function voicePhrase(
  language: Language,
  head: PhraseHead,
  random: Uint8Array,
): string {
  const { heads, digits, join } = PHRASES[language];
  return [
    heads[head],
    ...Array.from(
      random,
      (byte) => digits[PHRASE_DIGITS[byte % PHRASE_DIGITS.length] ?? 3],
    ),
  ].join(join);
}

const DIGIT_READINGS: readonly (readonly [RegExp, string])[] = [
  [/さん/gu, "3"],
  [/ご/gu, "5"],
  [/ろく/gu, "6"],
  [/なな|しち/gu, "7"],
  [/きゅう|く$/gu, "9"],
];
const JAPANESE_PHRASE = /^(.*?(?:確認|送信))(.*)$/u;
const JAPANESE_END =
  /(?:で|です|でお願いします|お願いします|ください|してください)$/u;

export function heardPhrase(text: string): string {
  if (!holdsJapaneseScript(text)) return normalizeVoicePhrase(text);
  const plain = japaneseForm(text).replaceAll(" ", "");
  const match = JAPANESE_PHRASE.exec(plain);
  if (match === null) return plain;
  const [, head = "", tail = ""] = match;
  const digits = DIGIT_READINGS.reduce(
    (said, [reading, digit]) => said.replace(reading, digit),
    withDigits(tail.replace(JAPANESE_END, "").replace(/^(?:して)?の?/u, "")),
  );
  return `${head.replaceAll("を", "")} ${digits}`;
}

export function soundsLikePhrase(
  text: string,
  phrases: readonly string[],
): boolean {
  const spoken = heardPhrase(text).split(" ");
  return phrases.some((phrase) => {
    const words = heardPhrase(phrase).split(" ");
    if (holdsJapaneseScript(phrase))
      return spoken[0] === words[0] && /\d/u.test(spoken[1] ?? "");
    const noun = words[1];
    return spoken.some(
      (word, index) =>
        word === noun &&
        (index === spoken.length - 1 || /^\d+$/u.test(spoken[index + 1] ?? "")),
    );
  });
}

const YES: Readonly<Record<Language, RegExp>> = {
  en: /^(?:yes|yes please|yeah|ok|okay|confirm|do it|go ahead|correct)$/u,
  ja: /^(?:はい|ええ|うん|ok|オーケー|お願いします|はいお願いします|確認|それで|いいです|それでお願いします)$/u,
};
const NO: Readonly<Record<Language, RegExp>> = {
  en: /^(?:no|no thanks|no thank you|cancel|cancel that|stop|never mind|dont|do not|dont do it|refuse)$/u,
  ja: /^(?:いいえ|いや|違います|ちがいます|キャンセル|中止|やめて|やめます|止めて|とめて|取り消し|取消|取りやめ)(?:して)?(?:ください|下さい)?$/u,
};

function plainAnswer(text: string): string {
  return holdsJapaneseScript(text)
    ? japaneseForm(text).replaceAll(" ", "")
    : plainWords(text).replace(/\s+/gu, " ");
}

export function spokenYesOrNo(text: string): "yes" | "no" | null {
  const answer = plainAnswer(text);
  if (Object.values(YES).some((pattern) => pattern.test(answer))) return "yes";
  return Object.values(NO).some((pattern) => pattern.test(answer))
    ? "no"
    : null;
}

const CHOICES: readonly string[] = [
  "one|first|一|いち|ひと|最初",
  "two|second|to|too|二|に|ふた",
  "three|third|三|さん|みっ|みつ",
  "four|fourth|for|四|よん|よっ",
  "five|fifth|五|ご|いつ",
];
const CHOICE = new RegExp(
  `^(?:number |option |the )?(?:${CHOICES.map((words, index) => `(${words}|${String(index + 1)})`).join("|")})(?: one| please|番目?|つ目?|目)?(?:です|で|でお願いします|お願いします|にして|にします|をお願いします)?$`,
  "u",
);

export function spokenChoice(text: string): number | null {
  const match = CHOICE.exec(plainAnswer(text));
  const index =
    match === null
      ? -1
      : match.slice(1).findIndex((group) => group !== undefined);
  return index < 0 ? null : index;
}

const UNDO: Readonly<Record<Language, RegExp>> = {
  en: /^(?:please )?undo(?: that| it| the last (?:change|one|step))?(?: please)?$|^take (?:that|it) back$/u,
  ja: /^(?:今の|いまの|さっきの|それ|最後の変更)?(?:を|は)?(?:取り?消し?て?|とりけして?|(?:元|もと)に(?:戻|もど)して)(?:ください|下さい)?$/u,
};

const CARDS: Readonly<Record<Language, RegExp>> = {
  en: /^(?:please )?(?:read|show|tell)(?: me)? (?:my|the) (?:waiting )?(?:cards|approvals)(?: please)?$|^(?:what|which cards?) (?:waits?|is waiting|are waiting|do i have) for my (?:answer|approval|yes)$|^what (?:do i need to|must i|can i) (?:approve|allow|decide)$|^(?:are there )?any cards(?: for me)?$/u,
  ja: /^(?:私の)?(?:承認|回答|確認)(?:待ち|まち|マチ|町|街)(?:の?カード)?(?:を(?:読んで|教えて|見せて)|は(?:何|なに|ある|あります|ありますか|何ですか|なんですか)?)(?:ください|下さい)?$|^カードを(?:読んで|教えて)(?:ください|下さい)?$/u,
};

export function asksToUndo(text: string): boolean {
  return matches(UNDO, text);
}

export function asksForCards(text: string): boolean {
  return matches(CARDS, text);
}

function matches(
  patterns: Readonly<Record<Language, RegExp>>,
  text: string,
): boolean {
  const answer = plainAnswer(text);
  return Object.values(patterns).some((pattern) => pattern.test(answer));
}
