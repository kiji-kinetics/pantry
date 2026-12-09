// The governed action that changes the price of one café menu item, or sets
// or ends a deal on it (Plan 40B phase 4). A board never holds a price: the
// price lives on the Commerce offer, and every menu, board and the QR order
// page reads it live. The path carries the price before and after, so the
// card shows both and the approval signs exactly that change. A deal is the
// new price with the earlier price kept as the offer's compare-at price.
import { isRecord } from "@kiji-kinetics/std";

import type { Result } from "@kiji-kinetics/kernel/result";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type {
  ChangeMenuPriceAction,
  MenuPriceMoney,
  MenuPriceSide,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { CAFE_MENU_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { MenuBoardRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import { ORDER_TEXTS } from "@kiji-kinetics/control-api/texts/orders";

// Each refusal has its Japanese in `ORDER_TEXTS`: the price step of the
// Bakes page shows it in its person's language (Plan 101).
const orderText = ORDER_TEXTS.text;

export const MENU_PRICE_CHANGE_VERB = "commerce.menu.change_price";

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

function invalid(field: string): Result<never, ParseError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function shortId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:.-]{1,160}$/u.test(value);
}

function parseMoney(value: unknown): MenuPriceMoney | null {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 2 ||
    positiveInteger(value.amountMinor) === null ||
    typeof value.currency !== "string" ||
    !/^[A-Z]{3}$/u.test(value.currency)
  )
    return null;
  return { amountMinor: value.amountMinor as number, currency: value.currency };
}

function parseSide(value: unknown): MenuPriceSide | null {
  if (!isRecord(value) || Object.keys(value).length !== 2) return null;
  const price = parseMoney(value.price);
  if (price === null) return null;
  if (value.compareAtPrice === null) return { price, compareAtPrice: null };
  const compareAtPrice = parseMoney(value.compareAtPrice);
  // A "was" price is in the same currency and above the price, or no deal.
  if (
    compareAtPrice === null ||
    compareAtPrice.currency !== price.currency ||
    compareAtPrice.amountMinor <= price.amountMinor
  )
    return null;
  return { price, compareAtPrice };
}

function sameSide(first: MenuPriceSide, second: MenuPriceSide): boolean {
  return (
    first.price.amountMinor === second.price.amountMinor &&
    first.price.currency === second.price.currency &&
    (first.compareAtPrice?.amountMinor ?? null) ===
      (second.compareAtPrice?.amountMinor ?? null)
  );
}

export function parseChangeMenuPriceRequest(
  raw: Record<string, unknown>,
): Result<ChangeMenuPriceAction, ParseError> {
  const keys = [
    "kind",
    "offerId",
    "expectedOfferRevision",
    "menuEntryId",
    "itemName",
    "before",
    "after",
  ];
  for (const key of Object.keys(raw))
    if (!keys.includes(key) && raw[key] !== null && raw[key] !== undefined)
      return invalid(key);
  if (!shortId(raw.offerId)) return invalid("offerId");
  const expectedOfferRevision = positiveInteger(raw.expectedOfferRevision);
  if (expectedOfferRevision === null) return invalid("expectedOfferRevision");
  if (!shortId(raw.menuEntryId)) return invalid("menuEntryId");
  if (
    typeof raw.itemName !== "string" ||
    raw.itemName.length === 0 ||
    raw.itemName.length > 280
  )
    return invalid("itemName");
  const before = parseSide(raw.before);
  if (before === null) return invalid("before");
  const after = parseSide(raw.after);
  if (after === null || after.price.currency !== before.price.currency)
    return invalid("after");
  if (sameSide(before, after)) return invalid("after");
  return {
    ok: true,
    value: {
      kind: "change_menu_price",
      offerId: raw.offerId,
      expectedOfferRevision,
      menuEntryId: raw.menuEntryId,
      itemName: raw.itemName,
      before,
      after,
    },
  };
}

export function menuPriceActionPath(action: ChangeMenuPriceAction): string {
  const params = new URLSearchParams({
    expected_offer_revision: String(action.expectedOfferRevision),
    definition: JSON.stringify({
      menuEntryId: action.menuEntryId,
      itemName: action.itemName,
      before: action.before,
      after: action.after,
    }),
  });
  return `/menu-prices/${encodeURIComponent(action.offerId)}?${params.toString()}`;
}

/** Null when the path names no menu price change. */
export function parseMenuPriceActionPath(
  verb: string,
  url: URL,
): Result<ChangeMenuPriceAction, ParseError> | null {
  const match = /^\/menu-prices\/([^/]+)$/u.exec(url.pathname);
  if (match === null) return null;
  if (verb !== MENU_PRICE_CHANGE_VERB) return invalid("path");
  let definition: unknown;
  try {
    definition = JSON.parse(url.searchParams.get("definition") ?? "");
  } catch {
    return invalid("path");
  }
  if (!isRecord(definition)) return invalid("path");
  let offerId: string;
  try {
    offerId = decodeURIComponent(match[1] ?? "");
  } catch {
    return invalid("path");
  }
  return parseChangeMenuPriceRequest({
    ...definition,
    kind: "change_menu_price",
    offerId,
    expectedOfferRevision: Number(
      url.searchParams.get("expected_offer_revision"),
    ),
  });
}

/** One item of the published café menu, with its live offer and price. */
type MenuPriceItem = Readonly<{
  menuEntryId: string;
  offerId: string;
  offerRevision: number;
  before: MenuPriceSide;
  /** The title of the item's product in Commerce, when Commerce has one. */
  productTitle: string | null;
}>;

/**
 * Reads one item of the published café menu and its price now. The agent's
 * price proposal and the Portal's price change (Plan 106 D12) both start
 * here, so both refuse the same items with the same words.
 */
export async function readMenuPriceItem(
  client: CommerceAdminClient,
  merchantId: string,
  menuEntryId: string,
): Promise<MenuPriceItem> {
  const stock = await client.readStockSnapshot(merchantId);
  if (!stock.ok) throw new Error("menu price stock read failed");
  const menu = stock.value.foodService.resources.menus.find(
    (candidate) =>
      candidate.menuId === CAFE_MENU_ID &&
      candidate.lifecycle.state === "published",
  );
  const entry = menu?.entries.find(
    (candidate) =>
      candidate.menuEntryId === menuEntryId && candidate.lifecycle === "active",
  );
  if (entry === undefined)
    throw new MenuBoardRequestError(
      orderText(
        "That item is not on the published menu. Read the boards again with menu_board_read and use an itemId from its items.",
      ),
    );
  const { resources } = stock.value.commerce;
  const offer = resources.offers.find(
    (candidate) => candidate.id === entry.offerId,
  );
  if (offer === undefined || offer.lifecycle.state !== "listed")
    throw new MenuBoardRequestError(
      orderText(
        "That item has no listed price now, so its price cannot change here.",
      ),
    );
  const productId = resources.variants.find(
    (variant) => variant.id === offer.variantId,
  )?.productId;
  return {
    menuEntryId: entry.menuEntryId,
    offerId: offer.id,
    offerRevision: offer.revision,
    before: {
      price: offer.price,
      compareAtPrice:
        offer.compareAtPrice !== null &&
        offer.compareAtPrice.amountMinor > offer.price.amountMinor
          ? offer.compareAtPrice
          : null,
    },
    productTitle:
      resources.products.find((product) => product.id === productId)?.title ??
      null,
  };
}

/**
 * A person's price change from the Portal (Plan 106 D12, the price step of
 * the Bakes page). The page sends the exact change that it showed; the route
 * checks it against the live offer now, so that the approval signs the price
 * that holds. A changed price or offer refuses the change.
 */
export async function planMenuPriceAction(
  client: CommerceAdminClient,
  merchantId: string,
  request: ChangeMenuPriceAction,
): Promise<ChangeMenuPriceAction> {
  const item = await readMenuPriceItem(client, merchantId, request.menuEntryId);
  if (
    item.offerId !== request.offerId ||
    item.offerRevision !== request.expectedOfferRevision ||
    !sameSide(item.before, request.before)
  )
    throw new MenuBoardRequestError(
      orderText("The price of this item changed. Read the page again."),
    );
  return {
    ...request,
    itemName: (item.productTitle ?? request.itemName).slice(0, 280),
  };
}
