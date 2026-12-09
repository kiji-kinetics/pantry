// The records that the five governed actions change, as the commerce engine
// holds them now (Refactor 19, step 3): a product description, a listing, an
// offer price, an order cancellation and a tracking attachment. A person's
// proposal and Sous Chef's proposal check them here, so that the approval
// signs the engine revisions that the proposal read. The engine checks the
// same revisions again at commit.
import type {
  CommerceMerchantSnapshotV1,
  CommerceProductV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceActionRequest } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import {
  commerceCanonicalResourceId,
  commerceProviderResourceId,
} from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";

export const GOVERNED_ACTION_KINDS = [
  "update_product_description",
  "publish_catalog_listing",
  "adjust_offer_price",
  "cancel_order",
  "attach_tracking",
] as const satisfies readonly CommerceActionRequest["kind"][];

type GovernedActionKind = (typeof GOVERNED_ACTION_KINDS)[number];

export type GovernedActionRequest = Variant<
  CommerceActionRequest,
  GovernedActionKind
>;

export function isGovernedActionRequest(
  request: CommerceActionRequest,
): request is GovernedActionRequest {
  return (GOVERNED_ACTION_KINDS as readonly string[]).includes(request.kind);
}

/** Why a governed proposal cannot sign the records that it names. */
type GovernedTargetError =
  | Readonly<{ code: "commerce_action_record_missing" }>
  | Readonly<{
      code: "commerce_action_revision_stale";
      expected: number;
      actual: number;
    }>
  | Readonly<{ code: "commerce_action_invalid"; field: string }>;

/** What the approval card shows of the records of a governed action. */
export type GovernedActionTarget = Readonly<{
  /** The product that the change names or sells, with its canonical id. */
  product: Readonly<{ id: string; revision: number; title: string }> | null;
  /** The offer price before a price change, in minor units. */
  fromPriceMinor: number | null;
}>;

type Revisioned = Readonly<{ id: string; revision: number }>;

/**
 * Checks each record of the request against the snapshot: it exists and is
 * at the revision that the request names. A tracking attachment also needs a
 * shipping fulfillment that waits for its first-party shipment, with the
 * shipment's label and the same tracking number.
 */
export function checkGovernedActionTarget(
  snapshot: CommerceMerchantSnapshotV1,
  request: GovernedActionRequest,
): Result<GovernedActionTarget, GovernedTargetError> {
  const { resources, merchantId } = snapshot;
  const find = <T extends Revisioned>(
    records: readonly T[],
    canonicalId: string,
  ): T | undefined => {
    const id = commerceProviderResourceId(merchantId, canonicalId);
    return id === null
      ? undefined
      : records.find((candidate) => candidate.id === id);
  };
  const product = (record: CommerceProductV1 | undefined) =>
    record === undefined
      ? null
      : {
          id: commerceCanonicalResourceId(merchantId, record.id),
          revision: record.revision,
          title: record.title,
        };
  switch (request.kind) {
    case "update_product_description": {
      const current = find(resources.products, request.productId);
      const stale = revisionError([[current, request.productRevision]]);
      return stale ?? target(product(current), null);
    }
    case "publish_catalog_listing": {
      const current = find(resources.products, request.productId);
      const stale = revisionError([
        [current, request.productRevision],
        [find(resources.variants, request.variantId), request.variantRevision],
        [find(resources.offers, request.offerId), request.offerRevision],
        [
          find(resources.salesChannels, request.salesChannelId),
          request.salesChannelRevision,
        ],
      ]);
      return stale ?? target(product(current), null);
    }
    case "adjust_offer_price": {
      const offer = find(resources.offers, request.offerId);
      const stale = revisionError([[offer, request.expectedOfferRevision]]);
      if (stale !== null || offer === undefined) return stale ?? missing();
      const variant = resources.variants.find(
        (candidate) => candidate.id === offer.variantId,
      );
      return target(
        product(
          resources.products.find(
            (candidate) => candidate.id === variant?.productId,
          ),
        ),
        offer.price.amountMinor,
      );
    }
    case "cancel_order":
      return (
        revisionError([
          [
            find(resources.orders, request.resourceId),
            request.expectedRevision,
          ],
        ]) ?? target(null, null)
      );
    case "attach_tracking": {
      const fulfillment = find(resources.fulfillments, request.fulfillmentId);
      const shipment = find(resources.shipments, request.shipmentId);
      const stale = revisionError([
        [fulfillment, request.fulfillmentRevision],
        [shipment, request.shipmentRevision],
      ]);
      if (stale !== null) return stale;
      const orderId = commerceProviderResourceId(merchantId, request.orderId);
      return fulfillment?.kind === "shipping" &&
        fulfillment.orderId === orderId &&
        fulfillment.lifecycle.state === "requested" &&
        shipment?.kind === "first_party" &&
        shipment.orderId === orderId &&
        shipment.fulfillmentId === fulfillment.id &&
        shipment.lifecycle.state === "label_purchased" &&
        shipment.lifecycle.trackingNumber === request.trackingNumber
        ? target(null, null)
        : {
            ok: false,
            error: { code: "commerce_action_invalid", field: "shipment" },
          };
    }
  }
}

/**
 * The canonical id of the order of a fulfillment, for a tracking proposal
 * that names only the fulfillment and the shipment. Null when the snapshot
 * has no such fulfillment.
 */
export function trackingOrderId(
  snapshot: CommerceMerchantSnapshotV1,
  fulfillmentId: string,
): string | null {
  const id = commerceProviderResourceId(snapshot.merchantId, fulfillmentId);
  const fulfillment = snapshot.resources.fulfillments.find(
    (candidate) => candidate.id === id,
  );
  return fulfillment === undefined
    ? null
    : commerceCanonicalResourceId(snapshot.merchantId, fulfillment.orderId);
}

/** The first record that is missing or at another revision, or null. */
function revisionError(
  records: readonly (readonly [Revisioned | undefined, number])[],
): Result<never, GovernedTargetError> | null {
  for (const [record, expected] of records) {
    if (record === undefined) return missing();
    if (record.revision !== expected)
      return {
        ok: false,
        error: {
          code: "commerce_action_revision_stale",
          expected,
          actual: record.revision,
        },
      };
  }
  return null;
}

function missing(): Result<never, GovernedTargetError> {
  return { ok: false, error: { code: "commerce_action_record_missing" } };
}

function target(
  product: GovernedActionTarget["product"],
  fromPriceMinor: number | null,
): Result<GovernedActionTarget, GovernedTargetError> {
  return { ok: true, value: { product, fromPriceMinor } };
}
