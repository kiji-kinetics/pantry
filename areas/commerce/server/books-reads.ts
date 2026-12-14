// The reads of the commerce engine that Books makes (Plan 110): a closed
// shop day (phase 2), the payouts of a month with the sums of their
// entries (phase 3), and the shop days of a month for its close (phase 7). The engine keeps both; the Worker wires each read to
// its Books port, so Books imports no Commerce file. They write nothing in
// Pantry.
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import type {
  CommerceAdminClient,
  CommerceBankPayoutsV1,
  CommerceShopDayCloseV1,
} from "@kiji-kinetics/commerce-client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { localDate } from "@kiji-kinetics/contract-schema/time-zone";

type BooksReadScope = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

type Unavailable = "commerce_unavailable";

/**
 * The engine's client and the shop's merchant, or null when the shop has no
 * merchant.
 */
async function shopMerchant(
  input: BooksReadScope,
): Promise<
  Result<
    Readonly<{ client: CommerceAdminClient; merchantId: string }> | null,
    Unavailable
  >
> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: input.db,
    organisationId: input.organisationId,
  });
  if (!binding.ok)
    return binding.error.code === "commerce_binding_not_found"
      ? { ok: true, value: null }
      : { ok: false, error: "commerce_unavailable" };
  const client = createCommerceClient(input.env, undefined, {
    kind: "organisation",
    organisationId: input.organisationId,
  });
  if (client === null) return { ok: false, error: "commerce_unavailable" };
  return {
    ok: true,
    value: { client, merchantId: binding.value.merchantId },
  };
}

/** The close, or null when the shop has no merchant or the engine no such close. */
export async function readShopDayClose(
  input: BooksReadScope & Readonly<{ closeId: string }>,
): Promise<Result<CommerceShopDayCloseV1 | null, Unavailable>> {
  const shop = await shopMerchant(input);
  if (!shop.ok) return shop;
  if (shop.value === null) return { ok: true, value: null };
  const read = await shop.value.client.readShopDayClose(
    shop.value.merchantId,
    input.closeId,
  );
  if (read.ok) return { ok: true, value: read.value };
  return read.error.kind === "http" && read.error.status === 404
    ? { ok: true, value: null }
    : { ok: false, error: "commerce_unavailable" };
}

/**
 * The closes of the shop whose local date is from `from` to `to`, the
 * newest first, or null when the shop has no merchant: Books reads them for
 * a day that can be the first in its books.
 */
export async function readShopDayCloses(
  input: BooksReadScope & Readonly<{ from: string; to: string }>,
): Promise<Result<readonly CommerceShopDayCloseV1[] | null, Unavailable>> {
  const shop = await shopMerchant(input);
  if (!shop.ok) return shop;
  return shop.value === null
    ? { ok: true, value: null }
    : listCloses(shop.value, input);
}

/** The closes of the dates from `from` to `to`, the newest first. */
async function listCloses(
  shop: Readonly<{ client: CommerceAdminClient; merchantId: string }>,
  dates: Readonly<{ from: string; to: string }>,
): Promise<Result<readonly CommerceShopDayCloseV1[], Unavailable>> {
  const closes = await shop.client.listShopDayCloses(shop.merchantId, {
    from: dates.from,
    to: dates.to,
  });
  return closes.ok
    ? { ok: true, value: closes.value.closes }
    : { ok: false, error: "commerce_unavailable" };
}

/**
 * The payouts that arrive in a window of calendar days, with the sums of the
 * entries of each payout that the engine read; null when the shop has no
 * merchant. Each read may read the entries of up to 32 more payouts.
 */
export async function readBankPayoutEntries(
  input: BooksReadScope & Readonly<{ start: string; end: string }>,
): Promise<Result<CommerceBankPayoutsV1 | null, Unavailable>> {
  const shop = await shopMerchant(input);
  if (!shop.ok) return shop;
  if (shop.value === null) return { ok: true, value: null };
  const read = await shop.value.client.readBankPayouts(
    shop.value.merchantId,
    { start: input.start, end: input.end },
    { entries: true },
  );
  return read.ok
    ? { ok: true, value: read.value }
    : { ok: false, error: "commerce_unavailable" };
}

/**
 * The shop days of a month for the month close (Plan 110 phase 7): the
 * closes whose local date is in the month, and the local dates of the month
 * with sales in the day that is open now, which has no close. The engine
 * closes a day only at the time of its command, so a day of an ended month
 * that the shop never closed stays in the open day. Null when the shop has
 * no merchant.
 */
export async function readMonthShopDays(
  input: BooksReadScope &
    Readonly<{
      /** The first and the last local date of the month. */
      from: string;
      to: string;
      /** The month as UTC instants: from its first moment, up to its end. */
      start: string;
      end: string;
      timeZone: string;
    }>,
): Promise<
  Result<
    Readonly<{
      closes: readonly CommerceShopDayCloseV1[];
      openSalesDates: readonly string[];
    }> | null,
    Unavailable
  >
> {
  const shop = await shopMerchant(input);
  if (!shop.ok) return shop;
  if (shop.value === null) return { ok: true, value: null };
  const { client, merchantId } = shop.value;
  const closes = await listCloses(shop.value, input);
  if (!closes.ok) return closes;
  // A shop with no hours or no sale has no open day.
  const open = await client.readShopDay(merchantId);
  if (!open.ok && !(open.error.kind === "http" && open.error.status === 409))
    return { ok: false, error: "commerce_unavailable" };
  const windowStart = open.ok ? open.value.summary.window.start : input.end;
  const start = windowStart > input.start ? windowStart : input.start;
  let openSalesDates: string[] = [];
  if (start < input.end) {
    const sales = await client.readSalesTimeline(merchantId, {
      start,
      end: input.end,
    });
    if (!sales.ok) return { ok: false, error: "commerce_unavailable" };
    openSalesDates = [
      ...new Set(
        sales.value.buckets.map((bucket) =>
          localDate(Date.parse(bucket.start), input.timeZone),
        ),
      ),
    ].sort();
  }
  return {
    ok: true,
    value: {
      closes: [...closes.value].sort((left, right) =>
        left.closedAt.localeCompare(right.closedAt),
      ),
      openSalesDates,
    },
  };
}
