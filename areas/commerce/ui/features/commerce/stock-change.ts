import {
  parseMutationResult,
  type CommerceMutationErrorV1,
} from "@kiji-kinetics/commerce-client";
import {
  controlRefusal,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { errorMessage, isRecord } from "@kiji-kinetics/std";

/** Why a stock change failed: Pantry's own sentence when it sent one. */
export function stockFailure(error: unknown, fallback: string): string {
  return refusalMessage(error) ?? errorMessage(error, fallback);
}

/**
 * The refusal of the stock engine, which changed no stock for this request.
 * Null when the outcome is unknown: no answer, or an answer with no result.
 */
export function stockRefusal(error: unknown): CommerceMutationErrorV1 | null {
  const body = controlRefusal(error)?.body;
  if (!isRecord(body) || !isRecord(body.result)) return null;
  try {
    const result = parseMutationResult(body.result);
    return result.outcome === "rejected" &&
      result.error.code !== "idempotency_conflict"
      ? result.error
      : null;
  } catch {
    return null;
  }
}
