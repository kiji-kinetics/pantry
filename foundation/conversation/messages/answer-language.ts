import { DEFAULT_LANGUAGE, type Language } from "@kiji-kinetics/std/language";

const ENGLISH_LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: "English",
  ja: "Japanese",
};

export function answerLanguageInstruction(language: Language): string | null {
  if (language === DEFAULT_LANGUAGE) return null;
  const name = ENGLISH_LANGUAGE_NAMES[language];
  return [
    `Kiji Pantry note: this person chose ${name} as their language.`,
    `Write your answer in ${name}, and each text that you start for this person: a question and its choices, a title, a summary.`,
    `A short message or a message with English product names is no reason to change the language. Use another language only when the person writes whole sentences in it or asks for it.`,
    `Keep the names of products, people, brands and tools as they are written. A text for other readers, such as an email to a customer or a Slack post, keeps the language of its readers.`,
  ].join(" ");
}

export function withAnswerLanguage(
  instruction: string,
  language: Language,
): string {
  const line = answerLanguageInstruction(language);
  return line === null ? instruction : `${instruction}\n\n${line}`;
}
