import {
  factTexts,
  mayBeHeard,
  type OperationWords,
  type PendingOperation,
  type PendingOperationFact,
  type VoiceHearers,
} from "../pending-decisions.ts";
import { valueForSpeech } from "./names.ts";

type Spoken = keyof OperationWords;

export const ON_SCREEN: OperationWords = {
  en: "on your screen",
  ja: "画面に表示",
};

export const ON_YOUR_SCREEN: OperationWords = {
  en: "It is on your screen.",
  ja: "画面に表示しています。",
};

export function questionFor(
  {
    title,
    facts,
    heardBy,
  }: Pick<PendingOperation, "title" | "facts" | "heardBy">,
  hearers: VoiceHearers,
  language: Spoken,
): string {
  return mayBeHeard(heardBy, hearers)
    ? spokenQuestion({ title, facts })[language]
    : inOneBreath(
        language,
        spokenQuestion({ title, facts: [] })[language],
        ON_YOUR_SCREEN[language],
      );
}

export function inOneBreath(
  language: Spoken,
  ...sentences: readonly string[]
): string {
  return sentences.join(language === "ja" ? "" : " ");
}

export function numberedChoices(
  language: Spoken,
  choices: readonly string[],
): string {
  const end = language === "ja" ? "。" : ".";
  return inOneBreath(
    language,
    ...choices.map((choice, index) => `${String(index + 1)}: ${choice}${end}`),
  );
}

export function spokenQuestion({
  title,
  facts,
}: Pick<PendingOperation, "title" | "facts">): OperationWords {
  const parts = (language: Spoken) => [
    title[language],
    ...facts.map((fact) => spokenFact(fact, language)),
  ];
  return {
    en: parts("en")
      .map((part) => sentence(part, "."))
      .join(" "),
    ja: parts("ja")
      .map((part) => sentence(part, "。"))
      .join(""),
  };
}

const SENTENCE_END = /[.!?。！？]$/u;

function sentence(part: string, end: string): string {
  const text = part.trim();
  return SENTENCE_END.test(text) ? text : `${text}${end}`;
}

function spokenFact(fact: PendingOperationFact, language: Spoken): string {
  const label = fact.label[language];
  const value = factValue(fact, language) ?? ON_SCREEN[language];
  return language === "en" ? `${label}: ${value}` : `${label}、${value}`;
}

function factValue(
  fact: PendingOperationFact,
  language: Spoken,
): string | null {
  const { from, to } = factTexts(fact, language);
  const said = (text: string) =>
    fact.written === true
      ? valueForSpeech(text)
      : text.replaceAll(" · ", ", ");
  const after = said(to);
  const before = from === null ? null : said(from);
  if (after === null || (from !== null && before === null)) return null;
  if (before === null) return after;
  return language === "en"
    ? `${after} instead of ${before}`
    : `${after}。変更前は${before}`;
}
