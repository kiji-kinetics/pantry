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

export type CommerceLabProviderReceipt = CommerceFlowDecisionReceipt & {
  readonly kind: "commerce_provider_receipt";
  readonly provider: "lab";
  readonly receiptId: string;
  readonly effectId: string;
  readonly actionNonce: string;
  readonly eventId: string;
  readonly resourceId: string;
  readonly projectionKind: "offer" | "commerce_order" | "fulfillment";
  readonly revision: number;
  readonly status: "settled";
  readonly observedAt: string;
};

export type CommerceShopifyProviderReceipt = CommerceFlowDecisionReceipt & {
  readonly kind: "commerce_provider_receipt";
  readonly provider: "shopify";
  readonly receiptId: string;
  readonly effectId: string;
  readonly actionNonce: string;
  readonly eventId: null;
  readonly resourceId: string;
  readonly projectionKind: "commerce_order";
  readonly revision: number;
  readonly status: "accepted" | "failed" | "indeterminate";
  readonly jobId: string | null;
  readonly jobDone: boolean | null;
  readonly errors: readonly {
    readonly field: string | null;
    readonly code: string | null;
    readonly message: string;
  }[];
  readonly observedAt: string;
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

export type CommerceProviderResource = Readonly<{
  readonly kind: "refund_attempt";
  readonly id: string;
  readonly revision: number;
}>;

/** The records that only the built-in engine keeps; no lab or Shopify receipt names one. */
const ENGINE_RECORD_KINDS = [
  "product",
  "merchant_plugin",
  "cafe_menu",
  "order_refund",
  "unplaced_capture",
  "checkout_profile",
  "webhook_subscription",
  "storefront_site_origins",
  "stock_operation",
] as const;

type EngineRecordKind = (typeof ENGINE_RECORD_KINDS)[number];

export function isEngineRecordKind(kind: unknown): kind is EngineRecordKind {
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

export type CommerceProviderReceipt =
  | CommerceLabProviderReceipt
  | CommerceShopifyProviderReceipt
  | CommerceEngineProviderReceipt;
