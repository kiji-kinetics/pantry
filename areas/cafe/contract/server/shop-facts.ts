import type {
  CommerceAdminClient,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { MenuHours } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { CAFE_STOREFRONT_ID, publishedCafeMenu } from "./menu-publication";

type OrderPageEnv = Pick<Env, "COMMERCE_BASE_URL" | "SHOP_ORDER_PAGE_ORIGIN">;

function hostedShopUrl(env: OrderPageEnv, merchantId: string): string | null {
  const base = env.COMMERCE_BASE_URL?.trim();
  if (base === undefined || base.length === 0) return null;
  return `${base.replace(/\/+$/u, "")}/shops/${encodeURIComponent(merchantId)}`;
}

export function orderPageUrl(
  env: OrderPageEnv,
  merchantId: string,
  shopName: string | null,
): string | null {
  const template = env.SHOP_ORDER_PAGE_ORIGIN?.trim();
  return shopName === null ||
    template === undefined ||
    !template.includes("{name}")
    ? hostedShopUrl(env, merchantId)
    : `${template.replace("{name}", shopName)}/`;
}

export function cafeServingHours(
  stock: CommerceStockSnapshot,
): MenuHours | null {
  const validity = publishedCafeMenu(stock)?.validity;
  return validity?.kind === "schedule"
    ? { timeZone: validity.timeZone, slots: validity.slots }
    : null;
}

type CafeShopFacts = Readonly<{
  orderPageUrl: string | null;
}>;

export async function readCafeShopFacts(
  env: OrderPageEnv,
  merchant: Readonly<{ client: CommerceAdminClient; merchantId: string }>,
): Promise<CafeShopFacts | null> {
  const shopName = await merchant.client.readStorefrontShopName(
    merchant.merchantId,
    CAFE_STOREFRONT_ID,
  );
  if (!shopName.ok && shopName.error.kind === "network") return null;
  return {
    orderPageUrl: orderPageUrl(
      env,
      merchant.merchantId,
      shopName.ok ? shopName.value.name : null,
    ),
  };
}
