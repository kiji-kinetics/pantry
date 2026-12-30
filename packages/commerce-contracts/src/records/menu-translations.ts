import { Type, type TSchema } from "typebox";
import {
  MENU_TRANSLATION_LIMIT,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { ImmutableArray, ReadonlyOpenObject } from "./wire-objects.ts";

const MENU_LANGUAGE_LITERALS = {
  en: Type.Literal("en"),
  ja: Type.Literal("ja"),
} as const satisfies Readonly<Record<MenuLanguage, TSchema>>;

export const menuLanguageSchema = Type.Union([
  MENU_LANGUAGE_LITERALS.en,
  MENU_LANGUAGE_LITERALS.ja,
]);

export const menuLanguagesSchema = ImmutableArray(menuLanguageSchema, {
  maxItems: MENU_TRANSLATION_LIMIT,
});

export const menuNameTranslationsSchema = ImmutableArray(
  ReadonlyOpenObject({
    language: menuLanguageSchema,
    name: Type.String({ minLength: 1 }),
  }),
  { maxItems: MENU_TRANSLATION_LIMIT },
);

export const menuEntryTranslationsSchema = ImmutableArray(
  ReadonlyOpenObject({
    language: menuLanguageSchema,
    name: Type.Optional(Type.String({ minLength: 1 })),
    description: Type.Optional(Type.String({ minLength: 1 })),
  }),
  { maxItems: MENU_TRANSLATION_LIMIT },
);
