import {
  PATISSERIE_ITEMS,
  PATISSERIE_SUPPLIES,
  patisserieProductId,
  patisserieRecipeId,
  type PatisserieItem,
} from "@kiji-kinetics/commerce-client";

/*
 * What the demo shop sells, from the menu that `configure:patisserie-menu`
 * writes to a real shop, with how well each item sells and what the shop
 * keeps on the counter.
 */
export type DemoItem = Readonly<{
  item: PatisserieItem;
  slug: string;
  title: string;
  priceMinor: number;
  stocked: boolean;
  /** How often a buyer takes it, against the other items. */
  weight: number;
  /** The pieces that the shop keeps on the counter; null without a level. */
  level: number | null;
  /** The pieces on the counter at the start of the demo. */
  counter: number;
  productId: string;
  variantId: string;
  offerId: string;
  inventoryItemId: string;
  positionId: string;
  recipeId: string;
  menuEntryId: string;
  image: Readonly<{ url: string; altText: string }>;
}>;

/** The weight, the level and the pieces on the counter of each item. */
const SHOP: Readonly<
  Record<string, readonly [weight: number, level: number, counter: number]>
> = {
  financier_houjicha: [15, 48, 11],
  financier_maple: [13, 48, 51],
  financier_matcha: [11, 36, 9],
  financier_hazelnut: [9, 36, 36],
  financier_black_sesame: [8, 36, 40],
  financier_apple_cinnamon: [6, 24, 24],
  financier_ginger_citrus: [4, 24, 24],
  financier_coffee: [4, 24, 26],
  hotcake_financier: [2, 6, 6],
  pie_beef_bourguignon: [4, 12, 12],
  pie_steak_pepper: [3, 12, 13],
  pie_curry_chicken: [3, 12, 12],
  pie_beef_carotte: [2, 12, 12],
  pie_chicken_vegetables: [2, 12, 12],
  pastry_pear: [7, 24, 8],
  pastry_apple: [6, 24, 25],
  pastry_nectarine: [4, 12, 12],
  drink_caffe_latte: [16, 0, 0],
  drink_pour_over: [11, 0, 0],
  drink_houjicha_latte: [10, 0, 0],
  drink_matcha_latte: [9, 0, 0],
  drink_espresso: [6, 0, 0],
  drink_black_sesame_latte: [5, 0, 0],
  drink_ginger_latte: [3, 0, 0],
};

/** The storefront's own photo of an item; the build copies each file. */
function photo(slug: string): string {
  return new URL(
    `../../../storefront/public/products/patisserie/${slug}-320.webp`,
    import.meta.url,
  ).href;
}

export const ITEMS: readonly DemoItem[] = PATISSERIE_ITEMS.map((item) => {
  const [weight = 1, level = 0, counter = 0] = SHOP[item.slug] ?? [];
  return {
    item,
    slug: item.slug,
    title: item.title,
    priceMinor: item.priceMinor,
    stocked: item.supply.kind === "stocked",
    weight,
    level: level === 0 ? null : level,
    counter,
    productId: patisserieProductId(item),
    variantId: `variant_patisserie_${item.slug}`,
    offerId: `offer_patisserie_${item.slug}_cafe`,
    inventoryItemId: `inventory_patisserie_${item.slug}`,
    positionId: `position_patisserie_${item.slug}_cafe`,
    recipeId: patisserieRecipeId(item),
    menuEntryId: `menu_entry_patisserie_${item.slug}`,
    image: { url: photo(item.slug), altText: item.title },
  };
});

export const MENU_SECTIONS: readonly Readonly<{ id: string; name: string }>[] =
  [
    { id: "financiers", name: "Financiers" },
    { id: "hotcake", name: "Hotcake financier" },
    { id: "pies", name: "Pies" },
    { id: "pastries", name: "Pastries" },
    { id: "drinks", name: "Drinks" },
  ];

export const STOCKED = ITEMS.filter((item) => item.stocked);

export function itemBy(
  key: "slug" | "productId" | "inventoryItemId" | "menuEntryId" | "variantId",
  value: string,
): DemoItem | undefined {
  return ITEMS.find((item) => item[key] === value);
}

export type DemoSupply = Readonly<{
  supply: (typeof PATISSERIE_SUPPLIES)[number];
  available: number;
  reorderPoint: number;
  target: number;
  status: "out" | "low" | "healthy";
  supplierId: string;
  /** The days until the open lot expires; null for dry goods. */
  expiresInDays: number | null;
}>;

/** The share of the target that is left, for the items that run short. */
const SHORT: Readonly<Record<string, number>> = {
  inventory_cultured_butter: 0.18,
  inventory_matcha_powder: 0.12,
  inventory_egg_white: 0.27,
  inventory_orchard_fruit: 0.38,
  inventory_whole_milk: 0.46,
  inventory_almond_flour: 0.52,
  inventory_espresso_beans: 0.58,
};
const REORDER_SHARE = 0.3;

export const SUPPLIERS = [
  { id: "hinata_dairy", name: "Hinata Dairy" },
  { id: "komorebi_mills", name: "Komorebi Mills" },
  { id: "asagiri_tea", name: "Asagiri Tea" },
  { id: "minato_roasters", name: "Minato Roasters" },
  { id: "tsubame_produce", name: "Tsubame Produce" },
  { id: "orizuru_packaging", name: "Orizuru Packaging" },
] as const;

function supplierOf(id: string, packaging: boolean): string {
  if (packaging) return "orizuru_packaging";
  if (/milk|butter|cream|egg/u.test(id)) return "hinata_dairy";
  if (/matcha|houjicha/u.test(id)) return "asagiri_tea";
  if (/beans/u.test(id)) return "minato_roasters";
  if (/flour|sugar|sesame/u.test(id)) return "komorebi_mills";
  return "tsubame_produce";
}

export const SUPPLIES: readonly DemoSupply[] = PATISSERIE_SUPPLIES.map(
  (supply, index) => {
    const target = supply.dailyReceipt;
    const share =
      SHORT[supply.inventoryItemId] ?? 0.62 + ((index * 7) % 5) * 0.08;
    const available = Math.round((target * share) / 10) * 10;
    const reorderPoint = Math.round((target * REORDER_SHARE) / 10) * 10;
    const packaging = supply.category === "packaging";
    const fresh = /milk|butter|cream|egg|fruit|beef|chicken|ginger/u.test(
      supply.inventoryItemId,
    );
    return {
      supply,
      available,
      reorderPoint,
      target,
      status: available <= reorderPoint ? "low" : "healthy",
      supplierId: supplierOf(supply.inventoryItemId, packaging),
      expiresInDays: packaging ? null : fresh ? 2 + (index % 5) : 60 + index,
    };
  },
);
