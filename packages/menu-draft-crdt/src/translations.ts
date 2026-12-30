import {
  hasExactKeys,
  isRecord,
  isSha256Hex,
  isString,
  sha256HexSync,
} from "@kiji-kinetics/std";
import {
  isMenuLanguage,
  MENU_TRANSLATION_LIMIT,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import * as Y from "yjs";

export type MenuTranslationAuthor = "person" | "agent";

export type MenuTranslation = Readonly<{
  text: string;
  sourceDigest: string;
  by: MenuTranslationAuthor;
}>;

export type MenuTranslationState = "current" | "outdated" | "missing";

export type MenuTranslations<Field extends string> = Readonly<
  Partial<Record<MenuLanguage, Readonly<Partial<Record<Field, MenuTranslation>>>>>
>;

export function translationKey(field: string, language: MenuLanguage): string {
  return `${field}@${language}`;
}

export function parseTranslationKey(
  key: string,
): Readonly<{ field: string; language: MenuLanguage }> | null {
  const separator = key.lastIndexOf("@");
  if (separator < 1) return null;
  const language = key.slice(separator + 1);
  return isMenuLanguage(language)
    ? { field: key.slice(0, separator), language }
    : null;
}

function sourceDigest(source: string): string {
  return sha256HexSync(source);
}

export function newTranslation(
  source: string,
  text: string,
  by: MenuTranslationAuthor,
): MenuTranslation {
  return { text, sourceDigest: sourceDigest(source), by };
}

export function parseMenuTranslation(
  value: unknown,
  validText: (text: unknown) => boolean,
): MenuTranslation | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["text", "sourceDigest", "by"]) ||
    typeof value.text !== "string" ||
    value.text.length === 0 ||
    !validText(value.text) ||
    !isSha256Hex(value.sourceDigest) ||
    (value.by !== "person" && value.by !== "agent")
  )
    return null;
  return { text: value.text, sourceDigest: value.sourceDigest, by: value.by };
}

export function translationState(
  source: string,
  translation: MenuTranslation | undefined,
): MenuTranslationState {
  if (translation === undefined) return "missing";
  return translation.sourceDigest === sourceDigest(source)
    ? "current"
    : "outdated";
}

export function translatedText(
  source: string,
  translation: MenuTranslation | undefined,
): string {
  return translationState(source, translation) === "current" &&
    translation !== undefined
    ? translation.text
    : source;
}

export function readTranslations<Field extends string>(
  record: Y.Map<unknown>,
  fields: readonly Field[],
  languages: readonly MenuLanguage[],
  validText: (text: unknown) => boolean,
): MenuTranslations<Field> {
  const result: Partial<Record<MenuLanguage, Partial<Record<Field, MenuTranslation>>>> = {};
  for (const language of languages) {
    const byField: Partial<Record<Field, MenuTranslation>> = {};
    let found = false;
    for (const field of fields) {
      const translation = parseMenuTranslation(
        record.get(translationKey(field, language)),
        validText,
      );
      if (translation === null) continue;
      byField[field] = translation;
      found = true;
    }
    if (found) result[language] = byField;
  }
  return result;
}

export function writeTranslation(
  record: Y.Map<unknown>,
  field: string,
  language: MenuLanguage,
  source: string,
  text: string,
  by: MenuTranslationAuthor,
): void {
  const key = translationKey(field, language);
  if (text.length === 0) record.delete(key);
  else record.set(key, newTranslation(source, text, by));
}

export function hasOnlyKnownKeys(
  record: Y.Map<unknown>,
  known: readonly string[],
  translatable: readonly string[],
  validText: (text: unknown) => boolean,
): boolean {
  for (const [key, value] of record) {
    if (known.includes(key)) continue;
    const parsed = parseTranslationKey(key);
    if (
      parsed === null ||
      !translatable.includes(parsed.field) ||
      parseMenuTranslation(value, validText) === null
    )
      return false;
  }
  return true;
}

export function parseMenuLanguageList(
  value: unknown,
  sourceLanguage: MenuLanguage | null,
): readonly MenuLanguage[] | null {
  if (!Array.isArray(value) || value.length > MENU_TRANSLATION_LIMIT) return null;
  const languages: MenuLanguage[] = [];
  for (const language of value) {
    if (
      !isMenuLanguage(language) ||
      language === sourceLanguage ||
      languages.includes(language)
    )
      return null;
    languages.push(language);
  }
  return languages;
}

export function swapSourceLanguage(
  record: Y.Map<unknown>,
  fields: readonly string[],
  previous: MenuLanguage,
  next: MenuLanguage,
  readSource: (field: string) => string,
  writeSource: (field: string, text: string) => void,
  validText: (text: unknown) => boolean,
): void {
  for (const field of fields) {
    const oldSource = readSource(field);
    const promoted = parseMenuTranslation(
      record.get(translationKey(field, next)),
      validText,
    );
    record.delete(translationKey(field, next));
    const newSource = promoted?.text ?? oldSource;
    if (newSource !== oldSource) writeSource(field, newSource);
    writeTranslation(
      record,
      field,
      previous,
      newSource,
      oldSource,
      promoted?.by ?? "person",
    );
  }
}

export function deleteTranslations(
  record: Y.Map<unknown>,
  keep: readonly MenuLanguage[],
): void {
  for (const key of [...record.keys()]) {
    const parsed = parseTranslationKey(key);
    if (parsed !== null && !keep.includes(parsed.language)) record.delete(key);
  }
}

export function parseMenuTranslationsJson<Field extends string>(
  value: unknown,
  fields: readonly Field[],
): MenuTranslations<Field> | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const result: Partial<Record<MenuLanguage, Partial<Record<Field, MenuTranslation>>>> = {};
  for (const [language, byField] of Object.entries(value)) {
    if (!isMenuLanguage(language) || !isRecord(byField)) return null;
    const parsed: Partial<Record<Field, MenuTranslation>> = {};
    for (const [field, raw] of Object.entries(byField)) {
      const known = fields.find((candidate) => candidate === field);
      const translation = parseMenuTranslation(raw, isString);
      if (known === undefined || translation === null) return null;
      parsed[known] = translation;
    }
    result[language] = parsed;
  }
  return result;
}
