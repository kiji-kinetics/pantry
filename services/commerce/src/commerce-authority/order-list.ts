import { commercePickupCode } from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../database.ts";
import { scanNewestFirst } from "./newest-first-scan.ts";

export const ORDER_LIST_LIMIT = 20;
const SCAN_LIMIT = 20_000;

export type OrderListQuery = Readonly<{
  code: string | null;
  limit: number;
}>;

export type FoundOrderIds = Readonly<{
  orderIds: readonly string[];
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
