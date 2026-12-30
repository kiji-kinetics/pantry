import type { CommerceDatabase } from "../database.ts";
import type { CommerceOfferV1 } from "@kiji-kinetics/commerce-client";

import {
  readCurrentOfferPrice,
  readOfferResource,
  readOfferPricePolicy,
  writeDisabledOfferPricePolicy,
  writeEnabledOfferPricePolicy,
} from "../offer-price-persistence.ts";
import {
  allowedPriceRange,
  decideOfferPriceChange,
  validateEnabledPolicy,
  type OfferPriceChangeDecision,
  type OfferPricePolicy,
} from "./offer-pricing.ts";

type OfferPriceCommandRefusal = Readonly<{
  code:
    | "offer_not_found"
    | "offer_not_listed"
    | "offer_price_policy_missing"
    | "offer_price_policy_stale"
    | "offer_price_policy_invalid"
    | "offer_price_policy_disabled"
    | "offer_price_policy_currency_mismatch"
    | "offer_revision_stale"
    | "offer_price_not_positive"
    | "offer_price_movement_exceeded"
    | "offer_price_unchanged"
    | "offer_price_commit_lost";
  field?: string;
  stale?: Readonly<{
    kind: "offer" | "offer_price_policy";
    expected: number;
    actual: number;
  }>;
}>;

export type OfferPriceCommandResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; refusal: OfferPriceCommandRefusal }>;

export type OfferPricePolicyView = Readonly<{
  policy: OfferPricePolicy;
  allowedRange: Readonly<{ minimumMinor: number; maximumMinor: number }> | null;
  currentPriceMinor: number;
  currentOfferRevision: number;
  currency: string;
}>;

export function readOfferPricePolicyView(
  database: CommerceDatabase,
  merchantId: string,
  offerId: string,
): OfferPriceCommandResult<OfferPricePolicyView> {
  const offer = readCurrentOfferPrice(database, merchantId, offerId);
  if (offer === null) return refuse("offer_not_found");
  const stored = readOfferPricePolicy(database, merchantId, offerId);
  const policy: OfferPricePolicy = stored ?? {
    kind: "disabled",
    offerId,
    revision: 0,
  };
  return {
    ok: true,
    value: {
      policy,
      allowedRange:
        policy.kind === "enabled" ? allowedPriceRange(policy) : null,
      currentPriceMinor: offer.priceMinor,
      currentOfferRevision: offer.revision,
      currency: offer.currency,
    },
  };
}

export function setOfferPricePolicy(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    offerId: string;
    expectedRevision: number | null;
    maxMovementBps: number;
    occurredAt: string;
  }>,
): OfferPriceCommandResult<OfferPricePolicyView> {
  return input.database.transaction(() => {
    const offer = readCurrentOfferPrice(
      input.database,
      input.merchantId,
      input.offerId,
    );
    if (offer === null) return refuse("offer_not_found");
    if (!offer.listed) return refuse("offer_not_listed");
    const invalid = validateEnabledPolicy({
      referenceOfferRevision: offer.revision,
      referencePriceMinor: offer.priceMinor,
      currency: offer.currency,
      maxMovementBps: input.maxMovementBps,
    });
    if (invalid !== null) {
      return {
        ok: false,
        refusal: { code: "offer_price_policy_invalid", field: invalid.field },
      };
    }
    const written = writeEnabledOfferPricePolicy({
      database: input.database,
      merchantId: input.merchantId,
      offerId: input.offerId,
      expectedRevision: input.expectedRevision,
      offer,
      maxMovementBps: input.maxMovementBps,
      updatedAt: input.occurredAt,
    });
    if (!written) return refuse("offer_price_policy_stale");
    return readOfferPricePolicyView(
      input.database,
      input.merchantId,
      input.offerId,
    );
  });
}

export function disableOfferPricePolicy(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    offerId: string;
    expectedRevision: number;
    occurredAt: string;
  }>,
): OfferPriceCommandResult<OfferPricePolicyView> {
  const written = writeDisabledOfferPricePolicy({
    database: input.database,
    merchantId: input.merchantId,
    offerId: input.offerId,
    expectedRevision: input.expectedRevision,
    updatedAt: input.occurredAt,
  });
  if (!written) return refuse("offer_price_policy_stale");
  return readOfferPricePolicyView(
    input.database,
    input.merchantId,
    input.offerId,
  );
}

type AdjustOfferPriceCommand = Readonly<{
  merchantId: string;
  offerId: string;
  expectedOfferRevision: number;
  expectedPolicyRevision: number;
  proposedPriceMinor: number;
  currency: string;
}>;

export function adjustOfferPriceDecision(
  input: Readonly<{
    database: CommerceDatabase;
    command: AdjustOfferPriceCommand;
  }>,
): OfferPriceCommandResult<AdjustOfferPriceDecided> {
  const { command } = input;
  const offer = readCurrentOfferPrice(
    input.database,
    command.merchantId,
    command.offerId,
  );
  if (offer === null) return refuse("offer_not_found");
  if (!offer.listed) return refuse("offer_not_listed");
  const policy = readOfferPricePolicy(
    input.database,
    command.merchantId,
    command.offerId,
  );
  if (policy === null) return refuse("offer_price_policy_missing");
  const decided = decideOfferPriceChange({
    policy,
    request: {
      offerId: command.offerId,
      expectedOfferRevision: command.expectedOfferRevision,
      expectedPolicyRevision: command.expectedPolicyRevision,
      proposedPriceMinor: command.proposedPriceMinor,
      currency: command.currency,
    },
    currentOfferRevision: offer.revision,
    currentPriceMinor: offer.priceMinor,
    currentCurrency: offer.currency,
  });
  if (!decided.ok) {
    const { code } = decided.refusal;
    const stale =
      code === "offer_revision_stale"
        ? {
            kind: "offer" as const,
            expected: command.expectedOfferRevision,
            actual: offer.revision,
          }
        : code === "offer_price_policy_stale"
          ? {
              kind: "offer_price_policy" as const,
              expected: command.expectedPolicyRevision,
              actual: policy.revision,
            }
          : undefined;
    return {
      ok: false,
      refusal: stale === undefined ? { code } : { code, stale },
    };
  }
  const resulting = readOfferResource(
    input.database,
    command.merchantId,
    command.offerId,
  );
  if (resulting === null) return refuse("offer_not_found");
  return {
    ok: true,
    value: {
      decision: decided.decision,
      offer: {
        ...resulting,
        revision: offer.revision + 1,
        price: {
          amountMinor: decided.decision.toPriceMinor,
          currency: decided.decision.currency,
        },
      },
    },
  };
}

type AdjustOfferPriceDecided = Readonly<{
  decision: OfferPriceChangeDecision;
  offer: CommerceOfferV1;
}>;

function refuse(
  code: OfferPriceCommandRefusal["code"],
): OfferPriceCommandResult<never> {
  return { ok: false, refusal: { code } };
}
