import type { Variant } from "@kiji-kinetics/type-utils";
import { isPositiveInteger } from "@kiji-kinetics/std";

export type OfferPricePolicy =
  | Readonly<{ kind: "disabled"; offerId: string; revision: number }>
  | Readonly<{
      kind: "enabled";
      offerId: string;
      revision: number;
      referenceOfferRevision: number;
      referencePriceMinor: number;
      currency: string;
      maxMovementBps: number;
    }>;

const MAX_MOVEMENT_BPS = 10_000;
const BPS_SCALE = 10_000;

type OfferPriceChangeRequest = Readonly<{
  offerId: string;
  expectedOfferRevision: number;
  expectedPolicyRevision: number;
  proposedPriceMinor: number;
  currency: string;
}>;

type OfferPriceChangeRefusal = Readonly<{
  code:
    | "offer_price_policy_disabled"
    | "offer_price_policy_stale"
    | "offer_price_policy_currency_mismatch"
    | "offer_revision_stale"
    | "offer_price_not_positive"
    | "offer_price_movement_exceeded"
    | "offer_price_unchanged";
}>;

export type OfferPriceChangeDecision = Readonly<{
  offerId: string;
  fromPriceMinor: number;
  toPriceMinor: number;
  currency: string;
  changeFromCurrentMinor: number;
  changeFromReferenceMinor: number;
  movementFromReferenceBps: number;
  maxMovementBps: number;
  referencePriceMinor: number;
  policyRevision: number;
  offerRevision: number;
}>;

type OfferPriceChangeResult =
  | Readonly<{ ok: true; decision: OfferPriceChangeDecision }>
  | Readonly<{ ok: false; refusal: OfferPriceChangeRefusal }>;

export function decideOfferPriceChange(
  input: Readonly<{
    policy: OfferPricePolicy;
    request: OfferPriceChangeRequest;
    currentOfferRevision: number;
    currentPriceMinor: number;
    currentCurrency: string;
  }>,
): OfferPriceChangeResult {
  const { policy, request } = input;
  if (policy.kind === "disabled") return refuse("offer_price_policy_disabled");
  if (policy.revision !== request.expectedPolicyRevision)
    return refuse("offer_price_policy_stale");
  if (input.currentOfferRevision !== request.expectedOfferRevision) {
    return refuse("offer_revision_stale");
  }
  if (
    policy.currency !== request.currency ||
    input.currentCurrency !== request.currency
  ) {
    return refuse("offer_price_policy_currency_mismatch");
  }
  if (
    !isPositiveInteger(request.proposedPriceMinor) ||
    !isPositiveInteger(policy.referencePriceMinor) ||
    !isPositiveInteger(input.currentPriceMinor)
  ) {
    return refuse("offer_price_not_positive");
  }
  if (request.proposedPriceMinor === input.currentPriceMinor) {
    return refuse("offer_price_unchanged");
  }
  const changeFromReferenceMinor =
    request.proposedPriceMinor - policy.referencePriceMinor;
  const movement = Math.abs(changeFromReferenceMinor);
  if (
    movement * BPS_SCALE >
    policy.referencePriceMinor * policy.maxMovementBps
  ) {
    return refuse("offer_price_movement_exceeded");
  }
  return {
    ok: true,
    decision: {
      offerId: policy.offerId,
      fromPriceMinor: input.currentPriceMinor,
      toPriceMinor: request.proposedPriceMinor,
      currency: request.currency,
      changeFromCurrentMinor:
        request.proposedPriceMinor - input.currentPriceMinor,
      changeFromReferenceMinor,
      movementFromReferenceBps: Math.floor(
        (movement * BPS_SCALE) / policy.referencePriceMinor,
      ),
      maxMovementBps: policy.maxMovementBps,
      referencePriceMinor: policy.referencePriceMinor,
      policyRevision: policy.revision,
      offerRevision: input.currentOfferRevision,
    },
  };
}

export function allowedPriceRange(
  policy: Pick<
    Variant<OfferPricePolicy, "enabled">,
    "referencePriceMinor" | "maxMovementBps"
  >,
): Readonly<{ minimumMinor: number; maximumMinor: number }> {
  const span = Math.floor(
    (policy.referencePriceMinor * policy.maxMovementBps) / BPS_SCALE,
  );
  return {
    minimumMinor: Math.max(1, policy.referencePriceMinor - span),
    maximumMinor: policy.referencePriceMinor + span,
  };
}

type OfferPricePolicyInvalid = Readonly<{
  code: "offer_price_policy_invalid";
  field:
    | "referencePriceMinor"
    | "maxMovementBps"
    | "currency"
    | "referenceOfferRevision";
}>;

export function validateEnabledPolicy(
  input: Readonly<{
    referenceOfferRevision: number;
    referencePriceMinor: number;
    currency: string;
    maxMovementBps: number;
  }>,
): OfferPricePolicyInvalid | null {
  if (
    !Number.isSafeInteger(input.referenceOfferRevision) ||
    input.referenceOfferRevision <= 0
  ) {
    return {
      code: "offer_price_policy_invalid",
      field: "referenceOfferRevision",
    };
  }
  if (!isPositiveInteger(input.referencePriceMinor)) {
    return { code: "offer_price_policy_invalid", field: "referencePriceMinor" };
  }
  if (!/^[A-Z]{3}$/u.test(input.currency)) {
    return { code: "offer_price_policy_invalid", field: "currency" };
  }
  if (
    !Number.isSafeInteger(input.maxMovementBps) ||
    input.maxMovementBps < 0 ||
    input.maxMovementBps > MAX_MOVEMENT_BPS
  ) {
    return { code: "offer_price_policy_invalid", field: "maxMovementBps" };
  }
  return null;
}

function refuse(code: OfferPriceChangeRefusal["code"]): OfferPriceChangeResult {
  return { ok: false, refusal: { code } };
}
