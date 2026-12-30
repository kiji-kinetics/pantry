import {
  controlRefusal,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import { errorMessage } from "@kiji-kinetics/std";
import { portalLanguage } from "./language-state";

export function operationFailure(error: unknown, fallback: string): string {
  return (
    operationRefusalWords(error)?.[portalLanguage()] ??
    refusalMessage(error) ??
    errorMessage(error, fallback)
  );
}

export function operationRefused(error: unknown): boolean {
  const refusal = controlRefusal(error);
  return refusal !== null && refusal.status < 500;
}
