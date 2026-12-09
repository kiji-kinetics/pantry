import {
  type ControlMutationIntent,
  controlMutation,
  controlSignal,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import { CONTROL_ERROR_TEXTS } from "@kiji-kinetics/control-api/portal/errors";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { CheckoutProfileMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/checkout-profiles/transport";
import type { PayoutMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/payouts/transport";

export function commerceEntityPlaneControlMutation(
  path: string,
  body: unknown,
  intent: ControlMutationIntent,
): Promise<unknown> {
  return controlMutation(path, "POST", body, undefined, intent);
}

export function supplierPayoutControlMutation(
  path: string,
  method: Parameters<PayoutMutationTransport>[1],
  body: unknown,
  intent: string,
): Promise<unknown> {
  return controlMutation(path, method, body, undefined, intent);
}

export function terminalControlMutation(
  path: string,
  method: "POST",
  body: unknown,
  intent: string,
): Promise<unknown> {
  return controlMutation(path, method, body, undefined, intent);
}

export function checkoutProfileControlMutation(
  path: string,
  method: Parameters<CheckoutProfileMutationTransport>[1],
  body: unknown,
  intent: string,
): Promise<unknown> {
  return controlMutation(path, method, body, undefined, intent);
}

export async function commerceBoardPresenceTransport(
  path: string,
  body: unknown,
): Promise<unknown> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) {
    throw new Error(CONTROL_ERROR_TEXTS[portalLanguage()].sessionExpired);
  }
  return controlSignal(path, body);
}
