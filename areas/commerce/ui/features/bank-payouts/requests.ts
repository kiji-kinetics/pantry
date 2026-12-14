import {
  parseBankPayouts,
  type BankPayoutsWindow,
} from "@kiji-kinetics/control-api";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

/** The reads of the bank payouts, for the Payouts page and Today. */

/** The name of each provider that pays out. */
export const PAYOUT_PROVIDER_NAMES = {
  square: "Square",
} as const;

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
