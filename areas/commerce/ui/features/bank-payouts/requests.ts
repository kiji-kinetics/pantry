import {
  parseBankPayouts,
  type BankPayoutsWindow,
} from "@kiji-kinetics/control-api";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

export const PAYOUT_PROVIDER_NAMES = {
  square: "Square",
} as const;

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
