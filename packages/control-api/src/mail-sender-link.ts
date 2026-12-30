import { hasExactKeys, isNonBlankString, isRecord } from "@kiji-kinetics/std";

export type MailSenderLink = Readonly<{
  supplier: Readonly<{
    supplierId: string;
    name: string | null;
  }> | null;
  revision: number;
}>;

export type MailSenderLinkRequest = Readonly<{
  address: string;
  supplierId: string;
  expectedRevision: number;
}>;

export function parseMailSenderLinkRequest(
  raw: unknown,
): MailSenderLinkRequest | null {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["address", "supplierId", "expectedRevision"]) ||
    typeof raw.address !== "string" ||
    raw.address.length > 320 ||
    !isNonBlankString(raw.supplierId) ||
    raw.supplierId.length > 200 ||
    typeof raw.expectedRevision !== "number" ||
    !Number.isSafeInteger(raw.expectedRevision) ||
    raw.expectedRevision < 0
  )
    return null;
  return {
    address: raw.address,
    supplierId: raw.supplierId,
    expectedRevision: raw.expectedRevision,
  };
}

export function parseMailSenderLinkResponse(raw: unknown): MailSenderLink {
  if (
    !isRecord(raw) ||
    raw.ok !== true ||
    !isRecord(raw.link) ||
    !hasExactKeys(raw.link, ["supplier", "revision"])
  )
    throw new Error("The sender link returned an unexpected response.");
  const { supplier, revision } = raw.link;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  )
    throw new Error("The sender link returned an unexpected response.");
  if (supplier === null) return { supplier: null, revision };
  if (
    !isRecord(supplier) ||
    !hasExactKeys(supplier, ["supplierId", "name"]) ||
    !isNonBlankString(supplier.supplierId) ||
    (supplier.name !== null && typeof supplier.name !== "string")
  )
    throw new Error("The sender link returned an unexpected response.");
  return {
    supplier: { supplierId: supplier.supplierId, name: supplier.name },
    revision,
  };
}
