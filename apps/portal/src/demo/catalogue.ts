import {
  PATISSERIE_ITEMS,
  PATISSERIE_SUPPLIES,
  patisserieProductId,
  patisserieRecipeId,
  type PatisserieItem,
} from "@kiji-kinetics/commerce-client";

import { localText } from "./language";
import { shopPhoto } from "./shop-photo";

/*
 * What the demo shop sells, from the menu that `configure:patisserie-menu`
 * writes to a real shop, with how well each item sells and what the shop
 * keeps on the counter.
 */
export type DemoItem = Readonly<{
  item: PatisserieItem;
  slug: string;
  /** The title and the description in the demo person's language. */
  title: string;
  description: string;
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
  // Sold out since lunch: the Products page shows one "Out of stock".
  pastry_nectarine: [4, 12, 0],
  drink_caffe_latte: [16, 0, 0],
  drink_pour_over: [11, 0, 0],
  drink_houjicha_latte: [10, 0, 0],
  drink_matcha_latte: [9, 0, 0],
  drink_espresso: [6, 0, 0],
  drink_black_sesame_latte: [5, 0, 0],
  drink_ginger_latte: [3, 0, 0],
};

/*
 * The Japanese of each menu item, by its slug, as a Japanese pâtisserie
 * writes it. The English stays in `PATISSERIE_ITEMS`, which real shops get.
 */
const FINANCIER = "焦がしバターとアーモンドのフィナンシェに、";
const PIE = "直径12 cm、約450 gのパイです。ふたはパイ生地、底はタルト生地で、";
const JAPANESE_ITEMS: Readonly<
  Record<string, readonly [title: string, description: string]>
> = {
  financier_black_sesame: [
    "黒ごまフィナンシェ",
    `${FINANCIER}香ばしく煎った黒ごまを合わせました。`,
  ],
  financier_hazelnut: [
    "ヘーゼルナッツフィナンシェ",
    `${FINANCIER}ローストしたヘーゼルナッツを合わせました。`,
  ],
  financier_maple: [
    "メープルフィナンシェ",
    `${FINANCIER}メープルのグラサージュをかけました。`,
  ],
  financier_matcha: ["抹茶フィナンシェ", `${FINANCIER}抹茶を合わせました。`],
  financier_ginger_citrus: [
    "ジンジャーシトラスフィナンシェ",
    `${FINANCIER}生姜と柑橘ピールを合わせました。`,
  ],
  financier_apple_cinnamon: [
    "アップルシナモンフィナンシェ",
    `${FINANCIER}りんごとシナモンを合わせました。`,
  ],
  financier_coffee: [
    "コーヒーフィナンシェ",
    `${FINANCIER}エスプレッソを合わせました。`,
  ],
  financier_houjicha: [
    "ほうじ茶フィナンシェ",
    `${FINANCIER}香ばしいほうじ茶を合わせました。`,
  ],
  hotcake_financier: [
    "ホットケーキフィナンシェ",
    "当店のフィナンシェを、ホットケーキの大きさに焼き上げました。焦がしバターとアーモンドの生地で、縁はさっくり、中はしっとりです。",
  ],
  pie_steak_pepper: [
    "ステーキ＆ペッパーパイ",
    `${PIE}牛肉、粗挽き黒こしょう、グレイビーを包みました。`,
  ],
  pie_beef_carotte: [
    "ビーフとキャロットのパイ",
    `${PIE}牛肉、にんじん、タイムを包みました。`,
  ],
  pie_beef_bourguignon: [
    "ブフ・ブルギニョンパイ",
    `${PIE}牛肉、赤ワイン、マッシュルーム、小玉ねぎを包みました。`,
  ],
  pie_curry_chicken: [
    "チキンカレーパイ",
    `${PIE}鶏肉、カレー、じゃがいもを包みました。`,
  ],
  pie_chicken_vegetables: [
    "チキンと野菜のパイ",
    `${PIE}鶏肉、ポロねぎ、にんじん、クリームを包みました。`,
  ],
  pastry_apple: [
    "りんごのデニッシュ",
    "パイ生地に、りんごとバニラをのせました。",
  ],
  pastry_pear: [
    "洋梨のデニッシュ",
    "パイ生地に、洋梨とアーモンドクリームをのせました。",
  ],
  pastry_nectarine: [
    "ネクタリンのデニッシュ",
    "パイ生地に、ネクタリンとあんずのナパージュをのせました。",
  ],
  drink_pour_over: [
    "ハンドドリップコーヒー",
    "シングルオリジンのコーヒーを、ペーパーフィルターで一杯ずつ手で淹れます。",
  ],
  drink_espresso: [
    "エスプレッソ",
    "当店のエスプレッソブレンドをダブルショットで。",
  ],
  drink_caffe_latte: [
    "カフェラテ",
    "ダブルエスプレッソに、スチームした牛乳を合わせました。",
  ],
  drink_matcha_latte: [
    "抹茶ラテ",
    "抹茶を点てて、スチームミルクを注ぎました。",
  ],
  drink_houjicha_latte: [
    "ほうじ茶ラテ",
    "ほうじ茶にスチームミルクを合わせました。",
  ],
  drink_black_sesame_latte: [
    "黒ごまラテ",
    "煎った黒ごまをすりつぶし、ミルクで温めました。",
  ],
  drink_ginger_latte: [
    "ジンジャーラテ",
    "生姜を煮出して、スチームミルクに合わせました。",
  ],
};

export const ITEMS: readonly DemoItem[] = PATISSERIE_ITEMS.map((item) => {
  const [weight = 1, level = 0, counter = 0] = SHOP[item.slug] ?? [];
  const [title, description] = JAPANESE_ITEMS[item.slug] ?? [];
  return {
    item,
    slug: item.slug,
    title: localText(item.title, title),
    description: localText(item.description, description),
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
    image: { url: shopPhoto(item.slug), altText: localText(item.title, title) },
  };
});

/** The menu of the shop: the Register and the menu draft show it. */
export const MENU_NAME = localText("Shop menu", "店舗メニュー");

export const MENU_SECTIONS: readonly Readonly<{ id: string; name: string }>[] =
  [
    { id: "financiers", name: localText("Financiers", "フィナンシェ") },
    {
      id: "hotcake",
      name: localText("Hotcake financier", "ホットケーキフィナンシェ"),
    },
    { id: "pies", name: localText("Pies", "パイ") },
    { id: "pastries", name: localText("Pastries", "デニッシュ") },
    { id: "drinks", name: localText("Drinks", "ドリンク") },
  ];

/** The options of a drink at the Register, which an order line names. */
export const DRINK_OPTION_NAMES = {
  oatMilk: localText("Oat milk", "オーツミルク"),
  extraShot: localText("Extra shot", "ショット追加"),
} as const;

export const STOCKED = ITEMS.filter((item) => item.stocked);

export function itemBy(
  key: "slug" | "productId" | "inventoryItemId" | "menuEntryId" | "variantId",
  value: string,
): DemoItem | undefined {
  return ITEMS.find((item) => item[key] === value);
}

export type DemoSupply = Readonly<{
  supply: (typeof PATISSERIE_SUPPLIES)[number];
  /** The name and the cost notes in the demo person's language. */
  name: string;
  notes: string | null;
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
  inventory_candied_citrus: 0,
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
  { id: "hinata_dairy", name: localText("Hinata Dairy", "ひなた乳業") },
  { id: "komorebi_mills", name: localText("Komorebi Mills", "こもれび製粉") },
  { id: "asagiri_tea", name: localText("Asagiri Tea", "朝霧製茶") },
  {
    id: "minato_roasters",
    name: localText("Minato Roasters", "みなと珈琲焙煎所"),
  },
  { id: "tsubame_produce", name: localText("Tsubame Produce", "つばめ青果") },
  {
    id: "orizuru_packaging",
    name: localText("Orizuru Packaging", "折鶴パッケージ"),
  },
] as const;

export type SupplierId = (typeof SUPPLIERS)[number]["id"];

/** The name of a supplier in the demo person's language. */
export function supplierName(id: string): string {
  return SUPPLIERS.find((supplier) => supplier.id === id)?.name ?? id;
}

/** The Japanese name and cost notes of each supply, by its inventory item. */
const JAPANESE_SUPPLIES: Readonly<
  Record<string, readonly [name: string, notes: string]>
> = {
  inventory_espresso_beans: [
    "エスプレッソブレンド豆",
    "焙煎済みのエスプレッソブレンド",
  ],
  inventory_filter_coffee_beans: [
    "シングルオリジンのドリップ用豆",
    "浅煎りのハンドドリップ用ロット",
  ],
  inventory_whole_milk: ["牛乳", "北海道産 乳脂肪3.7%、ケース入り"],
  inventory_water: ["水", "ミネラルを整えた抽出用の水"],
  inventory_sugar: ["グラニュー糖", "北海道産てんさいのグラニュー糖"],
  inventory_matcha_powder: ["抹茶", "宇治の一番茶、缶入り"],
  inventory_houjicha_powder: ["ほうじ茶パウダー", "石臼挽きのほうじ茶"],
  inventory_black_sesame: ["黒ごま", "鹿児島産の煎り黒ごま"],
  inventory_ginger: ["生姜", "高知産の生姜"],
  inventory_cultured_butter: ["発酵無塩バター", "製菓用の発酵バター"],
  inventory_egg_white: ["卵白", "冷蔵の殺菌液卵白、製菓用パック"],
  inventory_whole_egg: ["全卵", "液全卵、つや出しにも使用"],
  inventory_almond_flour: [
    "バレンシア産アーモンドプードル",
    "皮なしの極細アーモンドパウダー",
  ],
  inventory_hazelnut_flour: [
    "ローストヘーゼルナッツのパウダーとクラッシュ",
    "ピエモンテ産のローストヘーゼルナッツ",
  ],
  inventory_pastry_flour: ["フランス産T55小麦粉", "石臼挽きT55、袋入り"],
  inventory_honey_maple: [
    "アカシアはちみつとアンバーメープル",
    "ケベック産アンバーメープルとアカシアはちみつ",
  ],
  inventory_candied_citrus: ["柚子とオレンジのピール", "角切りの柑橘ピール"],
  inventory_orchard_fruit: ["季節の果物", "青森産のりんご、洋梨、ネクタリン"],
  inventory_chuck_beef: ["国産牛の肩肉とすね肉", "煮込み用の角切り牛肉"],
  inventory_chicken_thigh: ["平飼い鶏のもも肉", "下処理済みの鶏もも肉"],
  inventory_mirepoix_stock: [
    "香味野菜、ハーブ、ワイン、フォン",
    "香味野菜、赤ワイン、仔牛のジュ",
  ],
  inventory_heavy_cream: ["生クリーム 42%", "冷蔵の生クリーム"],
  inventory_financier_bag: [
    "フィナンシェ用グラシン袋とシール",
    "個包装の袋とシール",
  ],
  inventory_hotcake_box: [
    "ホットケーキフィナンシェのギフト箱",
    "箔押しの専用箱",
  ],
  inventory_pie_box: [
    "通気孔付きクラフトのパイ箱と敷紙",
    "12 cmパイ用の通気孔付きの箱",
  ],
  inventory_pastry_box: [
    "窓付きのデニッシュ箱と台紙",
    "フルーツデニッシュ用の金の台紙と箱",
  ],
  inventory_cup_sleeve: [
    "二重構造のカップ、ふた、スリーブ",
    "8 oz と 12 oz のカップとふたのセット",
  ],
};

/** The name of a supply in the demo person's language, by its item. */
export function supplyName(
  supply: Readonly<{ inventoryItemId: string; name: string }>,
): string {
  return localText(supply.name, JAPANESE_SUPPLIES[supply.inventoryItemId]?.[0]);
}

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
    const notes = supply.costTerms.notes;
    return {
      supply,
      name: supplyName(supply),
      notes:
        notes === null
          ? null
          : localText(notes, JAPANESE_SUPPLIES[supply.inventoryItemId]?.[1]),
      available,
      reorderPoint,
      target,
      status:
        available === 0 ? "out" : available <= reorderPoint ? "low" : "healthy",
      supplierId: supplierOf(supply.inventoryItemId, packaging),
      expiresInDays: packaging ? null : fresh ? 2 + (index % 5) : 60 + index,
    };
  },
);

export const LOCATIONS = {
  shop: { id: "location_cafe", name: localText("Shop", "店舗") },
  storeRoom: {
    id: "location_store_room",
    name: localText("Store room", "倉庫"),
  },
} as const;

/** The supplies with back stock in the store room, in days of use. */
export const BACK_STOCK: Readonly<Record<string, number>> = {
  inventory_pastry_flour: 3,
  inventory_sugar: 4,
  inventory_financier_bag: 6,
  inventory_almond_flour: 2,
};

/*
 * Records off the menu. Each one shows a state of the Products page or of
 * the Ingredients page that no menu item has. None of them sells in the demo, so
 * the orders, the counter and the costs do not know them.
 */
export type OffMenuProduct = Readonly<{
  slug: string;
  title: string;
  description: string;
  priceMinor: number;
  /** Why the shop cannot delete it: an order holds it, or nothing does. */
  deleteBlock: "sold" | null;
  productId: string;
  variantId: string;
  offerId: string;
}>;

/** A title or a description: English, then Japanese. */
type Texts = readonly [english: string, japanese: string];

function offMenu(
  slug: string,
  [title, japaneseTitle]: Texts,
  priceMinor: number,
  deleteBlock: OffMenuProduct["deleteBlock"],
  [description, japaneseDescription]: Texts = ["", ""],
): OffMenuProduct {
  return {
    slug,
    title: localText(title, japaneseTitle),
    description: localText(description, japaneseDescription),
    priceMinor,
    deleteBlock,
    productId: `product_demo_${slug}`,
    variantId: `variant_demo_${slug}`,
    offerId: `offer_demo_${slug}_cafe`,
  };
}

/** On sale with no stock position: the shop does not know how many it has. */
export const NOT_TRACKED: readonly OffMenuProduct[] = [
  offMenu(
    "gift_card_3000",
    ["Gift card ¥3,000", "ギフトカード ¥3,000"],
    3_000,
    "sold",
    [
      "A paper gift card for the shop, in an envelope.",
      "当店で使える紙のギフトカードです。封筒に入れてお渡しします。",
    ],
  ),
  offMenu(
    "drip_bags",
    ["Drip coffee bags, box of 5", "ドリップバッグ 5袋入り"],
    1_200,
    null,
    [
      "Five single-cup drip bags of the house filter roast.",
      "当店のドリップ用焙煎豆を使った、一杯分のドリップバッグ5袋です。",
    ],
  ),
];

/** A new bake with a stock position that nobody counted yet. */
export const NOT_COUNTED: OffMenuProduct = offMenu(
  "financier_chestnut",
  ["Chestnut financier", "栗のフィナンシェ"],
  340,
  null,
  [
    "Brown butter financier with candied chestnut. A trial bake for winter.",
    "焦がしバターのフィナンシェに、栗の甘露煮を合わせました。冬に向けた試作です。",
  ],
);

/** Finished goods in stock that no product sells yet. */
export const NOT_LINKED = {
  inventoryItemId: "inventory_demo_gift_box_6",
  name: localText("Financier gift box of 6", "フィナンシェ 6個入りギフト箱"),
  pieces: 14,
} as const;

/** Past seasonal products, off sale. */
export const ARCHIVED: readonly OffMenuProduct[] = [
  offMenu(
    "financier_sakura",
    ["Sakura financier", "桜のフィナンシェ"],
    320,
    "sold",
  ),
  offMenu(
    "pastry_peach",
    ["White peach pastry", "白桃のデニッシュ"],
    520,
    "sold",
  ),
  offMenu("pie_pumpkin", ["Pumpkin pie", "かぼちゃのパイ"], 680, null),
];

/** Supplies of the shop itself, which no recipe uses. */
export const OPERATING_SUPPLIES = [
  {
    inventoryItemId: "inventory_demo_receipt_paper",
    name: localText("Receipt paper rolls", "レシート用ロール紙"),
    // In stock with no reorder point: the page cannot call it low.
    pieces: 14,
  },
  {
    inventoryItemId: "inventory_demo_sanitiser",
    name: localText("Sanitiser refill", "消毒液の詰め替え"),
    // Never counted.
    pieces: null,
  },
] as const;
