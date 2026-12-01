import { parsePaymentsDay, type PaymentsDay } from "@kiji-kinetics/control-api";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { periodPath } from "@kiji-kinetics/control/portal/control-paths";
import type { PeriodWindow } from "@kiji-kinetics/ui/index";

/** The Payments page's reads of the Platform. */

export async function readPayments(
  organisationId: string,
  window: PeriodWindow,
  signal: AbortSignal,
): Promise<PaymentsDay> {
  return parsePaymentsDay(
    await controlRead(
      periodPath(organisationId, "commerce/payments", window),
      signal,
    ),
  );
}
