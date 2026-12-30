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
  code: string | null;
  records: readonly CommerceOrderRecordV1[];
  more: boolean;
}>;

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

export function orderLineRefundableMinor(
  order: CommerceOrderV1,
  line: CommerceOrderV1["lineItems"][number],
): number {
  return (
    line.lineTotal.amountMinor +
    (order.totals.taxIncluded === true ? 0 : line.tax.amountMinor)
  );
}

export function orderRefundableMinor(record: CommerceOrderRecordV1): number {
  return record.payments
    .filter(
      ({ lifecycle }) =>
        lifecycle.state === "captured" ||
        lifecycle.state === "partially_refunded",
    )
    .reduce((sum, payment) => sum + paymentRefundableMinor(payment), 0);
}
