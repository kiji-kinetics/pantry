// The languages of a food-service menu (Plan 103). A menu has one source
// language and at most three translation languages. Each name and
// description keeps its source text; a translation sits beside it, and a
// reader of a language with no translation for a field sees the source text.
// A publication sends only the translations that translate the source text
// as it is now.
import { Type, type TSchema } from "typebox";
import {
  MENU_TRANSLATION_LIMIT,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { ImmutableArray, ReadonlyOpenObject } from "./wire-objects.ts";

/** One literal for each menu language of `@kiji-kinetics/std`, no more. */
const MENU_LANGUAGE_LITERALS = {
  en: Type.Literal("en"),
  ja: Type.Literal("ja"),
} as const satisfies Readonly<Record<MenuLanguage, TSchema>>;

export const menuLanguageSchema = Type.Union([
  MENU_LANGUAGE_LITERALS.en,
  MENU_LANGUAGE_LITERALS.ja,
]);

/** The translation languages of a menu, not its source language. */
export const menuLanguagesSchema = ImmutableArray(menuLanguageSchema, {
  maxItems: MENU_TRANSLATION_LIMIT,
});

/** The name of a menu, a section, a modifier group or an option in other languages. */
export const menuNameTranslationsSchema = ImmutableArray(
  ReadonlyOpenObject({
    language: menuLanguageSchema,
    name: Type.String({ minLength: 1 }),
  }),
  { maxItems: MENU_TRANSLATION_LIMIT },
);

/** A menu entry's name and description in other languages. */
export const menuEntryTranslationsSchema = ImmutableArray(
  ReadonlyOpenObject({
    language: menuLanguageSchema,
    name: Type.Optional(Type.String({ minLength: 1 })),
    description: Type.Optional(Type.String({ minLength: 1 })),
  }),
  { maxItems: MENU_TRANSLATION_LIMIT },
);
