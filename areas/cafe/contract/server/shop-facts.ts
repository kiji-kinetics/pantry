// What the café shows the public: the address of its QR order page and the
// hours in which it serves. The Menus page reads them, and so does the
// comparison with the shop's Google profile (Plan 105). When the shop gets
// its own opening hours, they replace the serving hours here, and this file
// is the one place to change.
import type {
  CommerceAdminClient,
  CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { MenuHours } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { CAFE_STOREFRONT_ID, publishedCafeMenu } from "./menu-publication";

type OrderPageEnv = Pick<Env, "COMMERCE_BASE_URL" | "SHOP_ORDER_PAGE_ORIGIN">;

/** Commerce serves each shop's café page at `/shops/<merchantId>`. */
function hostedShopUrl(env: OrderPageEnv, merchantId: string): string | null {
  const base = env.COMMERCE_BASE_URL?.trim();
  if (base === undefined || base.length === 0) return null;
  return `${base.replace(/\/+$/u, "")}/shops/${encodeURIComponent(merchantId)}`;
}

/**
 * The address of a shop's QR order page (Plan 40B phase 2): its shop name
 * in the order page address (`https://menu.kiji.sh/{name}`), or the hosted
 * page while it has no name.
 */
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

/** The serving hours of the published café menu; null means all day. */
export function cafeServingHours(
  stock: CommerceStockSnapshot,
): MenuHours | null {
  const validity = publishedCafeMenu(stock)?.validity;
  return validity?.kind === "schedule"
    ? { timeZone: validity.timeZone, slots: validity.slots }
    : null;
}

/** The public facts of one café. */
type CafeShopFacts = Readonly<{
  /** Null: the café menu is not published, or it serves all day. */
  hours: MenuHours | null;
  orderPageUrl: string | null;
}>;

/** Null when Commerce did not answer. */
export async function readCafeShopFacts(
  env: OrderPageEnv,
  merchant: Readonly<{ client: CommerceAdminClient; merchantId: string }>,
): Promise<CafeShopFacts | null> {
  const [stock, shopName] = await Promise.all([
    merchant.client.readStockSnapshot(merchant.merchantId),
    merchant.client.readStorefrontShopName(
      merchant.merchantId,
      CAFE_STOREFRONT_ID,
    ),
  ]);
  if (!stock.ok) return null;
  return {
    hours: cafeServingHours(stock.value),
    // A Commerce without shop names still serves the hosted page.
    orderPageUrl: orderPageUrl(
      env,
      merchant.merchantId,
      shopName.ok ? shopName.value.name : null,
    ),
  };
}
