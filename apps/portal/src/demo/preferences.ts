import {
  parseUserPreferenceDocument,
  type PreferenceArea,
  type UserPreferenceDocument,
} from "@kiji-kinetics/control-api";

/*
 * The preferences of the demo person in the tab's storage: the theme, the
 * chat widths and the language. A choice stays after a reload. This file
 * imports no demo file, so `language.ts` can read the language before the
 * shop starts.
 */
function preferenceKey(area: PreferenceArea): string {
  return `pantry:demo:preferences:${area}`;
}

/** The stored document of an area; null when the tab has none. */
export function storedDocument(
  area: PreferenceArea,
): UserPreferenceDocument | null {
  try {
    const raw = localStorage.getItem(preferenceKey(area));
    const parsed =
      raw === null ? null : parseUserPreferenceDocument(JSON.parse(raw));
    if (parsed?.ok === true && parsed.value.area === area) return parsed.value;
  } catch {
    // A demo without storage keeps the choice in the tab.
  }
  return null;
}

export function storeDocument(document: UserPreferenceDocument): void {
  try {
    localStorage.setItem(
      preferenceKey(document.area),
      JSON.stringify(document),
    );
  } catch {
    // The answer still carries the choice for this tab.
  }
}
