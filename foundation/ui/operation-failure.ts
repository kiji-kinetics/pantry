import {
  controlRefusal,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import { errorMessage } from "@kiji-kinetics/std";
import { portalLanguage } from "./language-state";

/**
 * Why a change of an operation failed (FND-12): the words of the operation
 * in the language of the Portal, or Pantry's own sentence when it sent one.
 */
export function operationFailure(error: unknown, fallback: string): string {
  return (
    operationRefusalWords(error)?.[portalLanguage()] ??
    refusalMessage(error) ??
    errorMessage(error, fallback)
  );
}

/**
 * Whether Pantry refused the change, so that nothing changed. False when
 * nobody knows the outcome: no answer came, or the server failed.
 */
export function operationRefused(error: unknown): boolean {
  const refusal = controlRefusal(error);
  return refusal !== null && refusal.status < 500;
}
