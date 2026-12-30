// Sell-outs and the demand after them (Plan 106). Staff record a customer
// who asks for a product that is off sale with one tap on the Register, and
// the Portal chat agent records one from a message. The Bakes page and the
// agent read the sell-outs of the café's location. The engine keeps the
// records; these functions find the café's location and the shop's day.
import type { CommerceSellOutReportV1 } from "@kiji-kinetics/commerce-client";

import { CAFE_MENU_ID } from "./menu-publication";
import {
  localDate,
  localMidnight,
  shiftDate,
} from "@kiji-kinetics/contract-schema/time-zone";
import {
  runAtMerchantRevision,
  type CommerceGaveNoAnswer,
  type OrderQueueContext,
} from "./order-queue-commands";

export type SellOutAskRequest =
  | Readonly<{
      kind: "asked";
      askId: string;
      variantId: string;
      source: "counter" | "agent";
    }>
  | Readonly<{ kind: "withdrawn"; askId: string }>;

type SellOutAskResult =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false;
      code:
        | "sell_out_ask_on_sale"
        /** The shop has an ask with this id already. */
        | "sell_out_ask_exists"
        /** The shop has no ask with this id: nothing to take back. */
        | "sell_out_ask_unknown"
        | "sell_out_ask_refused"
        | "sell_out_ask_busy";
    }>
  | CommerceGaveNoAnswer;

/** An ask id: the Register makes one for each tap, so that a repeat counts once. */
export const SELL_OUT_ASK_ID = /^ask_[A-Za-z0-9_-]{8,64}$/u;

/** The location of the café's menu; null when the café has no menu yet. */
async function cafeMenuLocation(
  context: OrderQueueContext,
): Promise<string | null | "unavailable"> {
  const snapshot = await context.client.readFoodServiceSnapshot(
    context.merchantId,
  );
  if (!snapshot.ok) return "unavailable";
  const menu = snapshot.value.resources.menus.find(
    (candidate) => candidate.menuId === CAFE_MENU_ID,
  );
  return menu?.scope.kind === "location" ? menu.scope.locationId : null;
}

/** One customer asked for a product that is off sale, or the ask is taken back. */
export async function recordSellOutAsk(
  context: OrderQueueContext,
  request: SellOutAskRequest,
  idempotencyKey: string,
): Promise<SellOutAskResult> {
  const locationId = await cafeMenuLocation(context);
  if (locationId === "unavailable")
    return { ok: false, code: "commerce_unavailable", nothingChanged: true };
  if (locationId === null && request.kind === "asked")
    return { ok: false, code: "sell_out_ask_refused" };
  const recorded = await runAtMerchantRevision(
    context,
    idempotencyKey,
    (base) =>
      context.client.recordSellOutAsk({
        ...base,
        ask:
          request.kind === "asked"
            ? {
                kind: "asked",
                askId: request.askId,
                locationId: locationId ?? "",
                variantId: request.variantId,
                source: request.source,
              }
            : { kind: "withdrawn", askId: request.askId },
      }),
  );
  switch (recorded.kind) {
    case "applied":
      return { ok: true };
    case "unavailable":
      return {
        ok: false,
        code: "commerce_unavailable",
        nothingChanged: !recorded.sent,
      };
    case "busy":
      return { ok: false, code: "sell_out_ask_busy" };
    case "rejected":
      if (
        recorded.error.code === "resource_relationship_invalid" &&
        recorded.error.field === "ask.onSale"
      )
        return { ok: false, code: "sell_out_ask_on_sale" };
      if (
        recorded.error.code === "resource_already_exists" &&
        request.kind === "asked"
      )
        return { ok: false, code: "sell_out_ask_exists" };
      return recorded.error.code === "resource_not_found" &&
        request.kind === "withdrawn"
        ? { ok: false, code: "sell_out_ask_unknown" }
        : { ok: false, code: "sell_out_ask_refused" };
  }
}

/**
 * The sell-outs of the café's location for the `days` local days that end
 * with today in `timeZone`. Null when the café has no menu yet.
 */
export async function readCafeSellOuts(
  context: OrderQueueContext,
  query: Readonly<{
    timeZone: string;
    days: number;
    now: number;
    /** Plan 106 D6: also the sales curve of each product (the bake plan). */
    productCurves?: boolean;
  }>,
): Promise<CommerceSellOutReportV1 | null | "unavailable"> {
  const locationId = await cafeMenuLocation(context);
  if (locationId === "unavailable" || locationId === null) return locationId;
  const today = localDate(query.now, query.timeZone);
  const report = await context.client.readSellOutReport(context.merchantId, {
    locationId,
    timeZone: query.timeZone,
    start: new Date(
      localMidnight(shiftDate(today, 1 - query.days), query.timeZone),
    ).toISOString(),
    end: new Date(
      localMidnight(shiftDate(today, 1), query.timeZone),
    ).toISOString(),
    ...(query.productCurves === true ? { productCurves: true } : {}),
  });
  return report.ok ? report.value : "unavailable";
}

/** The asks for one product today, for the Register's sold-out key. */
export async function readSellOutAsksToday(
  context: OrderQueueContext,
  variantId: string,
  timeZone: string,
  now: number,
): Promise<number | "unavailable"> {
  const report = await readCafeSellOuts(context, { timeZone, days: 1, now });
  if (report === "unavailable") return report;
  return report?.days.find((day) => day.variantId === variantId)?.asks ?? 0;
}
