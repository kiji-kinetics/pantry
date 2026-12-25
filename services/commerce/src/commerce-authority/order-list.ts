// The live orders that staff call by one code, or the newest live orders
// (spec section 13). A person at the counter knows an order by its code, such
// as F-062, and not by its ID. The code comes from the ID alone
// (`commercePickupCode`), so the search reads only IDs, newest first, and
// parses no order that it does not return.
import { commercePickupCode } from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../database.ts";
import { scanNewestFirst } from "./newest-first-scan.ts";

/** The most orders that one read returns. */
export const ORDER_LIST_LIMIT = 20;
/** The IDs that a search by code looks at, the most recent first. */
const SCAN_LIMIT = 20_000;

export type OrderListQuery = Readonly<{
  /** A code as `commercePickupCode` writes it; null for the newest orders. */
  code: string | null;
  limit: number;
}>;

export type FoundOrderIds = Readonly<{
  /** Newest first, at most `limit`. */
  orderIds: readonly string[];
  /** True when the merchant has more such orders than `orderIds` holds. */
  truncated: boolean;
}>;

export function findLiveOrderIds(
  database: CommerceDatabase,
  merchantId: string,
  query: OrderListQuery,
): FoundOrderIds {
  const scan = scanNewestFirst<Readonly<{ orderId: string }>>(
    database,
    {
      table: "commerce_order",
      alias: "o",
      columns: "o.resource_id AS orderId",
      merchantId,
    },
    // Each live order is in the window: the scan ends at its row limit.
    { start: 0, end: 1 },
    () => 0,
    query.code === null ? query.limit + 1 : SCAN_LIMIT,
  );
  const found = scan.rows
    .map((row) => row.orderId)
    .filter(
      (orderId) =>
        query.code === null || commercePickupCode(orderId) === query.code,
    );
  return {
    orderIds: found.slice(0, query.limit),
    truncated: scan.truncated || found.length > query.limit,
  };
}
