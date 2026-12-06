import {
  parseMenuTranslationsJson,
  parseOptionStock,
  type MenuDraftSnapshot,
  type MenuItem,
  type MenuOption,
  type MenuOptionGroup,
  type MenuSection,
} from "@kiji-kinetics/menu-draft-crdt";
import { isNonNegativeInteger, isPositiveInteger, isRecord } from "@kiji-kinetics/std";
import { isMenuLanguage, type MenuLanguage } from "@kiji-kinetics/std/language";

export type MenuDraftReview = Readonly<{
  reviewId: string;
  documentId: "cafe-menu";
  documentRevision: number;
  reviewedAt: number;
  draft: MenuDraftSnapshot;
}>;

export function parseMenuReview(value: unknown): MenuDraftReview | null {
  if (!isRecord(value) || value.ok !== true || !isRecord(value.value))
    return null;
  const review = value.value;
  if (
    typeof review.reviewId !== "string" ||
    review.documentId !== "cafe-menu" ||
    !isPositiveInteger(review.documentRevision) ||
    !isPositiveInteger(review.reviewedAt)
  )
    return null;
  const draft = parseMenuSnapshot(review.draft);
  return draft === null
    ? null
    : {
        reviewId: review.reviewId,
        documentId: "cafe-menu",
        documentRevision: review.documentRevision,
        reviewedAt: review.reviewedAt,
        draft,
      };
}

export function parseMenuSnapshot(value: unknown): MenuDraftSnapshot | null {
  if (
    !isRecord(value) ||
    typeof value.title !== "string" ||
    !Array.isArray(value.sections) ||
    !Array.isArray(value.items)
  ) {
    return null;
  }
  const named = Object.hasOwn(value, "sourceLanguage");
  if (named && !isMenuLanguage(value.sourceLanguage)) return null;
  const languages = parseLanguages(value.languages);
  const translations = parseMenuTranslationsJson(value.translations, ["title"]);
  if (languages === null || translations === null) return null;
  const sections: MenuSection[] = [];
  for (const section of value.sections) {
    const sectionTranslations = isRecord(section)
      ? parseMenuTranslationsJson(section.translations, ["title"])
      : null;
    if (
      !isRecord(section) ||
      typeof section.id !== "string" ||
      typeof section.title !== "string" ||
      !isNonNegativeInteger(section.order) ||
      sectionTranslations === null
    )
      return null;
    sections.push({
      id: section.id,
      title: section.title,
      order: section.order,
      ...(Object.hasOwn(section, "translations")
        ? { translations: sectionTranslations }
        : {}),
    });
  }
  const items: MenuItem[] = [];
  for (const item of value.items) {
    const itemTranslations = isRecord(item)
      ? parseMenuTranslationsJson(item.translations, ["displayName", "description"])
      : null;
    const optionGroupIds = isRecord(item) ? parseIds(item.optionGroupIds) : null;
    if (
      itemTranslations === null ||
      optionGroupIds === null ||
      !isRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.productId !== "string" ||
      typeof item.displayName !== "string" ||
      typeof item.description !== "string" ||
      !isRecord(item.placement) ||
      typeof item.placement.sectionId !== "string" ||
      !isNonNegativeInteger(item.placement.order)
    )
      return null;
    items.push({
      id: item.id,
      productId: item.productId,
      displayName: item.displayName,
      description: item.description,
      placement: {
        sectionId: item.placement.sectionId,
        order: item.placement.order,
      },
      ...(Object.hasOwn(item, "optionGroupIds") ? { optionGroupIds } : {}),
      ...(Object.hasOwn(item, "translations")
        ? { translations: itemTranslations }
        : {}),
    });
  }
  const optionGroups = Object.hasOwn(value, "optionGroups")
    ? parseOptionGroups(value.optionGroups)
    : [];
  if (optionGroups === null) return null;
  // The key order of `MenuDraftDoc.read`, so that two reads compare as JSON.
  return {
    title: value.title,
    ...(named && isMenuLanguage(value.sourceLanguage)
      ? { sourceLanguage: value.sourceLanguage, languages }
      : {}),
    ...(Object.hasOwn(value, "translations") ? { translations } : {}),
    sections,
    items,
    ...(Object.hasOwn(value, "optionGroups") ? { optionGroups } : {}),
  };
}

/** Plan 108: the option groups, in the key order of `MenuDraftDoc.read`. */
function parseOptionGroups(value: unknown): readonly MenuOptionGroup[] | null {
  if (!Array.isArray(value)) return null;
  const groups: MenuOptionGroup[] = [];
  for (const group of value) {
    if (
      !isRecord(group) ||
      typeof group.id !== "string" ||
      typeof group.name !== "string" ||
      !isNonNegativeInteger(group.order) ||
      !isNonNegativeInteger(group.minimum) ||
      !isPositiveInteger(group.maximum) ||
      !Array.isArray(group.options)
    )
      return null;
    const translations = parseMenuTranslationsJson(group.translations, ["name"]);
    if (translations === null) return null;
    const options: MenuOption[] = [];
    for (const option of group.options) {
      const optionTranslations = isRecord(option)
        ? parseMenuTranslationsJson(option.translations, ["name"])
        : null;
      // Phase 3: the stock effect, when the option has one in the draft.
      const stock =
        isRecord(option) && Object.hasOwn(option, "stock")
          ? parseOptionStock(option.stock)
          : undefined;
      if (
        optionTranslations === null ||
        stock === null ||
        !isRecord(option) ||
        typeof option.id !== "string" ||
        typeof option.name !== "string" ||
        !isNonNegativeInteger(option.price) ||
        !isNonNegativeInteger(option.order)
      )
        return null;
      options.push({
        id: option.id,
        name: option.name,
        price: option.price,
        order: option.order,
        ...(stock === undefined ? {} : { stock }),
        ...(Object.hasOwn(option, "translations")
          ? { translations: optionTranslations }
          : {}),
      });
    }
    groups.push({
      id: group.id,
      name: group.name,
      order: group.order,
      minimum: group.minimum,
      maximum: group.maximum,
      options,
      ...(Object.hasOwn(group, "translations") ? { translations } : {}),
    });
  }
  return groups;
}

function parseIds(value: unknown): readonly string[] | null {
  if (value === undefined) return [];
  return Array.isArray(value) && value.every((id) => typeof id === "string")
    ? value
    : null;
}

function parseLanguages(value: unknown): readonly MenuLanguage[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const languages: MenuLanguage[] = [];
  for (const language of value) {
    if (!isMenuLanguage(language)) return null;
    languages.push(language);
  }
  return languages;
}
