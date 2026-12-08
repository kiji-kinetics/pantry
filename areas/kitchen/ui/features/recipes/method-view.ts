/*
 * Whether the sheets show the method, kept on this device. The page is for
 * the cost of a recipe first, so a sheet hides its method until a person asks
 * for it. The choice holds for every recipe of the Organisation.
 */

function storageKey(organisationId: string): string {
  return `pantry:recipe-method-shown:${organisationId}`;
}

export function readMethodShown(organisationId: string): boolean {
  try {
    return localStorage.getItem(storageKey(organisationId)) === "1";
  } catch {
    return false;
  }
}

/** Keeps the choice; a browser that refuses storage keeps it for the visit. */
export function writeMethodShown(organisationId: string, shown: boolean): void {
  try {
    if (shown) localStorage.setItem(storageKey(organisationId), "1");
    else localStorage.removeItem(storageKey(organisationId));
  } catch {
    // The choice still holds until the page closes.
  }
}
