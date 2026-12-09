import {
  hasExactKeys,
  isRecord,
  isSha256Hex,
  positiveIntegerOrNull,
} from "@kiji-kinetics/std";

/**
 * The receipt of a commerce provider effect, as the action ledger, the actor
 * relocation and the Case store it. It names no commerce package, so the
 * foundation can read it until the commerce area gives a port (Refactor 17,
 * steps A1.7 and A1.8).
 */
type CommerceFlowDecisionReceipt = {
  readonly flowBindingDigest: string;
  readonly decisionDigest: string;
};

type CommerceProviderReceiptFields = CommerceFlowDecisionReceipt & {
  readonly kind: "commerce_provider_receipt";
  readonly provider: "commerce";
  readonly receiptId: string;
  readonly effectId: string;
  readonly actionNonce: string;
  readonly eventId: string;
  readonly resourceId: string;
  readonly revision: number;
  readonly status: "accepted";
  readonly merchantId: string;
  readonly merchantRevision: number;
  readonly observedAt: string;
};

/**
 * The engine record that the receipt of an order action names: the refund
 * attempt that the action started, or the order itself for a cancellation
 * that returns no money (a counter sale that is refunded already).
 */
type CommerceProviderResource = Readonly<{
  readonly kind: "refund_attempt" | "commerce_order";
  readonly id: string;
  readonly revision: number;
}>;

/** The records that only the built-in engine keeps. */
const ENGINE_RECORD_KINDS = [
  "product",
  "cafe_menu",
  "order_refund",
  "unplaced_capture",
  "checkout_profile",
  "stock_operation",
] as const;

type EngineRecordKind = (typeof ENGINE_RECORD_KINDS)[number];

function isEngineRecordKind(kind: unknown): kind is EngineRecordKind {
  return (ENGINE_RECORD_KINDS as readonly unknown[]).includes(kind);
}

export type CommerceEngineProviderReceipt =
  | (CommerceProviderReceiptFields & {
      readonly projectionKind: "offer" | "fulfillment" | EngineRecordKind;
      readonly providerResource?: never;
    })
  | (CommerceProviderReceiptFields & {
      readonly projectionKind: "commerce_order";
      readonly providerResource: CommerceProviderResource;
    });

export type CommerceProviderReceipt = CommerceEngineProviderReceipt;

/**
 * Reads a stored receipt of a governed commerce action: the action ledger
 * keeps it as the provider result, and a relocation admin and the Portal read
 * it back. Null when the value is not a receipt.
 */
export function readCommerceProviderReceipt(
  raw: unknown,
): CommerceProviderReceipt | null {
  if (
    !isRecord(raw) ||
    raw.kind !== "commerce_provider_receipt" ||
    typeof raw.provider !== "string" ||
    typeof raw.receiptId !== "string" ||
    typeof raw.effectId !== "string" ||
    typeof raw.actionNonce !== "string" ||
    typeof raw.eventId !== "string" ||
    typeof raw.resourceId !== "string" ||
    (raw.projectionKind !== "offer" &&
      raw.projectionKind !== "commerce_order" &&
      raw.projectionKind !== "fulfillment" &&
      !isEngineRecordKind(raw.projectionKind)) ||
    typeof raw.revision !== "number" ||
    !Number.isSafeInteger(raw.revision) ||
    raw.revision < 1 ||
    typeof raw.observedAt !== "string" ||
    !isSha256Hex(raw.flowBindingDigest) ||
    !isSha256Hex(raw.decisionDigest)
  ) {
    return null;
  }
  if (
    raw.provider === "commerce" &&
    raw.status === "accepted" &&
    typeof raw.merchantId === "string" &&
    typeof raw.merchantRevision === "number" &&
    Number.isSafeInteger(raw.merchantRevision) &&
    raw.merchantRevision > 0
  ) {
    if (
      (raw.projectionKind === "offer" ||
        raw.projectionKind === "fulfillment" ||
        isEngineRecordKind(raw.projectionKind)) &&
      !Object.prototype.hasOwnProperty.call(raw, "providerResource")
    ) {
      return {
        kind: "commerce_provider_receipt",
        provider: "commerce",
        receiptId: raw.receiptId,
        effectId: raw.effectId,
        actionNonce: raw.actionNonce,
        flowBindingDigest: raw.flowBindingDigest,
        decisionDigest: raw.decisionDigest,
        eventId: raw.eventId,
        resourceId: raw.resourceId,
        projectionKind: raw.projectionKind,
        revision: raw.revision,
        status: "accepted",
        merchantId: raw.merchantId,
        merchantRevision: raw.merchantRevision,
        observedAt: raw.observedAt,
      };
    }
    if (
      raw.projectionKind !== "commerce_order" ||
      !isCommerceProviderResource(raw.providerResource)
    ) {
      return null;
    }
    return {
      kind: "commerce_provider_receipt",
      provider: "commerce",
      receiptId: raw.receiptId,
      effectId: raw.effectId,
      actionNonce: raw.actionNonce,
      flowBindingDigest: raw.flowBindingDigest,
      decisionDigest: raw.decisionDigest,
      eventId: raw.eventId,
      resourceId: raw.resourceId,
      projectionKind: "commerce_order",
      revision: raw.revision,
      status: "accepted",
      merchantId: raw.merchantId,
      merchantRevision: raw.merchantRevision,
      providerResource: raw.providerResource,
      observedAt: raw.observedAt,
    };
  }
  return null;
}

function isCommerceProviderResource(
  value: unknown,
): value is CommerceProviderResource {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["kind", "id", "revision"]) &&
    (value.kind === "refund_attempt" || value.kind === "commerce_order") &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    value.id.length <= 256 &&
    positiveIntegerOrNull(value.revision) !== null
  );
}
