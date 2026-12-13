import {
  parseCommerceOrderTimesV1,
  type CommerceOrderTimesV1,
} from "@kiji-kinetics/commerce-contracts/records/api-order-times";
import {
  parseCommerceSalesTimelineV1,
  type CommerceSalesTimelineV1,
} from "@kiji-kinetics/commerce-contracts/records/api-sales-timeline";
import {
  parseCommerceSkuDemandTimelineV1,
  type CommerceSkuDemandBucketMinutes,
  type CommerceSkuDemandTimelineV1,
} from "@kiji-kinetics/commerce-contracts/records/api-sku-demand-timeline";
import {
  parseCommerceSellOutReportV1,
  type CommerceSellOutReportV1,
} from "@kiji-kinetics/commerce-contracts/records/api-sell-outs";
import {
  parseCommerceBankPayoutsV1,
  type CommerceBankPayoutsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-bank-payouts";
import {
  parseCommerceFailedPaymentsV1,
  type CommerceFailedPaymentsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-failed-payments";
import {
  parseCommercePaymentsV1,
  type CommercePaymentsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-payments";
import {
  parseCommercePickupQueue,
  type CommercePickupQueueV2,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-queue";
import { decodeRecord } from "./entity-plane/record-decoding.ts";
import { requireText } from "./wire-readers.ts";

export type {
  CommerceBankPayoutsV1,
  CommerceFailedPaymentsV1,
  CommerceOrderTimesV1,
  CommercePaymentsV1,
  CommercePickupQueueV2,
  CommerceSalesTimelineV1,
  CommerceSellOutReportV1,
  CommerceSkuDemandTimelineV1,
};

export type ReportWindowInput = Readonly<{ start: string; end: string }>;

export type SellOutReportQueryInput = Readonly<{
  locationId: string;
  timeZone: string;
  start: string;
  end: string;
  /**
   * True asks for `productCurves` (Plan 106 D6). An engine before D6 ignores
   * the parameter and answers without them.
   */
  productCurves?: boolean;
}>;

export type SkuDemandTimelineQueryInput =
  | Readonly<{
      mode?: "buckets";
      locationId: string;
      timeZone: string;
      start: string;
      end: string;
      bucketMinutes?: CommerceSkuDemandBucketMinutes;
    }>
  | Readonly<{
      mode: "exact";
      locationId: string;
      timeZone: string;
      start: string;
      end: string;
    }>;

export function windowedReportPath(
  merchantId: string,
  report:
    | "failed-payments"
    | "payments"
    | "order-times"
    | "sales-timeline"
    | "bank-payouts",
  window: ReportWindowInput,
  options: Readonly<Record<string, string>> = {},
): string {
  const params = new URLSearchParams({
    start: window.start,
    end: window.end,
    ...options,
  });
  return `/v1/admin/merchants/${encodeURIComponent(requireText(merchantId, "merchantId"))}/reports/${report}?${params.toString()}`;
}

export function sellOutReportPath(
  merchantId: string,
  query: SellOutReportQueryInput,
): string {
  const params = new URLSearchParams({
    locationId: query.locationId,
    timeZone: query.timeZone,
    start: query.start,
    end: query.end,
  });
  if (query.productCurves === true) params.set("productCurves", "1");
  return `/v1/admin/merchants/${encodeURIComponent(requireText(merchantId, "merchantId"))}/food-service/reports/sell-outs?${params.toString()}`;
}

export function skuDemandTimelinePath(
  merchantId: string,
  query: SkuDemandTimelineQueryInput,
): string {
  const params = new URLSearchParams({
    locationId: query.locationId,
    timeZone: query.timeZone,
    start: query.start,
    end: query.end,
  });
  if (query.mode !== undefined) params.set("mode", query.mode);
  if (query.mode !== "exact" && query.bucketMinutes !== undefined)
    params.set("bucketMinutes", String(query.bucketMinutes));
  return `/v1/admin/merchants/${encodeURIComponent(requireText(merchantId, "merchantId"))}/reports/sku-demand-timeline?${params.toString()}`;
}

export function parseOrderTimes(value: unknown): CommerceOrderTimesV1 {
  return decodeRecord(parseCommerceOrderTimesV1, value);
}

export function parseSalesTimeline(value: unknown): CommerceSalesTimelineV1 {
  return decodeRecord(parseCommerceSalesTimelineV1, value);
}

export function parseSkuDemandTimeline(
  value: unknown,
): CommerceSkuDemandTimelineV1 {
  return decodeRecord(parseCommerceSkuDemandTimelineV1, value);
}

export function parseSellOutReport(value: unknown): CommerceSellOutReportV1 {
  return decodeRecord(parseCommerceSellOutReportV1, value);
}

export function parseBankPayouts(value: unknown): CommerceBankPayoutsV1 {
  return decodeRecord(parseCommerceBankPayoutsV1, value);
}

export function parseFailedPayments(value: unknown): CommerceFailedPaymentsV1 {
  return decodeRecord(parseCommerceFailedPaymentsV1, value);
}

export function parsePayments(value: unknown): CommercePaymentsV1 {
  return decodeRecord(parseCommercePaymentsV1, value);
}

export function parsePickupQueue(value: unknown): CommercePickupQueueV2 {
  return decodeRecord(parseCommercePickupQueue, value);
}
