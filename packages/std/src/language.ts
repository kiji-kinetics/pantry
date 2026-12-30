export const LANGUAGES = ["en", "ja"] as const;

export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = "en";

export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: "English",
  ja: "日本語",
};

export function isLanguage(raw: unknown): raw is Language {
  return LANGUAGES.some((language) => language === raw);
}

export function languageFromLocale(locale: string): Language {
  return locale.toLowerCase().startsWith("ja") ? "ja" : "en";
}

export function intlLocale(language: Language, deviceLocale?: string): string {
  if (language === "ja") return "ja-JP";
  return deviceLocale !== undefined && languageFromLocale(deviceLocale) === "en"
    ? deviceLocale
    : "en";
}

export const MENU_LANGUAGES = ["en", "ja"] as const;

export type MenuLanguage = (typeof MENU_LANGUAGES)[number];

export const MENU_TRANSLATION_LIMIT = 3;

export const MENU_LANGUAGE_NAMES: Readonly<Record<MenuLanguage, string>> = {
  en: "English",
  ja: "日本語",
};

export function isMenuLanguage(raw: unknown): raw is MenuLanguage {
  return MENU_LANGUAGES.some((language) => language === raw);
}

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

export type Messages<T> = Readonly<Record<Language, T>>;

export function defineMessages<T extends object>(
  messages: Readonly<{ en: T; ja: NoInfer<T> }>,
): Messages<T> {
  return messages;
}

type ServerTexts<Sentence extends string> = Readonly<{
  text: <Chosen extends Sentence>(
    english: Chosen,
    ...values: TemplateValues<Chosen>
  ) => string;
  in: (language: Language, text: string) => string;
}>;

type TemplateNames<Template extends string> =
  Template extends `${string}{${infer Name}}${infer Rest}`
    ? Name | TemplateNames<Rest>
    : never;

type TemplateValues<Template extends string> = [
  TemplateNames<Template>,
] extends [never]
  ? []
  : [values: Readonly<Record<TemplateNames<Template>, string | number>>];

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
