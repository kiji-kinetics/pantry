// The orders that a person names (FND-12 `orders.read`): by the code that
// staff call out, such as E-857, by the order's ID, or the newest ones. A
// person at the counter knows only the code, so the read takes it as they say
// it. Two orders can share a code, and the answer then holds both.
import {
  normalizeCommercePickupCode,
  type CommerceAdminClient,
  type CommerceOrderRecordV1,
  type CommerceOrderV1,
} from "@kiji-kinetics/commerce-client";
import { commerceProviderResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { paymentRefundableMinor } from "./order-refund-action";
import { readOrderRecord, type OrderReadError } from "./order-review";

type FoundOrders = Readonly<{
  /** The code that the search named, as Pantry writes it; null for another search. */
  code: string | null;
  /** Newest first. */
  records: readonly CommerceOrderRecordV1[];
  /** True when the shop has more such orders than `records` holds. */
  more: boolean;
}>;

/**
 * The live orders of a code, the one order of an ID, or the newest live
 * orders when `search` is null. An ID that the shop does not have answers
 * `commerce_order_not_found`; a code that no order has answers no record.
 */
export async function findOrders(
  client: CommerceAdminClient,
  merchantId: string,
  search: string | null,
  limit: number,
): Promise<Result<FoundOrders, OrderReadError>> {
  const code = search === null ? null : normalizeCommercePickupCode(search);
  if (search !== null && code === null) {
    const record = await readOrderRecord(
      client,
      merchantId,
      commerceProviderResourceId(merchantId, search) ?? search,
    );
    return record.ok
      ? { ok: true, value: { code, records: [record.value], more: false } }
      : record;
  }
  const list = await client.listOrders(merchantId, { code, limit });
  if (!list.ok) return { ok: false, error: { code: "commerce_unavailable" } };
  return {
    ok: true,
    value: { code, records: list.value.records, more: list.value.truncated },
  };
}

/**
 * The most that a refund of one line gives back, with the tax that was added
 * to it: the rule of `planOrderRefund`, which refuses a larger amount.
 */
export function orderLineRefundableMinor(
  order: CommerceOrderV1,
  line: CommerceOrderV1["lineItems"][number],
): number {
  return (
    line.lineTotal.amountMinor +
    (order.totals.taxIncluded === true ? 0 : line.tax.amountMinor)
  );
}

/**
 * The money that a refund of the order can still give back: what its
 * captured payments hold after the refunds that they gave.
 */
export function orderRefundableMinor(record: CommerceOrderRecordV1): number {
  return record.payments
    .filter(
      ({ lifecycle }) =>
        lifecycle.state === "captured" ||
        lifecycle.state === "partially_refunded",
    )
    .reduce((sum, payment) => sum + paymentRefundableMinor(payment), 0);
}
