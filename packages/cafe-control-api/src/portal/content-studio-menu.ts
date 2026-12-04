import {
  parseMenuTranslationsJson,
  type MenuDraftSnapshot,
  type MenuItem,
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
    if (
      itemTranslations === null ||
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
      ...(Object.hasOwn(item, "translations")
        ? { translations: itemTranslations }
        : {}),
    });
  }
  // The key order of `MenuDraftDoc.read`, so that two reads compare as JSON.
  return {
    title: value.title,
    ...(named && isMenuLanguage(value.sourceLanguage)
      ? { sourceLanguage: value.sourceLanguage, languages }
      : {}),
    ...(Object.hasOwn(value, "translations") ? { translations } : {}),
    sections,
    items,
  };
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
