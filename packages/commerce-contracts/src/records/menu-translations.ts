// The languages of a food-service menu (Plan 103). A menu has one source
// language and at most three translation languages. Each name and
// description keeps its source text; a translation sits beside it, and a
// reader of a language with no translation for a field sees the source text.
// A publication sends only the translations that translate the source text
// as it is now.
import { Type, type Static } from "typebox";
import {
  MENU_TRANSLATION_LIMIT,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { ImmutableArray, ReadonlyOpenObject } from "./wire-objects.ts";

export const menuLanguageSchema = Type.Union([
  Type.Literal("en"),
  Type.Literal("ja"),
]);

/** The schema names exactly the menu languages of `@kiji-kinetics/std`. */
export const MENU_LANGUAGE_SCHEMA_MATCHES: [
  Static<typeof menuLanguageSchema>,
] extends [MenuLanguage]
  ? [MenuLanguage] extends [Static<typeof menuLanguageSchema>]
    ? true
    : false
  : false = true;

/** The translation languages of a menu, not its source language. */
export const menuLanguagesSchema = ImmutableArray(menuLanguageSchema, {
  maxItems: MENU_TRANSLATION_LIMIT,
});

/** The name of a menu or a section in other languages. */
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
