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
 *   one stops the type check. `text` returns the English sentence: the answer
 *   of the server does not change.
 * - A sentence with values is a template: `"{count} trays are late."`. The
 *   server fills it with `text("{count} trays are late.", { count: 3 })`, and
 *   its type asks for each value. The Japanese template names the same
 *   values, in its own order.
 * - A screen calls `in` with the language of its person. It finds the
 *   sentence or the template that the text came from, and gives the Japanese
 *   with the same values. A value that is itself a sentence of the list is
 *   given in Japanese too. A text that the list does not have stays as it
 *   is: an older answer, or a value that is data.
 */
type ServerTexts<Sentence extends string> = Readonly<{
  text: <Chosen extends Sentence>(
    english: Chosen,
    ...values: TemplateValues<Chosen>
  ) => string;
  in: (language: Language, text: string) => string;
}>;

/** The names of the values of a template: `"{count} late"` gives "count". */
type TemplateNames<Template extends string> =
  Template extends `${string}{${infer Name}}${infer Rest}`
    ? Name | TemplateNames<Rest>
    : never;

type TemplateValues<Template extends string> = [
  TemplateNames<Template>,
] extends [never]
  ? []
  : [values: Readonly<Record<TemplateNames<Template>, string | number>>];

/** A Japanese template may use only the values of its English template. */
type CheckedTranslations<Japanese extends Record<string, string>> = {
  readonly [English in keyof Japanese]: [
    Exclude<TemplateNames<Japanese[English]>, TemplateNames<English & string>>,
  ] extends [never]
    ? Japanese[English]
    : `The Japanese names a value that ${English & string} does not have.`;
};

const PLACEHOLDER = /\{(\w+)\}/gu;

type CompiledTemplate = Readonly<{
  pattern: RegExp;
  names: readonly string[];
  japanese: string;
}>;

function fill(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replaceAll(PLACEHOLDER, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

function compileTemplate(english: string, japanese: string): CompiledTemplate {
  const names: string[] = [];
  let pattern = "";
  let last = 0;
  for (const match of english.matchAll(PLACEHOLDER)) {
    pattern += escapeRegExp(english.slice(last, match.index));
    pattern += "([\\s\\S]+?)";
    names.push(match[1] ?? "");
    last = (match.index ?? 0) + match[0].length;
  }
  pattern += escapeRegExp(english.slice(last));
  return { pattern: new RegExp(`^${pattern}$`, "u"), names, japanese };
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * `valueTexts` are other lists, whose sentences can be a value of a template
 * of this list: a chat note that names a capability, for example.
 */
export function defineServerTexts<
  const Japanese extends Record<string, string>,
>(
  japanese: Japanese & CheckedTranslations<Japanese>,
  valueTexts: readonly ServerTexts<string>[] = [],
): ServerTexts<keyof Japanese & string> {
  const sentences = new Map<string, string>();
  const templates: CompiledTemplate[] = [];
  for (const [english, translation] of Object.entries(japanese)) {
    if (/\{\w+\}/u.test(english))
      templates.push(compileTemplate(english, translation));
    else sentences.set(english, translation);
  }
  // A template with more fixed text is the closer match.
  templates.sort(
    (left, right) => right.pattern.source.length - left.pattern.source.length,
  );
  const inJapanese = (text: string, depth: number): string => {
    const sentence = sentences.get(text);
    if (sentence !== undefined) return sentence;
    if (depth > 1) return text;
    for (const template of templates) {
      const match = template.pattern.exec(text);
      if (match === null) continue;
      const values: Record<string, string> = {};
      template.names.forEach((name, index) => {
        const value = match[index + 1] ?? "";
        const own = inJapanese(value, depth + 1);
        values[name] =
          own !== value
            ? own
            : valueTexts.reduce(
                (text, list) => (text === value ? list.in("ja", value) : text),
                value,
              );
      });
      return fill(template.japanese, values);
    }
    return text;
  };
  return {
    text: (english, ...values) =>
      values[0] === undefined ? english : fill(english, values[0]),
    in: (language, text) => (language === "ja" ? inJapanese(text, 0) : text),
  };
}

/**
 * A server text in a language, from the first of `lists` that knows it. A
 * screen that shows text of several subjects passes each list, the most
 * specific first.
 */
export function serverTextIn(
  language: Language,
  text: string,
  lists: readonly ServerTexts<string>[],
): string {
  for (const list of lists) {
    const shown = list.in(language, text);
    if (shown !== text) return shown;
  }
  return text;
}
