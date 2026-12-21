// The pâtisserie menu of shop.kiji.sh: a flavour chart of financiers, the
// hotcake financier, savoury pies with their cross-section, fruit pastries
// and a board of drinks. Commerce owns the items, prices and stock; this module owns
// how they look. Items are drawn in CSS until the shop has photographs.
import React from "react";
import {
  SectionBar,
  useShopFonts,
  type SectionBarLink,
} from "./shop-parts.tsx";

export function patisserieMastheadDetail(language: PatisserieLanguage): string {
  return language === "ja"
    ? "パティスリー・東京 — 事前にご注文、店頭でお受け取り"
    : "Pâtisserie · Tokyo — order ahead, collect at the counter";
}

const PATISSERIE_SLUGS = [
  "financier_black_sesame",
  "financier_hazelnut",
  "financier_maple",
  "financier_matcha",
  "financier_ginger_citrus",
  "financier_apple_cinnamon",
  "financier_coffee",
  "financier_houjicha",
  "hotcake_financier",
  "pie_steak_pepper",
  "pie_beef_carotte",
  "pie_taiwanese_beef",
  "pie_curry_chicken",
  "pie_chicken_vegetables",
  "pastry_apple",
  "pastry_pear",
  "pastry_nectarine",
  "drink_pour_over",
  "drink_espresso",
  "drink_caffe_latte",
  "drink_matcha_latte",
  "drink_houjicha_latte",
  "drink_black_sesame_latte",
  "drink_ginger_latte",
] as const;

export type PatisserieSlug = (typeof PATISSERIE_SLUGS)[number];
export type PatisserieProductId = `menu_entry_patisserie_${PatisserieSlug}`;
type PatisserieLanguage = "en" | "ja";

type FinancierFlavour =
  | "sesame"
  | "hazelnut"
  | "maple"
  | "matcha"
  | "ginger"
  | "apple"
  | "coffee"
  | "houjicha";
type PieFilling = "pepper" | "carotte" | "taiwanese_beef" | "curry" | "chicken";
type PastryFruit = "apple" | "pear" | "nectarine";
type DrinkGroup = "coffee" | "latte";

type PatisserieArt =
  | Readonly<{ kind: "financier"; flavour: FinancierFlavour }>
  | Readonly<{ kind: "hotcake" }>
  | Readonly<{ kind: "pie"; filling: PieFilling }>
  | Readonly<{ kind: "pastry"; fruit: PastryFruit }>
  | Readonly<{ kind: "drink"; group: DrinkGroup }>;

type LocalText = Readonly<Record<PatisserieLanguage, string>>;

type PatisserieCopy = Readonly<{
  title: string;
  description: string;
  allergens: string;
}>;

type PatisserieProduct = Readonly<{
  slug: PatisserieSlug;
  art: PatisserieArt;
  japaneseName: string;
  chartName: string;
  inside?: LocalText;
  copy: Readonly<Record<PatisserieLanguage, PatisserieCopy>>;
}>;

const FINANCIER_ALLERGENS: LocalText = {
  en: "almond, wheat, dairy, egg",
  ja: "アーモンド・小麦・乳・卵",
};

function financier(
  slug: PatisserieSlug,
  flavour: FinancierFlavour,
  chartName: string,
  japaneseName: string,
  en: string,
  ja: string,
  extraAllergen?: LocalText,
): PatisserieProduct {
  return {
    slug,
    art: { kind: "financier", flavour },
    japaneseName,
    chartName,
    copy: {
      en: {
        title: `${chartName.charAt(0).toUpperCase()}${chartName.slice(1)} financier`,
        description: en,
        allergens:
          extraAllergen === undefined
            ? FINANCIER_ALLERGENS.en
            : `${FINANCIER_ALLERGENS.en}, ${extraAllergen.en}`,
      },
      ja: {
        title: `${japaneseName}フィナンシェ`,
        description: ja,
        allergens:
          extraAllergen === undefined
            ? FINANCIER_ALLERGENS.ja
            : `${FINANCIER_ALLERGENS.ja}・${extraAllergen.ja}`,
      },
    },
  };
}

function pie(
  slug: PatisserieSlug,
  filling: PieFilling,
  title: LocalText,
  japaneseName: string,
  inside: LocalText,
  meat: LocalText,
): PatisserieProduct {
  return {
    slug,
    art: { kind: "pie", filling },
    japaneseName,
    chartName: title.en,
    inside,
    copy: {
      en: {
        title: title.en,
        description: `A 12 cm pie of about 450 g: puff pastry lid, shortcrust base, ${inside.en.toLowerCase()}.`,
        allergens: `wheat, dairy, egg, ${meat.en}`,
      },
      ja: {
        title: title.ja,
        description: `直径12cm・約450gのパイ。パイ生地のふたとショートクラストの土台に、${inside.ja}。`,
        allergens: `小麦・乳・卵・${meat.ja}`,
      },
    },
  };
}

function pastry(
  slug: PatisserieSlug,
  fruit: PastryFruit,
  title: LocalText,
  japaneseName: string,
  description: LocalText,
  allergens: LocalText,
): PatisserieProduct {
  return {
    slug,
    art: { kind: "pastry", fruit },
    japaneseName,
    chartName: title.en,
    copy: {
      en: {
        title: title.en,
        description: description.en,
        allergens: allergens.en,
      },
      ja: {
        title: title.ja,
        description: description.ja,
        allergens: allergens.ja,
      },
    },
  };
}

function drink(
  slug: PatisserieSlug,
  group: DrinkGroup,
  title: LocalText,
  description: LocalText,
  allergens: LocalText,
): PatisserieProduct {
  return {
    slug,
    art: { kind: "drink", group },
    japaneseName: title.ja,
    chartName: title.en,
    copy: {
      en: {
        title: title.en,
        description: description.en,
        allergens: allergens.en,
      },
      ja: {
        title: title.ja,
        description: description.ja,
        allergens: allergens.ja,
      },
    },
  };
}

const NO_ALLERGENS: LocalText = { en: "none", ja: "なし" };
const DAIRY: LocalText = { en: "dairy", ja: "乳" };
const BEEF: LocalText = { en: "beef", ja: "牛肉" };
const CHICKEN: LocalText = { en: "chicken", ja: "鶏肉" };
// The Taiwanese braised beef uses soy sauce and doubanjiang.
const BEEF_AND_SOY: LocalText = { en: "beef, soy", ja: "牛肉・大豆" };

export const PATISSERIE_PRODUCTS: readonly PatisserieProduct[] = [
  financier(
    "financier_black_sesame",
    "sesame",
    "black sesame",
    "黒ごま",
    "Brown butter and almond with toasted black sesame.",
    "焦がしバターとアーモンドに、香ばしい黒ごま。",
    { en: "sesame", ja: "ごま" },
  ),
  financier(
    "financier_hazelnut",
    "hazelnut",
    "hazelnut",
    "ヘーゼルナッツ",
    "Brown butter and roasted hazelnut.",
    "焦がしバターとローストしたヘーゼルナッツ。",
    { en: "hazelnut", ja: "ヘーゼルナッツ" },
  ),
  financier(
    "financier_maple",
    "maple",
    "maple",
    "メープル",
    "Brown butter and almond under a maple glaze.",
    "焦がしバターとアーモンドに、メープルのグレーズ。",
  ),
  financier(
    "financier_matcha",
    "matcha",
    "matcha",
    "抹茶",
    "Brown butter and almond with clean matcha bitterness.",
    "焦がしバターとアーモンドに、すっきりした抹茶の苦み。",
  ),
  financier(
    "financier_ginger_citrus",
    "ginger",
    "ginger citrus",
    "ジンジャーシトラス",
    "Brown butter with fresh ginger and candied citrus peel.",
    "焦がしバターに、生姜と柑橘ピール。",
  ),
  financier(
    "financier_apple_cinnamon",
    "apple",
    "apple cinnamon",
    "アップルシナモン",
    "Brown butter and almond with apple and cinnamon.",
    "焦がしバターとアーモンドに、りんごとシナモン。",
    { en: "apple", ja: "りんご" },
  ),
  financier(
    "financier_coffee",
    "coffee",
    "coffee",
    "コーヒー",
    "Brown butter and almond with espresso.",
    "焦がしバターとアーモンドに、エスプレッソ。",
  ),
  financier(
    "financier_houjicha",
    "houjicha",
    "houjicha",
    "ほうじ茶",
    "Brown butter and almond with roasted houjicha tea.",
    "焦がしバターとアーモンドに、香ばしいほうじ茶。",
  ),
  {
    slug: "hotcake_financier",
    art: { kind: "hotcake" },
    japaneseName: "ホットケーキ・フィナンシェ",
    chartName: "hotcake financier",
    copy: {
      en: {
        title: "Hotcake financier",
        description:
          "Our financier, baked the size of a hotcake. Brown butter and almond, crisp at the edge and soft in the middle.",
        allergens: FINANCIER_ALLERGENS.en,
      },
      ja: {
        title: "ホットケーキ・フィナンシェ",
        description:
          "ホットケーキの大きさに焼いたフィナンシェ。焦がしバターとアーモンド、縁はカリッと、中はしっとり。",
        allergens: FINANCIER_ALLERGENS.ja,
      },
    },
  },
  pie(
    "pie_steak_pepper",
    "pepper",
    { en: "Steak and pepper", ja: "ステーキ＆ペッパーパイ" },
    "ステーキ＆ペッパー",
    {
      en: "Beef, cracked black pepper, gravy",
      ja: "牛肉、粗挽き黒こしょう、グレイビー",
    },
    BEEF,
  ),
  pie(
    "pie_beef_carotte",
    "carotte",
    { en: "Beef and carrot", ja: "ビーフ＆キャロットパイ" },
    "ビーフ＆キャロット",
    { en: "Beef, carrot, thyme", ja: "牛肉、にんじん、タイム" },
    BEEF,
  ),
  pie(
    "pie_taiwanese_beef",
    "taiwanese_beef",
    { en: "Taiwanese braised beef", ja: "台湾牛肉＆酸菜パイ" },
    "台湾牛肉＆酸菜",
    {
      en: "Beef, tomato, pickled mustard greens, spiced soy gravy",
      ja: "牛肉、トマト、酸菜、青ねぎ、五香醤油グレイビー",
    },
    BEEF_AND_SOY,
  ),
  pie(
    "pie_curry_chicken",
    "curry",
    { en: "Curry chicken", ja: "カレーチキンパイ" },
    "カレーチキン",
    { en: "Chicken, curry, potato", ja: "鶏肉、カレー、じゃがいも" },
    CHICKEN,
  ),
  pie(
    "pie_chicken_vegetables",
    "chicken",
    { en: "Chicken and vegetables", ja: "チキン＆野菜パイ" },
    "チキン＆野菜",
    {
      en: "Chicken, leek, carrot, cream",
      ja: "鶏肉、ポロねぎ、にんじん、クリーム",
    },
    CHICKEN,
  ),
  pastry(
    "pastry_apple",
    "apple",
    { en: "Apple", ja: "アップル" },
    "アップル",
    { en: "Puff pastry, apple, vanilla", ja: "パイ生地、りんご、バニラ" },
    { en: "wheat, dairy, egg, apple", ja: "小麦・乳・卵・りんご" },
  ),
  pastry(
    "pastry_pear",
    "pear",
    { en: "Pear", ja: "洋梨" },
    "洋梨",
    {
      en: "Puff pastry, pear, almond cream",
      ja: "パイ生地、洋梨、アーモンドクリーム",
    },
    { en: "wheat, dairy, egg, almond", ja: "小麦・乳・卵・アーモンド" },
  ),
  pastry(
    "pastry_nectarine",
    "nectarine",
    { en: "Nectarine", ja: "ネクタリン" },
    "ネクタリン",
    {
      en: "Puff pastry, nectarine, apricot glaze",
      ja: "パイ生地、ネクタリン、アプリコットのグレーズ",
    },
    { en: "wheat, dairy, egg, peach", ja: "小麦・乳・卵・もも" },
  ),
  drink(
    "drink_pour_over",
    "coffee",
    { en: "Pour-over coffee", ja: "ハンドドリップコーヒー" },
    {
      en: "Single-origin coffee, brewed by hand through a paper filter.",
      ja: "シングルオリジンの豆を、ペーパーフィルターで一杯ずつ淹れます。",
    },
    NO_ALLERGENS,
  ),
  drink(
    "drink_espresso",
    "coffee",
    { en: "Espresso", ja: "エスプレッソ" },
    {
      en: "A double shot of our espresso blend.",
      ja: "エスプレッソブレンドのダブルショット。",
    },
    NO_ALLERGENS,
  ),
  drink(
    "drink_caffe_latte",
    "coffee",
    { en: "Caffè latte", ja: "カフェラテ" },
    {
      en: "A double espresso with steamed whole milk.",
      ja: "ダブルエスプレッソに、スチームした牛乳を注いで。",
    },
    DAIRY,
  ),
  drink(
    "drink_matcha_latte",
    "latte",
    { en: "Matcha latte", ja: "抹茶ラテ" },
    {
      en: "Ceremonial matcha, whisked and topped with steamed milk.",
      ja: "点てた抹茶に、スチームミルクを注いで。",
    },
    DAIRY,
  ),
  drink(
    "drink_houjicha_latte",
    "latte",
    { en: "Houjicha latte", ja: "ほうじ茶ラテ" },
    {
      en: "Roasted green tea with steamed milk.",
      ja: "香ばしいほうじ茶に、スチームミルクを合わせて。",
    },
    DAIRY,
  ),
  drink(
    "drink_black_sesame_latte",
    "latte",
    { en: "Black sesame latte", ja: "黒ごまラテ" },
    {
      en: "Toasted black sesame, ground and warmed with milk.",
      ja: "炒った黒ごまをすりつぶし、牛乳で温めて。",
    },
    { en: "sesame, dairy", ja: "ごま・乳" },
  ),
  drink(
    "drink_ginger_latte",
    "latte",
    { en: "Ginger latte", ja: "ジンジャーラテ" },
    {
      en: "Fresh ginger, simmered and stirred into steamed milk.",
      ja: "生姜を煮出して、スチームミルクに合わせて。",
    },
    DAIRY,
  ),
];

export function patisserieProductId(slug: PatisserieSlug): PatisserieProductId {
  return `menu_entry_patisserie_${slug}`;
}

export function patisserieProduct(id: string): PatisserieProduct | undefined {
  return PATISSERIE_PRODUCTS.find(
    (product) => patisserieProductId(product.slug) === id,
  );
}

type MenuCopy = Readonly<{
  sections: string;
  nav: Readonly<{
    financiers: string;
    pies: string;
    pastries: string;
    drinks: string;
  }>;
  financierHeading: [string, string];
  financierNote: string;
  hotcakeHeading: [string, string];
  pies: string;
  inside: string;
  pastryLid: string;
  shortcrustBase: string;
  pastries: string;
  pastriesSub: string;
  drinks: string;
  madeToOrder: string;
  drinkGroups: Readonly<Record<DrinkGroup, string>>;
  allergens: string;
  add: string;
  soldOut: string;
  remove: string;
  quantity: string;
  availableOnly: string;
}>;

const MENU_COPY: Readonly<Record<PatisserieLanguage, MenuCopy>> = {
  en: {
    sections: "Shop",
    nav: {
      financiers: "Financiers",
      pies: "Pies",
      pastries: "Pastries",
      drinks: "Drinks",
    },
    financierHeading: ["Eight flavours of", "financier"],
    financierNote: "Brown butter and almond in every one.",
    hotcakeHeading: ["Hotcake", "financier"],
    pies: "Pies",
    inside: "12 cm · Puff lid & shortcrust base",
    pastryLid: "Flaky puff pastry lid",
    shortcrustBase: "Crisp shortcrust base",
    pastries: "Pastries",
    pastriesSub: "Laminated butter puff pastry",
    drinks: "Drinks",
    madeToOrder: "Made to order",
    drinkGroups: { coffee: "Coffee", latte: "Tea and lattes" },
    allergens: "Allergens",
    add: "Add",
    soldOut: "Sold out",
    remove: "Remove one",
    quantity: "in your order",
    availableOnly: "Available only",
  },
  ja: {
    sections: "ショップ",
    nav: {
      financiers: "フィナンシェ",
      pies: "パイ",
      pastries: "タルト",
      drinks: "ドリンク",
    },
    financierHeading: ["8種の", "フィナンシェ"],
    financierNote: "すべて焦がしバターとアーモンドで焼いています。",
    hotcakeHeading: ["ホットケーキ", "フィナンシェ"],
    pies: "パイ",
    inside: "直径12cm · パイ生地のふたとショートクラスト",
    pastryLid: "サクサクのパイ生地のふた",
    shortcrustBase: "ショートクラストの土台",
    pastries: "タルト",
    pastriesSub: "発酵バターの折り込みパイ生地",
    drinks: "ドリンク",
    madeToOrder: "ご注文を受けてからお作りします",
    drinkGroups: { coffee: "コーヒー", latte: "ティーとラテ" },
    allergens: "アレルギー",
    add: "追加",
    soldOut: "売り切れ",
    remove: "1つ減らす",
    quantity: "の数量",
    availableOnly: "注文可能のみ",
  },
};

export type PatisserieMenuItem = Readonly<{
  slug: PatisserieSlug;
  price: string;
  available: boolean;
  quantity: number;
}>;

/** The cart and the order status, which the section bar also holds. */
type PatisserieShopNav = Readonly<{
  cartLabel: string;
  cartCount: number;
  cartOpen: boolean;
  onOpenCart: () => void;
  orderStatus?: Readonly<{ href: string; label: string }>;
}>;

type PatisserieMenuProps = Readonly<{
  language: PatisserieLanguage;
  items: readonly PatisserieMenuItem[];
  shopNav: PatisserieShopNav;
  onIncrease: React.MouseEventHandler<HTMLButtonElement>;
  onDecrease: React.MouseEventHandler<HTMLButtonElement>;
}>;

type Entry = Readonly<{ product: PatisserieProduct; item: PatisserieMenuItem }>;

export function PatisserieMenu(props: PatisserieMenuProps): React.ReactNode {
  useShopFonts();
  const [onlyAvailable, setOnlyAvailable] = React.useState(false);
  const copy = MENU_COPY[props.language];
  const entries: Entry[] = [];
  for (const item of props.items) {
    const product = PATISSERIE_PRODUCTS.find(
      (candidate) => candidate.slug === item.slug,
    );
    if (product !== undefined) entries.push({ product, item });
  }
  const hasSoldOut = entries.some((entry) => !entry.item.available);
  const hasAvailable = entries.some((entry) => entry.item.available);
  const showAvailableFilter = hasSoldOut && hasAvailable;
  const visible =
    onlyAvailable && showAvailableFilter
      ? entries.filter((entry) => entry.item.available)
      : entries;
  const financiers = visible.filter(
    (entry) => entry.product.art.kind === "financier",
  );
  const hotcake = visible.find((entry) => entry.product.art.kind === "hotcake");
  const pies = visible.filter((entry) => entry.product.art.kind === "pie");
  const pastries = visible.filter(
    (entry) => entry.product.art.kind === "pastry",
  );
  const drinkGroups = (["coffee", "latte"] as const)
    .map((group) => ({
      group,
      drinks: visible.filter(
        (entry) =>
          entry.product.art.kind === "drink" &&
          entry.product.art.group === group,
      ),
    }))
    .filter((group) => group.drinks.length > 0);
  const links: SectionBarLink[] = [
    ...(financiers.length === 0
      ? []
      : [{ href: "#patisserie-financiers", label: copy.nav.financiers }]),
    ...(pies.length === 0
      ? []
      : [{ href: "#patisserie-pies", label: copy.nav.pies }]),
    ...(pastries.length === 0
      ? []
      : [{ href: "#patisserie-pastries", label: copy.nav.pastries }]),
    ...(drinkGroups.length === 0
      ? []
      : [{ href: "#patisserie-drinks", label: copy.nav.drinks }]),
    ...(props.shopNav.orderStatus === undefined
      ? []
      : [props.shopNav.orderStatus]),
  ];
  const control = (
    entry: Entry,
    variant: "outline" | "solid",
  ): React.ReactNode => (
    <PatisserieAddControl
      entry={entry}
      variant={variant}
      language={props.language}
      onIncrease={props.onIncrease}
      onDecrease={props.onDecrease}
    />
  );
  // The footer says that each item lists its allergens, so each one does.
  const allergens = (entry: Entry): React.ReactNode => (
    <p className="patisserie-allergens">
      {`${copy.allergens}: ${entry.product.copy[props.language].allergens}`}
    </p>
  );
  return (
    <div className="patisserie-menu">
      <SectionBar
        label={copy.sections}
        links={links}
        cartOpen={props.shopNav.cartOpen}
        onOpenCart={props.shopNav.onOpenCart}
      >
        {`${props.shopNav.cartLabel} (${props.shopNav.cartCount})`}
      </SectionBar>

      {showAvailableFilter ? (
        <div className="patisserie-filter-bar">
          <button
            type="button"
            className="patisserie-filter-chip"
            aria-pressed={onlyAvailable}
            onClick={() => setOnlyAvailable((current) => !current)}
          >
            <span className="patisserie-filter-dot" aria-hidden="true" />
            {copy.availableOnly}
          </button>
        </div>
      ) : null}

      {financiers.length === 0 ? null : (
        <section
          id="patisserie-financiers"
          className="patisserie-chart"
          aria-labelledby="patisserie-financiers-heading"
        >
          <div className="patisserie-chart-heading">
            <span lang="ja">フィナンシェ</span>
            <h2 id="patisserie-financiers-heading">
              {copy.financierHeading[0]}
              <br />
              {copy.financierHeading[1]}
            </h2>
          </div>
          <div className="patisserie-chart-grid">
            {financiers.map((entry) => (
              <article
                key={entry.product.slug}
                className="patisserie-chart-item"
                data-available={entry.item.available ? "true" : "false"}
                id={patisserieProductId(entry.product.slug)}
              >
                <div className="patisserie-chart-art">
                  <PatisseriePhoto
                    product={entry.product}
                    sizes="(max-width: 47rem) 50vw, 18rem"
                  />
                  {entry.item.available ? null : (
                    <span className="patisserie-photo-badge" aria-hidden="true">
                      {copy.soldOut}
                    </span>
                  )}
                </div>
                <div className="patisserie-chart-copy">
                  <div className="patisserie-chart-title-row">
                    <h3>{entry.product.chartName}</h3>
                    <span lang="ja">{entry.product.japaneseName}</span>
                  </div>
                  {allergens(entry)}
                  <div className="patisserie-price-row">
                    <span className="patisserie-price">{entry.item.price}</span>
                    {control(entry, "outline")}
                  </div>
                </div>
              </article>
            ))}
          </div>
          <p className="patisserie-chart-note">{copy.financierNote}</p>
        </section>
      )}

      {hotcake === undefined ? null : (
        <section
          className="patisserie-hotcake"
          data-available={hotcake.item.available ? "true" : "false"}
          id={patisserieProductId(hotcake.product.slug)}
          aria-labelledby="patisserie-hotcake-heading"
        >
          <div className="patisserie-hotcake-inner">
            <div className="patisserie-arch patisserie-hotcake-arch">
              <PatisseriePhoto
                product={hotcake.product}
                sizes="(max-width: 47rem) 100vw, 40vw"
              />
            </div>
            <div className="patisserie-hotcake-copy">
              <span lang="ja">{hotcake.product.japaneseName}</span>
              <h2 id="patisserie-hotcake-heading">
                {copy.hotcakeHeading[0]}
                <br />
                <span>{copy.hotcakeHeading[1]}</span>
              </h2>
              <p>{hotcake.product.copy[props.language].description}</p>
              {allergens(hotcake)}
              <div className="patisserie-price-row">
                <span className="patisserie-price">{hotcake.item.price}</span>
                {control(hotcake, "solid")}
              </div>
            </div>
          </div>
        </section>
      )}

      {pies.length === 0 ? null : (
        <section
          id="patisserie-pies"
          className="patisserie-pies"
          aria-labelledby="patisserie-pies-heading"
        >
          <div className="patisserie-section-heading">
            <div>
              <span className="patisserie-section-kicker" lang="ja">
                セイボリーパイ
              </span>
              <h2 id="patisserie-pies-heading">{copy.pies}</h2>
            </div>
            <span className="patisserie-section-sub">{copy.inside}</span>
          </div>
          {pies.map((entry) => (
            <article
              key={entry.product.slug}
              className="patisserie-pie"
              data-available={entry.item.available ? "true" : "false"}
              id={patisserieProductId(entry.product.slug)}
            >
              <span lang="ja" className="patisserie-pie-japanese">
                {entry.product.japaneseName}
              </span>
              <div className="patisserie-pie-disc">
                <PatisseriePhoto
                  product={entry.product}
                  sizes="(max-width: 47rem) 8rem, 16rem"
                />
                {entry.item.available ? null : (
                  <span className="patisserie-photo-badge" aria-hidden="true">
                    {copy.soldOut}
                  </span>
                )}
              </div>
              <PieCrossSection
                slug={entry.product.slug}
                inside={entry.product.inside?.[props.language] ?? ""}
                lid={copy.pastryLid}
                base={copy.shortcrustBase}
              />
              <div className="patisserie-pie-copy">
                <h3>{entry.product.copy[props.language].title}</h3>
                {allergens(entry)}
                <div className="patisserie-price-row">
                  <span className="patisserie-price">{entry.item.price}</span>
                  {control(entry, "outline")}
                </div>
              </div>
            </article>
          ))}
        </section>
      )}

      {pastries.length === 0 ? null : (
        <section
          id="patisserie-pastries"
          className="patisserie-pastries"
          aria-labelledby="patisserie-pastries-heading"
        >
          <div className="patisserie-pastries-inner">
            <div className="patisserie-section-heading">
              <div>
                <span className="patisserie-section-kicker" lang="ja">
                  季節のタルト
                </span>
                <h2 id="patisserie-pastries-heading">{copy.pastries}</h2>
              </div>
              <span className="patisserie-section-sub">{copy.pastriesSub}</span>
            </div>
            <div className="patisserie-pastry-grid">
              {pastries.map((entry) => (
                <article
                  key={entry.product.slug}
                  className="patisserie-pastry"
                  data-available={entry.item.available ? "true" : "false"}
                  id={patisserieProductId(entry.product.slug)}
                >
                  <div className="patisserie-pie-disc">
                    <PatisseriePhoto
                      product={entry.product}
                      sizes="(max-width: 47rem) 7rem, 18rem"
                    />
                    {entry.item.available ? null : (
                      <span
                        className="patisserie-photo-badge"
                        aria-hidden="true"
                      >
                        {copy.soldOut}
                      </span>
                    )}
                  </div>
                  <div className="patisserie-pastry-copy">
                    <h3>{entry.product.copy[props.language].title}</h3>
                    {props.language === "ja" ? null : (
                      <span lang="ja">{entry.product.japaneseName}</span>
                    )}
                    <p>{entry.product.copy[props.language].description}</p>
                    {allergens(entry)}
                    <div className="patisserie-price-row">
                      <span className="patisserie-price">
                        {entry.item.price}
                      </span>
                      {control(entry, "outline")}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {drinkGroups.length === 0 ? null : (
        <section
          id="patisserie-drinks"
          className="patisserie-drinks"
          aria-labelledby="patisserie-drinks-heading"
        >
          <div className="patisserie-section-heading">
            <div>
              <span className="patisserie-section-kicker" lang="ja">
                ドリンク
              </span>
              <h2 id="patisserie-drinks-heading">{copy.drinks}</h2>
            </div>
            <span className="patisserie-section-sub">{copy.madeToOrder}</span>
          </div>
          {/* A café board: the coffees and the milk drinks side by side,
              each a ruled list of photograph, name, description and
              price. */}
          <div className="patisserie-drink-board">
            {drinkGroups.map((group) => (
              <div key={group.group} className="patisserie-drink-group">
                <h3>{copy.drinkGroups[group.group]}</h3>
                <ul>
                  {group.drinks.map((entry) => (
                    <li
                      key={entry.product.slug}
                      className="patisserie-drink"
                      data-available={entry.item.available ? "true" : "false"}
                      id={patisserieProductId(entry.product.slug)}
                    >
                      <div className="patisserie-drink-art">
                        <PatisseriePhoto product={entry.product} sizes="6rem" />
                      </div>
                      <div className="patisserie-drink-copy">
                        <h4>{entry.product.copy[props.language].title}</h4>
                        {props.language === "ja" ? null : (
                          <span lang="ja">{entry.product.japaneseName}</span>
                        )}
                        <p>{entry.product.copy[props.language].description}</p>
                        {allergens(entry)}
                      </div>
                      <div className="patisserie-price-row">
                        <span className="patisserie-price">
                          {entry.item.price}
                        </span>
                        {control(entry, "outline")}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function PatisserieAddControl(
  props: Readonly<{
    entry: Entry;
    variant: "outline" | "solid";
    language: PatisserieLanguage;
    onIncrease: React.MouseEventHandler<HTMLButtonElement>;
    onDecrease: React.MouseEventHandler<HTMLButtonElement>;
  }>,
): React.ReactNode {
  const copy = MENU_COPY[props.language];
  const title = props.entry.product.copy[props.language].title;
  const id = patisserieProductId(props.entry.product.slug);
  if (!props.entry.item.available) {
    return <span className="patisserie-sold-out">{copy.soldOut}</span>;
  }
  if (props.entry.item.quantity === 0) {
    return (
      <button
        type="button"
        className={`patisserie-add patisserie-add-${props.variant}`}
        data-item-key={id}
        aria-label={`${copy.add} ${title}`}
        onClick={props.onIncrease}
      >
        {copy.add}
      </button>
    );
  }
  return (
    <div
      className="patisserie-stepper"
      role="group"
      aria-label={`${title} ${copy.quantity}`}
    >
      <button
        type="button"
        data-item-key={id}
        aria-label={`${copy.remove} ${title}`}
        onClick={props.onDecrease}
      >
        −
      </button>
      <output aria-live="polite">{props.entry.item.quantity}</output>
      <button
        type="button"
        data-item-key={id}
        aria-label={`${copy.add} ${title}`}
        disabled={props.entry.item.quantity >= 12}
        onClick={props.onIncrease}
      >
        +
      </button>
    </div>
  );
}

/**
 * A minimalist architectural ink diagram of the pie's layers (puff lid,
 * filling, shortcrust base) paired with the three named layer callouts.
 */
function PieCrossSection(
  props: Readonly<{
    slug: PatisserieSlug;
    inside: string;
    lid: string;
    base: string;
  }>,
): React.ReactNode {
  return (
    <div className="patisserie-cross-section" data-pie-cut={props.slug}>
      <svg
        className="patisserie-cross-section-cut"
        viewBox="0 0 120 46"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          d="M8 15 C22 5, 98 5, 112 15 C104 18, 16 18, 8 15 Z"
          fill="var(--pat-band)"
        />
        <path d="M22 11 C40 8, 80 8, 98 11" strokeOpacity="0.45" />
        <path d="M14 16 L23 40 L97 40 L106 16" />
        <path d="M20 17 L27 36 L93 36 L100 17" strokeOpacity="0.35" />
        <circle cx="44" cy="26" r="2.2" strokeOpacity="0.5" />
        <circle cx="62" cy="24" r="2.8" strokeOpacity="0.5" />
        <circle cx="77" cy="27" r="2.1" strokeOpacity="0.5" />
        <path d="M36 30 Q58 33 84 30" strokeOpacity="0.4" />
      </svg>
      <ul className="patisserie-cross-section-labels">
        <li>{props.lid}</li>
        <li className="patisserie-cross-section-filling">{props.inside}</li>
        <li>{props.base}</li>
      </ul>
    </div>
  );
}

/** A photograph of the item, sized for where it shows. */
function PatisseriePhoto(
  props: Readonly<{
    product: PatisserieProduct;
    sizes: string;
    eager?: boolean;
  }>,
): React.ReactNode {
  const base = `${PHOTO_ROOT}/${props.product.slug}`;
  return (
    <img
      className="patisserie-photo"
      src={`${base}.webp`}
      srcSet={`${base}-320.webp 320w, ${base}.webp 720w`}
      sizes={props.sizes}
      width={720}
      height={540}
      alt={props.product.copy.en.title}
      loading={props.eager === true ? "eager" : "lazy"}
      decoding="async"
    />
  );
}

const PHOTO_ROOT = "/products/patisserie";

/**
 * The small photograph of an item for the cart, the checkout review and the
 * receipt, which show an image beside each line.
 */
export function patisserieThumbnail(slug: PatisserieSlug): string {
  return `${PHOTO_ROOT}/${slug}-320.webp`;
}

/** Bakes are made ahead; drinks are made when the order comes in. */
export function patisserieIsMadeToOrder(slug: PatisserieSlug): boolean {
  return slug.startsWith("drink_");
}
