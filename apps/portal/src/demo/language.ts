import {
  DEFAULT_LANGUAGE,
  type Language,
  type Messages,
} from "@kiji-kinetics/std/language";

import { storedDocument } from "./preferences";

function storedLanguage(): Language {
  const document = storedDocument("language");
  return document?.area === "language"
    ? document.values.language
    : DEFAULT_LANGUAGE;
}

export const DEMO_LANGUAGE: Language = storedLanguage();

export const DEMO_LOCALE = DEMO_LANGUAGE === "ja" ? "ja-JP" : "en-US";

export function demoText<T extends object>(messages: Messages<T>): T {
  return messages[DEMO_LANGUAGE];
}

export function localText(
  english: string,
  japanese: string | undefined,
): string {
  return DEMO_LANGUAGE === "ja" ? (japanese ?? english) : english;
}
