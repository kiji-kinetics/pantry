import {
  NonNegativeInteger,
  OpenObject,
  parseContract,
  type ContractDecodeResult,
  type ContractRejection,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import type { TLocalizedValidationError } from "typebox/error";

export const commerceSnapshotRevisionSchema = Type.Unsafe<
  number & { readonly __brand: "CommerceSnapshotRevision" }
>(NonNegativeInteger);
export const commerceQueryFingerprintSchema = Type.Unsafe<
  string & { readonly __brand: "CommerceQueryFingerprint" }
>(
  textLimit(
    Type.String({ minLength: 64, maxLength: 64, pattern: "^[0-9a-fA-F]{64}$" }),
  ),
);
export const commerceQuerySemanticsVersionSchema = Type.Literal("v1");
export const commerceOrderingVersionSchema = Type.Literal("v1");
/** The snapshot of a read: the merchant revision of the commerce engine. */
export const commerceReadWatermarkSchema = OpenObject({
  kind: Type.Literal("commerce_native"),
  merchantRevision: commerceSnapshotRevisionSchema,
});

export type CommerceSnapshotRevision = Static<
  typeof commerceSnapshotRevisionSchema
>;
type CommerceQueryFingerprint = Static<typeof commerceQueryFingerprintSchema>;
export type CommerceReadWatermark = Static<typeof commerceReadWatermarkSchema>;

export function parseCommerceReadWatermark(
  value: unknown,
): ContractDecodeResult<CommerceReadWatermark> {
  const parsed = parseContract(
    commerceReadWatermarkSchema,
    value,
    invalidShape,
  );
  if (!parsed.ok) return parsed;
  const watermark = parsed.value;
  return {
    ok: true,
    value: {
      kind: watermark.kind,
      merchantRevision: watermark.merchantRevision,
    },
  };
}

// Deserialization validates the fingerprint without rewriting its case.
// Newly computed fingerprints already use lowercase hexadecimal.
export function parseCommerceQueryFingerprint(
  value: unknown,
): ContractDecodeResult<CommerceQueryFingerprint> {
  return parseContract(
    commerceQueryFingerprintSchema,
    value,
    invalidFingerprint,
  );
}

function invalidShape(): ContractRejection {
  return { code: "parse", reason: "invalid commerce watermark", details: null };
}

function invalidFingerprint(
  issue: TLocalizedValidationError,
): ContractRejection {
  if (issue.keyword === "type")
    return { code: "parse", reason: "fingerprint must be text", details: null };
  return {
    code: "invalid_identity",
    reason: "invalid commerce query fingerprint",
    details: { field: "commerce_query_fingerprint" },
  };
}
