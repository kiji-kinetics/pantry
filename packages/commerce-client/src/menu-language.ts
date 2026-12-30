import type { MenuLanguage } from "@kiji-kinetics/std/language";
import type {
  CommerceBuyerMenuEntryV1,
  CommerceBuyerMenuV1,
  CommerceBuyerModifierGroupV1,
} from "./storefront-client.ts";

export type CommerceMenuNameTranslationV1 = Readonly<{
  language: MenuLanguage;
  name: string;
}>;

export type CommerceMenuEntryTranslationV1 = Readonly<{
  language: MenuLanguage;
  name?: string;
  description?: string;
}>;

export type CommerceMenuLanguageFieldsV1 = Readonly<{
  sourceLanguage?: MenuLanguage;
  languages?: readonly MenuLanguage[];
  translations?: readonly CommerceMenuNameTranslationV1[];
}>;

export function buyerMenuLanguages(
  menu: CommerceMenuLanguageFieldsV1,
): readonly MenuLanguage[] {
  return menu.sourceLanguage === undefined
    ? []
    : [menu.sourceLanguage, ...(menu.languages ?? [])];
}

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
