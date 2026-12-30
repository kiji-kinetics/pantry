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

function hasOtherScript(name: string): boolean {
  for (const character of name)
    if (/\p{L}/u.test(character) && !/\p{Script=Latin}/u.test(character))
      return true;
  return false;
}

function nameMark(name: string): string {
  let hash = 0x811c9dc5;
  for (const character of name.normalize("NFKC").trim().toLowerCase()) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export const INVOICE_REGISTRATION_NUMBER_INVALID =
  "invoice_registration_number_invalid" as const;

type InvoiceRegistrationNumberResult =
  | Readonly<{ ok: true; value: string | null }>
  | Readonly<{ ok: false; error: typeof INVOICE_REGISTRATION_NUMBER_INVALID }>;

const NUMBER_SEPARATORS = /[-\s‐-―−ーｰ]/gu;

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
