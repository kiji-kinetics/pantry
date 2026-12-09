import { DEFAULT_LANGUAGE, type Language } from "@kiji-kinetics/std/language";

/** The English name of each language, for an instruction to the model. */
const ENGLISH_LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: "English",
  ja: "Japanese",
};

/**
 * The line of a turn that gives Sous Chef the language of the person (Plan
 * 101, D8), or null for the default language.
 *
 * The model already answers in the language of a message. The line matters
 * for a short message, a message with English product names, and each text
 * that the agent starts: a question, a title, a summary. English gets no
 * line, so a turn of a person who chose nothing is the turn it was before.
 *
 * The line is part of the turn's text, not of the system prompt: a thread in
 * Slack has several authors, and a Session keeps the instructions that it
 * started with.
 */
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

/** A turn's text with the language line of its person after it. */
export function withAnswerLanguage(
  instruction: string,
  language: Language,
): string {
  const line = answerLanguageInstruction(language);
  return line === null ? instruction : `${instruction}\n\n${line}`;
}
