import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveMerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  CAFE_STOREFRONT_ID,
  cafeProductPhotos,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { readCafeMenuPublication } from "../../menu-publication-options";
import { menuStockItems } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import {
  cafeServingHours,
  orderPageUrl,
} from "@kiji-kinetics/area-cafe-contract/server/shop-facts";

export {
  CAFE_MENU_ID,
  CAFE_STOREFRONT_ID,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

/**
 * What the Menu Designer page reads of the café menu: the products that the
 * café can sell, for the item picker, the revision of the published menu, and
 * the address of the shop's café on Commerce's hosted page. The publication
 * itself is the operation `cafe_menu.publish` (FND-12). The second route sets
 * the shop name of that address.
 */
export type CommerceMenuPublicationControlRoute = Readonly<{
  /** `commerceShopName` sets the address of the shop's QR order page. */
  kind: "commerceMenuPublication" | "commerceShopName";
  organisationIdRaw: string;
}>;

export function matchCommerceMenuPublicationControlRoute(
  pathname: string,
): CommerceMenuPublicationControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/(menu-publication|shop-name)$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : {
        kind:
          match[2] === "shop-name"
            ? "commerceShopName"
            : "commerceMenuPublication",
        organisationIdRaw: decodeURIComponent(match[1] ?? ""),
      };
}

export async function handleCommerceMenuPublicationControlRoute(
  request: Request,
  env: Env,
  route: CommerceMenuPublicationControlRoute,
): Promise<Response> {
  if (route.kind === "commerceShopName")
    return request.method === "PUT"
      ? setShopName(request, env, route)
      : controlError("method_not_allowed", 405);
  return request.method === "GET"
    ? readCafeMenuOptions(request, env, route)
    : controlError("method_not_allowed", 405);
}

async function readCafeMenuOptions(
  request: Request,
  env: Env,
  route: CommerceMenuPublicationControlRoute,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const merchant = await resolveMerchantControlContext(env, authorized);
  if (merchant instanceof Response) return merchant;
  const [read, library] = await Promise.all([
    readCafeMenuPublication(env, merchant),
    merchant.client.listMedia(merchant.merchantId),
  ]);
  if (read.kind === "unavailable")
    return controlError("commerce_unavailable", 503);
  if (read.kind === "storefront_missing")
    return controlError("cafe_storefront_missing", 409);
  const { published, stock } = read;
  // A failed photo read leaves the products without photos.
  const base = env.COMMERCE_BASE_URL;
  const photos =
    library.ok && base !== undefined
      ? cafeProductPhotos(library.value, base, merchant.merchantId)
      : new Map();
  return controlJson({
    ok: true,
    products: read.products.flatMap(({ productId, title, sellable }) =>
      sellable
        ? [{ productId, title, image: photos.get(productId) ?? null }]
        : [],
    ),
    shopUrl: read.shopUrl,
    shopName: shopNameAddress(env, read.shopName),
    published:
      published === null
        ? null
        : { revision: published.revision, entries: published.entries.length },
    hours: cafeServingHours(stock),
    // Plan 108 phase 3: the items that an option's stock effect can name.
    stockItems: menuStockItems(stock.commerce.resources.inventoryItems),
  });
}

/**
 * The shop name and the order page address around it, for the Menu Designer page;
 * null when this deployment serves no order page domain.
 */
function shopNameAddress(
  env: Env,
  name: string | null,
): Readonly<{ name: string | null; prefix: string; suffix: string }> | null {
  const template = env.SHOP_ORDER_PAGE_ORIGIN?.trim();
  if (template === undefined || !template.includes("{name}")) return null;
  const [prefix = "", suffix = ""] = template.split("{name}");
  return { name, prefix, suffix };
}

/**
 * Takes a shop name for the shop's café storefront. Commerce refuses a
 * name of the wrong form, a reserved name, another shop's name and one name
 * too many; the shop's screens then show the new address in their QR code.
 */
async function setShopName(
  request: Request,
  env: Env,
  route: CommerceMenuPublicationControlRoute,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const name = body.ok ? body.value.name : undefined;
  if (typeof name !== "string" || name.length > 64)
    return controlError("shop_name_invalid", 422);
  const merchant = await resolveMerchantControlContext(env, authorized);
  if (merchant instanceof Response) return merchant;
  const result = await merchant.client.setStorefrontShopName(
    merchant.merchantId,
    CAFE_STOREFRONT_ID,
    name,
  );
  if (!result.ok) return controlError("commerce_unavailable", 503);
  if (result.value.outcome === "refused")
    return controlError(
      `shop_name_${result.value.reason}`,
      result.value.reason === "taken" || result.value.reason === "limit"
        ? 409
        : 422,
    );
  const organisation =
    await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
      env,
      organisationId: authorized.organisationId,
      now: Date.now(),
    });
  await organisation
    .signalMenuScreens({ organisationId: authorized.organisationId })
    .catch(ignoreSignalFailure);
  const shopName = result.value.shopName;
  return controlJson({
    ok: true,
    shopName: shopNameAddress(env, shopName.name),
    previousNames: shopName.previousNames,
    shopUrl: orderPageUrl(env, merchant.merchantId, shopName.name),
  });
}

/** A lost signal costs the screens a later read, never the publication. */
function ignoreSignalFailure(): number {
  return 0;
}
