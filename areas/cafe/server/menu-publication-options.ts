import {
  CAFE_STOREFRONT_ID,
  cafeMenuEntry,
  publishedCafeMenu,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { orderPageUrl } from "@kiji-kinetics/area-cafe-contract/server/shop-facts";
import type { MerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";

/** The café menu, as the Menu Designer page and the agent read it. */
export type CafeMenuPublication = Extract<
  Awaited<ReturnType<typeof readCafeMenuPublication>>,
  Readonly<{ kind: "ready" }>
>;

/**
 * What the café sells now and what it can sell: the published menu, the
 * products with a listed offer and a stock plan at the café, and the address
 * of the shop's order page. It writes nothing.
 */
export async function readCafeMenuPublication(
  env: Pick<Env, "COMMERCE_BASE_URL" | "SHOP_ORDER_PAGE_ORIGIN">,
  { client, merchantId }: Pick<MerchantControlContext, "client" | "merchantId">,
) {
  const [storefront, stock, shopName] = await Promise.all([
    client.readStorefront(merchantId, CAFE_STOREFRONT_ID),
    client.readStockSnapshot(merchantId),
    client.readStorefrontShopName(merchantId, CAFE_STOREFRONT_ID),
  ]);
  if (!stock.ok) return { kind: "unavailable" } as const;
  if (!storefront.ok || storefront.value.fulfillment.kind !== "pickup")
    return { kind: "storefront_missing" } as const;
  const cafe = {
    salesChannelId: storefront.value.salesChannelId,
    locationId: storefront.value.fulfillment.locationId,
  };
  const products = stock.value.commerce.resources.products
    .filter(({ status }) => status === "active")
    .map((product) => ({
      productId: product.id,
      title: product.title,
      sellable:
        cafeMenuEntry(
          stock.value,
          cafe,
          {
            id: "item_option",
            productId: product.id,
            displayName: product.title,
            description: "",
            placement: { sectionId: "section_option", order: 0 },
          },
          undefined,
        ) !== null,
    }));
  // A Commerce without shop names still serves the menu page.
  const name = shopName.ok ? shopName.value.name : null;
  return {
    kind: "ready",
    stock: stock.value,
    cafe,
    published: publishedCafeMenu(stock.value) ?? null,
    products,
    shopName: name,
    shopUrl: orderPageUrl(env, merchantId, name),
  } as const;
}
