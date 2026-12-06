// The checks of the stored values of a menu draft: ids, texts and orders.
// The document's root records and its option groups (Plan 108) share them.
import { hasValidPlainTextShape } from "@kiji-kinetics/collaboration";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import * as Y from "yjs";

export const MENU_TEXT_LIMIT = 1_000;

export function validId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:-]{1,128}$/u.test(value);
}

export function validText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MENU_TEXT_LIMIT && hasValidPlainTextShape(value);
}

export function validSharedText(value: unknown): value is Y.Text {
  if (!(value instanceof Y.Text) || !validText(value.toString())) return false;
  for (const part of value.toDelta()) {
    if (typeof part.insert !== "string" || part.attributes !== undefined) return false;
  }
  return true;
}

export function validOrder(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
}

export function isStoredMenuLanguage(value: unknown): value is MenuLanguage {
  return value === "en" || value === "ja";
}
