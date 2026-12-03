import {
  DEFAULT_LANGUAGE,
  type Language,
  type Messages,
} from "@kiji-kinetics/std/language";

import { storedDocument } from "./preferences";

/*
 * The language of the demo shop. The demo builds its shop when the tab
 * starts, in the language that the demo person chose. A change of the
 * language starts the tab again (`backend.ts`), so all records of a tab have
 * one language. IDs, amounts, times and the seeds of the generators are the
 * same in both languages, so the same day gives the same orders.
 */
function storedLanguage(): Language {
  const document = storedDocument("language");
  return document?.area === "language"
    ? document.values.language
    : DEFAULT_LANGUAGE;
}

export const DEMO_LANGUAGE: Language = storedLanguage();

/** The locale of the texts that the demo writes, such as a weekday. */
export const DEMO_LOCALE = DEMO_LANGUAGE === "ja" ? "ja-JP" : "en-US";

/** The texts of a catalogue in the demo person's language. */
export function demoText<T extends object>(messages: Messages<T>): T {
  return messages[DEMO_LANGUAGE];
}

/**
 * The text of a record in the demo person's language. The Japanese comes
 * from a list of the demo, keyed by the record's ID; English is the record's
 * own text, and the fallback for an ID that the list lacks.
 */
export function localText(
  english: string,
  japanese: string | undefined,
): string {
  return DEMO_LANGUAGE === "ja" ? (japanese ?? english) : english;
}
