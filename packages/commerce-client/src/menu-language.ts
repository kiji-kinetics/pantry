// The languages of a food-service menu (Plan 103): the source language of
// its names, its translation languages and the translations themselves. One
// buyer catalog carries every language, so a cached catalog serves each
// buyer, and a change of language reads nothing again.
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import type {
  CommerceBuyerMenuEntryV1,
  CommerceBuyerMenuV1,
  CommerceBuyerModifierGroupV1,
} from "./storefront-client.ts";

/** The name of a menu, a section, a modifier group or an option in another language. */
export type CommerceMenuNameTranslationV1 = Readonly<{
  language: MenuLanguage;
  name: string;
}>;

/**
 * A menu entry's name and description in another language. A field that
 * has no current translation is absent, and a buyer sees its source text.
 */
export type CommerceMenuEntryTranslationV1 = Readonly<{
  language: MenuLanguage;
  name?: string;
  description?: string;
}>;

/** The language fields of a menu; all absent for a menu in one language. */
export type CommerceMenuLanguageFieldsV1 = Readonly<{
  sourceLanguage?: MenuLanguage;
  languages?: readonly MenuLanguage[];
  translations?: readonly CommerceMenuNameTranslationV1[];
}>;

/**
 * The languages in which a buyer can read a menu, its source language
 * first. Empty when nobody named the menu's language.
 */
export function buyerMenuLanguages(
  menu: CommerceMenuLanguageFieldsV1,
): readonly MenuLanguage[] {
  return menu.sourceLanguage === undefined
    ? []
    : [menu.sourceLanguage, ...(menu.languages ?? [])];
}

/**
 * The menu with its names and descriptions in `language`: each translation
 * that the menu has, and the source text for every other field. The names
 * of the modifier groups and their options follow the same rule.
 */
export function localizeBuyerMenu(
  menu: CommerceBuyerMenuV1,
  language: MenuLanguage,
): CommerceBuyerMenuV1 {
  if (!(menu.languages ?? []).includes(language)) return menu;
  return {
    ...menu,
    name: translatedName(menu.translations, language) ?? menu.name,
    sections: menu.sections.map((section) => ({
      ...section,
      name: translatedName(section.translations, language) ?? section.name,
    })),
    entries: menu.entries.map(localizeEntry.bind(null, language)),
  };
}

function localizeEntry(
  language: MenuLanguage,
  entry: CommerceBuyerMenuEntryV1,
): CommerceBuyerMenuEntryV1 {
  const translation = entry.translations?.find(
    (candidate) => candidate.language === language,
  );
  return {
    ...entry,
    ...(translation?.name === undefined ? {} : { name: translation.name }),
    ...(translation?.description === undefined
      ? {}
      : { description: translation.description }),
    modifierGroups: entry.modifierGroups.map(
      localizeModifierGroup.bind(null, language),
    ),
  };
}

function localizeModifierGroup(
  language: MenuLanguage,
  group: CommerceBuyerModifierGroupV1,
): CommerceBuyerModifierGroupV1 {
  return {
    ...group,
    name: translatedName(group.translations, language) ?? group.name,
    options: group.options.map((option) => ({
      ...option,
      name: translatedName(option.translations, language) ?? option.name,
    })),
  };
}

function translatedName(
  translations: readonly CommerceMenuNameTranslationV1[] | undefined,
  language: MenuLanguage,
): string | undefined {
  return translations?.find((candidate) => candidate.language === language)
    ?.name;
}
