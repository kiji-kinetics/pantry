// The translations of a menu's text (Plan 103). A translation is a sibling
// key of its source key in the same Yjs map: `title@ja` beside `title`. Its
// value is one record: the text, the digest of the source text that it
// translates and who wrote it. A later write replaces the whole record, so
// the text and its digest always agree. The menu draft and the menu boards
// share this module.
import { hasExactKeys, isRecord, isSha256Hex, sha256HexSync } from "@kiji-kinetics/std";
import {
  isMenuLanguage,
  MENU_TRANSLATION_LIMIT,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import * as Y from "yjs";

/** Who wrote a translation: a person, or Sous Chef for a person. */
export type MenuTranslationAuthor = "person" | "agent";

/** One translation of one source text. */
export type MenuTranslation = Readonly<{
  text: string;
  /** The SHA-256 digest of the source text that `text` translates. */
  sourceDigest: string;
  by: MenuTranslationAuthor;
}>;

/**
 * `current`: the translation translates the source text as it is now.
 * `outdated`: a person changed the source text after the translation.
 * `missing`: the field has no translation in that language.
 */
export type MenuTranslationState = "current" | "outdated" | "missing";

/** The translations of one record's text fields, by language and field. */
export type MenuTranslations<Field extends string> = Readonly<
  Partial<Record<MenuLanguage, Readonly<Partial<Record<Field, MenuTranslation>>>>>
>;

/** The languages of a menu: its source language and its translations. */
export type MenuLanguages = Readonly<{
  sourceLanguage: MenuLanguage | null;
  languages: readonly MenuLanguage[];
}>;

export function translationKey(field: string, language: MenuLanguage): string {
  return `${field}@${language}`;
}

/** The field and language of a translation key; null for any other key. */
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

export function sourceDigest(source: string): string {
  return sha256HexSync(source);
}

export function newTranslation(
  source: string,
  text: string,
  by: MenuTranslationAuthor,
): MenuTranslation {
  return { text, sourceDigest: sourceDigest(source), by };
}

/** A stored translation, when its text passes `validText`. */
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

/**
 * The text that a reader of a language sees: the current translation, or
 * the source text when the translation is missing or outdated (Plan 103 D6).
 */
export function translatedText(
  source: string,
  translation: MenuTranslation | undefined,
): string {
  return translationState(source, translation) === "current" &&
    translation !== undefined
    ? translation.text
    : source;
}

/** The translation of one field in one language, from a snapshot. */
export function fieldTranslation<Field extends string>(
  translations: MenuTranslations<Field> | undefined,
  language: MenuLanguage,
  field: Field,
): MenuTranslation | undefined {
  return translations?.[language]?.[field];
}

/**
 * The translations of a record's fields in the menu's languages, in the
 * order of `languages` and `fields`. A key for a language that the menu no
 * longer has stays in the document and reads as nothing.
 */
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

/**
 * Writes one translation, or deletes it for an empty text. `source` is the
 * source text now, so the digest names what the text translates.
 */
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

/** Whether every key of a record is a known key or a valid translation. */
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

/** The stored translation languages: unique, at most three, not the source. */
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

/**
 * Moves the text of each translatable field when the source language
 * changes. A translation in the new source language becomes the source text,
 * and the old source text becomes the translation in the old language. A
 * field with no translation keeps its source text, now also kept as the
 * translation in the old language, so that no reader loses a text.
 */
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

/** Deletes the translations of the languages that a menu no longer has. */
export function deleteTranslations(
  record: Y.Map<unknown>,
  keep: readonly MenuLanguage[],
): void {
  for (const key of [...record.keys()]) {
    const parsed = parseTranslationKey(key);
    if (parsed !== null && !keep.includes(parsed.language)) record.delete(key);
  }
}

/**
 * The translations of a snapshot that crossed JSON, for `fields`; null when
 * the value is not a translations object. The order of the JSON keys stays.
 */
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

function isString(value: unknown): boolean {
  return typeof value === "string";
}
