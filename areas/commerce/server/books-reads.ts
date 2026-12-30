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

export async function readShopDayCloses(
  input: BooksReadScope & Readonly<{ from: string; to: string }>,
): Promise<Result<readonly CommerceShopDayCloseV1[] | null, Unavailable>> {
  const shop = await shopMerchant(input);
  if (!shop.ok) return shop;
  return shop.value === null
    ? { ok: true, value: null }
    : listCloses(shop.value, input);
}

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

export async function readMonthShopDays(
  input: BooksReadScope &
    Readonly<{
      from: string;
      to: string;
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
