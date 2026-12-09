/*
 * The languages of Kiji Pantry's screens: the Portal and the shop pages. One
 * list, one parse and one message format serve both (Plan 101).
 *
 * A message catalogue is a TypeScript object for each language. English is
 * the source: its object gives the type, and the Japanese object must have
 * the same keys. A message is a string, or a function of its values when it
 * holds a number or a name. Japanese has no plural forms, so a plural is a
 * choice inside the English function only.
 */

export const LANGUAGES = ["en", "ja"] as const;

export type Language = (typeof LANGUAGES)[number];

/** The language of a screen before a person chooses one. */
export const DEFAULT_LANGUAGE: Language = "en";

/** The name of each language in its own script, for a language choice. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: "English",
  ja: "日本語",
};

export function isLanguage(raw: unknown): raw is Language {
  return LANGUAGES.some((language) => language === raw);
}

/** The language of a locale such as `ja-JP` or `en-AU`; English otherwise. */
export function languageFromLocale(locale: string): Language {
  return locale.toLowerCase().startsWith("ja") ? "ja" : "en";
}

/**
 * The locale of `Intl` for a language. English keeps the region of the
 * device, so that a date in Sydney reads "2 Dec 2026"; Japanese is `ja-JP`.
 */
export function intlLocale(language: Language, deviceLocale?: string): string {
  if (language === "ja") return "ja-JP";
  return deviceLocale !== undefined && languageFromLocale(deviceLocale) === "en"
    ? deviceLocale
    : "en";
}

/*
 * The languages of a shop's menu content (Plan 103): the menu, its sections,
 * its items and the text of its boards. The list is separate from the Portal
 * languages: a menu language needs only the order page's own interface text,
 * not the whole Portal.
 */
export const MENU_LANGUAGES = ["en", "ja"] as const;

export type MenuLanguage = (typeof MENU_LANGUAGES)[number];

/** A menu has one source language and at most this many translations. */
export const MENU_TRANSLATION_LIMIT = 3;

/** The name of each menu language in its own script. */
export const MENU_LANGUAGE_NAMES: Readonly<Record<MenuLanguage, string>> = {
  en: "English",
  ja: "日本語",
};

export function isMenuLanguage(raw: unknown): raw is MenuLanguage {
  return MENU_LANGUAGES.some((language) => language === raw);
}

/**
 * The first of a browser's locales (`navigator.languages`, best first) that
 * names one of `available`, or undefined.
 */
export function menuLanguageFromLocales(
  locales: readonly string[],
  available: readonly MenuLanguage[],
): MenuLanguage | undefined {
  for (const locale of locales) {
    const base = locale.toLowerCase().split("-")[0];
    const match = available.find((language) => language === base);
    if (match !== undefined) return match;
  }
  return undefined;
}

/** A message catalogue: one complete object for each language. */
export type Messages<T> = Readonly<Record<Language, T>>;

/**
 * Checks a catalogue against its English object. The Japanese object takes its
 * type from the English one, so a missing key, an extra key or a wrong value
 * stops the build.
 */
export function defineMessages<T extends object>(
  messages: Readonly<{ en: T; ja: NoInfer<T> }>,
): Messages<T> {
  return messages;
}

/**
 * Sentences that the server words and a screen shows (Plan 101). English is
 * the source and the key: the server sends the English sentence, and a screen
 * shows the sentence of its language.
 *
 * - The server marks each sentence with `text`. Its type is the list of the
 *   sentences that have a translation, so a new or a changed sentence without
 *   one stops the type check. `text` returns its argument: the answer of the
 *   server does not change.
 * - A screen calls `in` with the language of its person. A sentence that the
 *   list does not have stays as it is: an older answer, or a value that is
 *   data.
 */
export type ServerTexts<Sentence extends string> = Readonly<{
  text: <Chosen extends Sentence>(english: Chosen) => Chosen;
  in: (language: Language, text: string) => string;
}>;

export function defineServerTexts<
  const Japanese extends Record<string, string>,
>(japanese: Japanese): ServerTexts<keyof Japanese & string> {
  const translations = new Map(Object.entries(japanese));
  return {
    text: (english) => english,
    in: (language, text) =>
      language === "ja" ? (translations.get(text) ?? text) : text,
  };
}
