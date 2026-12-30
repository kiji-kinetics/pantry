import type { CommerceOfferV1 } from "@kiji-kinetics/commerce-client";

import { listOffers } from "./commerce-persistence.ts";
import type { CommerceDatabase } from "./database.ts";
import { refreshCommerceAttributeRelation } from "./entity-plane/commerce-attribute-relation.ts";
import { writeCommerceEntityRelationText } from "./entity-plane/relation-text.ts";
import type { OfferPricePolicy } from "./commerce-authority/offer-pricing.ts";

type PolicyRow = Readonly<{
  offerId: string;
  revision: number;
  lifecycle: string;
  referenceOfferRevision: number | null;
  referencePriceMinor: number | null;
  currency: string | null;
  maxMovementBps: number | null;
}>;

type OfferPriceRow = Readonly<{
  revision: number;
  amountMinor: number;
  currency: string;
  lifecycleState: string;
}>;

type CurrentOfferPrice = Readonly<{
  revision: number;
  priceMinor: number;
  currency: string;
  listed: boolean;
}>;

export function readCurrentOfferPrice(
  database: CommerceDatabase,
  merchantId: string,
  offerId: string,
): CurrentOfferPrice | null {
  const row = database
    .prepare(
      `SELECT revision, amount_minor AS amountMinor, currency,
            lifecycle_state AS lifecycleState
       FROM offer WHERE merchant_id = ? AND resource_id = ?`,
    )
    .get<OfferPriceRow>(merchantId, offerId);
  if (row === undefined) return null;
  return {
    revision: row.revision,
    priceMinor: row.amountMinor,
    currency: row.currency,
    listed: row.lifecycleState === "listed",
  };
}

export function readOfferPricePolicy(
  database: CommerceDatabase,
  merchantId: string,
  offerId: string,
): OfferPricePolicy | null {
  const row = database
    .prepare(
      `SELECT offer_id AS offerId, revision, lifecycle,
            reference_offer_revision AS referenceOfferRevision,
            reference_price_minor AS referencePriceMinor,
            currency, max_movement_bps AS maxMovementBps
       FROM offer_price_policy WHERE merchant_id = ? AND offer_id = ?`,
    )
    .get<PolicyRow>(merchantId, offerId);
  if (row === undefined) return null;
  if (
    row.lifecycle === "enabled" &&
    row.referenceOfferRevision !== null &&
    row.referencePriceMinor !== null &&
    row.currency !== null &&
    row.maxMovementBps !== null
  ) {
    return {
      kind: "enabled",
      offerId: row.offerId,
      revision: row.revision,
      referenceOfferRevision: row.referenceOfferRevision,
      referencePriceMinor: row.referencePriceMinor,
      currency: row.currency,
      maxMovementBps: row.maxMovementBps,
    };
  }
  return { kind: "disabled", offerId: row.offerId, revision: row.revision };
}

export function writeEnabledOfferPricePolicy(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    offerId: string;
    expectedRevision: number | null;
    offer: CurrentOfferPrice;
    maxMovementBps: number;
    updatedAt: string;
  }>,
): boolean {
  return writePolicy({
    ...input,
    lifecycle: "enabled",
    referenceOfferRevision: input.offer.revision,
    referencePriceMinor: input.offer.priceMinor,
    currency: input.offer.currency,
    maxMovementBps: input.maxMovementBps,
  });
}

export function writeDisabledOfferPricePolicy(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    offerId: string;
    expectedRevision: number | null;
    updatedAt: string;
  }>,
): boolean {
  return writePolicy({
    ...input,
    lifecycle: "disabled",
    referenceOfferRevision: null,
    referencePriceMinor: null,
    currency: null,
    maxMovementBps: null,
  });
}

export function commitOfferPriceChange(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    offerId: string;
    expectedOfferRevision: number;
    toPriceMinor: number;
    currency: string;
    occurredAt: string;
  }>,
): boolean {
  const updated = input.database
    .prepare(
      `UPDATE offer
        SET amount_minor = ?, revision = revision + 1, occurred_at = ?
      WHERE merchant_id = ? AND resource_id = ? AND revision = ?
        AND currency = ? AND lifecycle_state = 'listed'`,
    )
    .run(
      input.toPriceMinor,
      input.occurredAt,
      input.merchantId,
      input.offerId,
      input.expectedOfferRevision,
      input.currency,
    );
  if (updated.changes !== 1) return false;
  writeCommerceEntityRelationText(
    input.database,
    input.merchantId,
    "system",
    "offer",
    input.offerId,
    input.expectedOfferRevision + 1,
    input.occurredAt,
    input.offerId,
  );
  refreshCommerceAttributeRelation(input.database, input.merchantId);
  return true;
}

export function readOfferResource(
  database: CommerceDatabase,
  merchantId: string,
  offerId: string,
): CommerceOfferV1 | null {
  const rows = listOffers(database, merchantId);
  return rows.find((offer) => offer.id === offerId) ?? null;
}

function writePolicy(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    offerId: string;
    expectedRevision: number | null;
    lifecycle: "enabled" | "disabled";
    referenceOfferRevision: number | null;
    referencePriceMinor: number | null;
    currency: string | null;
    maxMovementBps: number | null;
    updatedAt: string;
  }>,
): boolean {
  if (input.expectedRevision === null) {
    const inserted = input.database
      .prepare(
        `INSERT OR IGNORE INTO offer_price_policy (
         merchant_id, offer_id, revision, lifecycle, reference_offer_revision,
         reference_price_minor, currency, max_movement_bps, updated_at
       ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.merchantId,
        input.offerId,
        input.lifecycle,
        input.referenceOfferRevision,
        input.referencePriceMinor,
        input.currency,
        input.maxMovementBps,
        input.updatedAt,
      );
    return refreshedAfter(input, inserted.changes === 1);
  }
  const updated = input.database
    .prepare(
      `UPDATE offer_price_policy
        SET revision = revision + 1, lifecycle = ?, reference_offer_revision = ?,
            reference_price_minor = ?, currency = ?, max_movement_bps = ?,
            updated_at = ?
      WHERE merchant_id = ? AND offer_id = ? AND revision = ?`,
    )
    .run(
      input.lifecycle,
      input.referenceOfferRevision,
      input.referencePriceMinor,
      input.currency,
      input.maxMovementBps,
      input.updatedAt,
      input.merchantId,
      input.offerId,
      input.expectedRevision,
    );
  return refreshedAfter(input, updated.changes === 1);
}

function refreshedAfter(
  input: Readonly<{ database: CommerceDatabase; merchantId: string }>,
  written: boolean,
): boolean {
  if (written)
    refreshCommerceAttributeRelation(input.database, input.merchantId);
  return written;
}
