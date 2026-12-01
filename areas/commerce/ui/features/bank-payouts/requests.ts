import {
  parseBankPayouts,
  type BankPayoutsWindow,
} from "@kiji-kinetics/control-api";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

/** The reads of the bank payouts, for the Payouts page and Today. */

/** The name of each provider that pays out. */
export const PAYOUT_PROVIDER_NAMES = {
  stripe: "Stripe",
  square: "Square",
} as const;

/** A local calendar day: the provider gives the day at the bank, not a time. */
export function localDay(at: number): string {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

/** The bank payouts that arrive from `from` to `to`, two local days. */
export async function readBankPayouts(
  organisationId: string,
  days: Readonly<{ from: string; to: string }>,
  signal: AbortSignal,
): Promise<BankPayoutsWindow> {
  const params = new URLSearchParams(days);
  return parseBankPayouts(
    await controlRead(
      `${controlPath(organisationId, "commerce/bank-payouts")}?${params.toString()}`,
      signal,
    ),
  );
}
