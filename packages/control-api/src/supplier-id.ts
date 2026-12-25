/**
 * The entity plane needs a stable identifier; nobody should have to invent one.
 * The supplier's own name becomes it, or null with no letter or number.
 *
 * A name in Latin letters is its own words: "Kyoto Mill" is `kyoto-mill`. A
 * name with letters of another script, such as 山田製粉, keeps its Latin
 * words and gets eight characters that stand for the whole name, so two such
 * names do not get one id.
 */
export function supplierIdFromName(displayName: string): string | null {
  const slug = displayName
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  if (!hasOtherScript(displayName))
    return slug.length === 0 ? null : slug.slice(0, 64);
  const mark = nameMark(displayName);
  return slug.length === 0
    ? `supplier-${mark}`
    : `${slug.slice(0, 55)}-${mark}`;
}

/** A letter that is not a Latin one: the slug has no place for it. */
function hasOtherScript(name: string): boolean {
  for (const character of name)
    if (/\p{L}/u.test(character) && !/\p{Script=Latin}/u.test(character))
      return true;
  return false;
}

/** Eight characters for one name, in each width and case of its letters. */
function nameMark(name: string): string {
  let hash = 0x811c9dc5;
  for (const character of name.normalize("NFKC").trim().toLowerCase()) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** The refusal of a supplier's invoice registration number. */
export const INVOICE_REGISTRATION_NUMBER_INVALID =
  "invoice_registration_number_invalid" as const;

type InvoiceRegistrationNumberResult =
  | Readonly<{ ok: true; value: string | null }>
  | Readonly<{ ok: false; error: typeof INVOICE_REGISTRATION_NUMBER_INVALID }>;

// The hyphen, the dashes, the minus sign and the long vowel mark that a
// Japanese keyboard gives for a hyphen.
const NUMBER_SEPARATORS = /[-\s‐-―−ーｰ]/gu;

/**
 * A supplier's qualified-invoice registration number (適格請求書発行事業者
 * 登録番号) in its plain form, "T" and 13 digits. It takes full-width
 * characters, a lower-case "t", spaces and hyphens, as people copy the number
 * from an invoice. An empty text or null clears the number. This checks the
 * form only: it does not ask the National Tax Agency if the number exists.
 */
export function normalizeInvoiceRegistrationNumber(
  raw: unknown,
): InvoiceRegistrationNumberResult {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string" || raw.length > 64)
    return { ok: false, error: INVOICE_REGISTRATION_NUMBER_INVALID };
  const plain = raw
    .normalize("NFKC")
    .replace(NUMBER_SEPARATORS, "")
    .toUpperCase();
  if (plain.length === 0) return { ok: true, value: null };
  return /^T[0-9]{13}$/u.test(plain)
    ? { ok: true, value: plain }
    : { ok: false, error: INVOICE_REGISTRATION_NUMBER_INVALID };
}
