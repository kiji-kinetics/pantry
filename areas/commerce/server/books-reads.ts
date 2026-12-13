// The reads of the commerce engine that Books makes (Plan 110): a closed
// shop day (phase 2) and the payouts of a month with the sums of their
// entries (phase 3). The engine keeps both; the Worker wires each read to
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
