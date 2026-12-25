import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { needsReorder } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import { connectedStockOverview } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";

const ROWS = 300;
const LOTS = 20;

const NAME = writtenText("member", 280);
/** A quantity with its unit, such as "8,000 ml", as the page writes it. */
const QUANTITY = orNull(writtenText("pantry", 60));
const PRODUCT = {
  productId: RECORD_ID,
  title: NAME,
  variantId: RECORD_ID,
  variantTitle: NAME,
  price: Type.Object({ amountMinor: Type.Integer(), currency: CODE_WORD }),
};

/** The products and the stock, as the Products and Stock pages show them. */
export const inventoryRead = defineRead({
  id: "inventory.read",
  title: { en: "Products and stock", ja: "商品と在庫" },
  description:
    "Read the shop's products and stock, as staff see them on the Products and Stock pages. stock has one line for each stock item at each location: the quantity on hand, allocated to orders and available, the reorder point, the target, the status (uncounted, out, low, healthy, or unconfigured when it has no reorder point), the lots with their expiry, and for a product its price. A quantity has its unit. unit is the unit in which the shop counts the item, and lotTracking says if the shop keeps it in lots (none, lots, or lots_with_expiry when each delivery needs an expiry): a stock change takes its quantity in that unit and names a lot by its code. productsWithoutStock lists the products that the shop sells and does not count, and archivedProducts the products that are off sale. " +
    "show chooses the lines: all, products, supplies (ingredients, packaging and operating supplies), or low (the items that are out or at their reorder point). search keeps the lines whose name has the words, or null for all.",
  sousChefNote:
    "For the whole record of one product, use commerce_entity_context.",
  words: {
    en: "how much butter is left, stock level, out of stock, running low, what must we reorder, price of a product, product list, ingredients on hand, packaging left, which lots expire, how many pieces are left, do we have enough",
    ja: "在庫、バターはあとどのくらいありますか、残り、在庫切れ、足りない材料、発注が必要なもの、商品の値段、商品一覧、包装材の残り、賞味期限、あと何個残っていますか、足りますか",
  },
  role: "viewer",
  readers: "page_roles",
  outsideApps: "may_read",
  input: Type.Object(
    {
      show: oneOf(["all", "products", "supplies", "low"]),
      search: orNull(
        textLimit(
          Type.String({
            minLength: 1,
            maxLength: 200,
            description: "Words of the name of a product or an item, or null",
          }),
        ),
      ),
    },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "inventory", id: null }),
  view: Type.Object({
    ...boundedList(
      "stock",
      Type.Object({
        inventoryItemId: RECORD_ID,
        name: NAME,
        category: oneOf([
          "ingredient",
          "packaging",
          "finished_good",
          "operating_supply",
        ]),
        locationId: orNull(RECORD_ID),
        location: NAME,
        unit: oneOf(["each", "gram", "kilogram", "milliliter", "liter"]),
        lotTracking: oneOf(["none", "lots", "lots_with_expiry"]),
        onHand: QUANTITY,
        allocated: QUANTITY,
        available: QUANTITY,
        reorderPoint: QUANTITY,
        target: QUANTITY,
        status: oneOf(["uncounted", "out", "low", "healthy", "unconfigured"]),
        ...boundedList(
          "lots",
          Type.Object({
            code: writtenText("member", 200),
            remaining: writtenText("pantry", 60),
            expiresAt: orNull(CODE_WORD),
            status: CODE_WORD,
          }),
          LOTS,
        ),
        product: orNull(Type.Object(PRODUCT)),
      }),
      ROWS,
    ),
    productsWithoutStock: Type.Array(
      Type.Object({ ...PRODUCT, madeToOrder: Type.Boolean() }),
      { maxItems: ROWS },
    ),
    archivedProducts: Type.Array(
      Type.Object({ productId: RECORD_ID, title: NAME }),
      { maxItems: ROWS },
    ),
  }),
  run: async (context: ReadContext<Env>, { show, search }) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const { client, merchantId } = merchant.value;
    const snapshot = await client.readStockSnapshot(merchantId);
    if (!snapshot.ok || snapshot.value.commerce.merchantId !== merchantId)
      return { kind: "unavailable" };
    const { rows, untrackedProducts, archivedProducts } =
      connectedStockOverview(snapshot.value);
    const items = new Map(
      snapshot.value.commerce.resources.inventoryItems.map((item) => [
        String(item.id),
        item,
      ]),
    );
    const words = search?.trim().toLowerCase() ?? "";
    const named = (...names: readonly (string | undefined)[]) =>
      names.some((name) => name?.toLowerCase().includes(words));
    const showsProducts = show === "all" || show === "products";
    return {
      kind: "found",
      view: {
        stock: rows
          .filter(
            (row) =>
              (show === "all" ||
                (show === "low"
                  ? needsReorder(row)
                  : (row.kind === "supply") === (show === "supplies"))) &&
              named(row.name, row.product?.productTitle),
          )
          .flatMap((row) => {
            const item = items.get(row.inventoryItemId);
            return item === undefined ? [] : [{ row, item }];
          })
          .map(({ row, item }) => ({
            inventoryItemId: row.inventoryItemId,
            name: row.name,
            category: row.category,
            locationId: row.locationId,
            location: row.location,
            unit: item.baseUnit,
            lotTracking:
              item.tracking.kind !== "lot_tracked"
                ? ("none" as const)
                : item.tracking.expiry === "required"
                  ? ("lots_with_expiry" as const)
                  : ("lots" as const),
            onHand: row.onHand,
            allocated: row.allocated,
            available: row.available,
            reorderPoint: row.reorderPoint,
            target: row.target,
            status: row.status,
            lots: row.lots.map(({ code, remaining, expiresAt, status }) => ({
              code,
              remaining,
              expiresAt,
              status,
            })),
            more: false,
            product: row.product && productOf(row.product),
          })),
        productsWithoutStock: showsProducts
          ? untrackedProducts
              .filter(({ name, productTitle }) => named(name, productTitle))
              .map((product) => ({
                ...productOf(product),
                madeToOrder: product.madeToOrder,
              }))
          : [],
        archivedProducts: showsProducts
          ? archivedProducts
              .filter(({ title }) => named(title))
              .map(({ productId, title }) => ({ productId, title }))
          : [],
        more: false,
      },
    };
  },
});

type Overview = ReturnType<typeof connectedStockOverview>;

function productOf(
  product:
    | Overview["untrackedProducts"][number]
    | NonNullable<Overview["rows"][number]["product"]>,
) {
  return {
    productId: product.productId,
    title: product.productTitle,
    variantId: product.variantId,
    variantTitle: product.variantTitle,
    price: product.price,
  };
}
