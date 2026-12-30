import {
  hasExactKeys,
  isNonNegativeInteger,
  isRecord,
} from "@kiji-kinetics/std";

export type BrainSummary = Readonly<{
  memoriesToReview: number;
  evalsToReview: number;
}>;

export const EMPTY_BRAIN_SUMMARY: BrainSummary = {
  memoriesToReview: 0,
  evalsToReview: 0,
};

export function brainItemsToReview(summary: BrainSummary): number {
  return summary.memoriesToReview + summary.evalsToReview;
}

export function parseBrainSummaryResponse(raw: unknown): BrainSummary {
  const summary = isRecord(raw) && raw.ok === true ? raw.summary : null;
  if (
    !isRecord(summary) ||
    !hasExactKeys(summary, ["memoriesToReview", "evalsToReview"]) ||
    !isNonNegativeInteger(summary.memoriesToReview) ||
    !isNonNegativeInteger(summary.evalsToReview)
  )
    throw new Error("The Brain summary is unavailable.");
  return {
    memoriesToReview: summary.memoriesToReview,
    evalsToReview: summary.evalsToReview,
  };
}
