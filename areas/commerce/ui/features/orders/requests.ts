import {
  parseOrderTimes,
  parseSalesTimeline,
  type OrderTimesWindow,
  type SalesTimeline,
} from "@purin-labs/control-api";

import { controlRead } from "@purin-labs/control/portal/control-client";
import { periodPath } from "@purin-labs/control/portal/control-paths";
import type { PeriodWindow } from "@purin-labs/ui/index";

/** The reads of the orders of a window, for the Orders page and Today. */

export async function readOrderTimes(
  organisationId: string,
  window: PeriodWindow,
  signal: AbortSignal,
): Promise<OrderTimesWindow> {
  return parseOrderTimes(
    await controlRead(
      periodPath(organisationId, "commerce/order-times", window),
      signal,
    ),
  );
}

/** What the shop sold in a window, for each half hour. */
export async function readSalesTimeline(
  organisationId: string,
  window: PeriodWindow,
  signal: AbortSignal,
): Promise<SalesTimeline> {
  return parseSalesTimeline(
    await controlRead(
      periodPath(organisationId, "commerce/sales-timeline", window),
      signal,
    ),
  );
}
