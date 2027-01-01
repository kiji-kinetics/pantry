import { hasExactKeys, isNonBlankString, isRecord } from "@kiji-kinetics/std";

export type MailSenderLink = Readonly<{
  supplier: Readonly<{
    supplierId: string;
    name: string | null;
  }> | null;
}>;

export function parseMailSenderLinkResponse(raw: unknown): MailSenderLink {
  if (
    !isRecord(raw) ||
    raw.ok !== true ||
    !isRecord(raw.link) ||
    !hasExactKeys(raw.link, ["supplier"])
  )
    throw new Error("The sender link returned an unexpected response.");
  const { supplier } = raw.link;
  if (supplier === null) return { supplier: null };
  if (
    !isRecord(supplier) ||
    !hasExactKeys(supplier, ["supplierId", "name"]) ||
    !isNonBlankString(supplier.supplierId) ||
    (supplier.name !== null && typeof supplier.name !== "string")
  )
    throw new Error("The sender link returned an unexpected response.");
  return {
    supplier: { supplierId: supplier.supplierId, name: supplier.name },
  };
}
