import {
  controlRefusal,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import { errorMessage } from "@kiji-kinetics/std";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * Why a stock change failed: the words of its operation, or Pantry's own
 * sentence when it sent one.
 */
export function stockFailure(error: unknown, fallback: string): string {
  return (
    operationRefusalWords(error)?.[portalLanguage()] ??
    refusalMessage(error) ??
    errorMessage(error, fallback)
  );
}

/**
 * Whether Pantry refused the change, so that no stock changed. False when
 * nobody knows the outcome: no answer came, or the server failed.
 */
export function stockRefused(error: unknown): boolean {
  const refusal = controlRefusal(error);
  return refusal !== null && refusal.status < 500;
}
