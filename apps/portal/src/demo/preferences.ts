import {
  parseUserPreferenceDocument,
  type PreferenceArea,
  type UserPreferenceDocument,
} from "@kiji-kinetics/control-api";

function preferenceKey(area: PreferenceArea): string {
  return `pantry:demo:preferences:${area}`;
}

export function storedDocument(
  area: PreferenceArea,
): UserPreferenceDocument | null {
  try {
    const raw = localStorage.getItem(preferenceKey(area));
    const parsed =
      raw === null ? null : parseUserPreferenceDocument(JSON.parse(raw));
    if (parsed?.ok === true && parsed.value.area === area) return parsed.value;
  } catch {}
  return null;
}

export function storeDocument(document: UserPreferenceDocument): void {
  try {
    localStorage.setItem(
      preferenceKey(document.area),
      JSON.stringify(document),
    );
  } catch {}
}
