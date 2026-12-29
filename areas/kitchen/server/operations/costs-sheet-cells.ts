import {
  FORECAST_CAPEX_MINOR_CELL_KEY,
  FORECAST_DEMAND_CURVE_CELL_KEY,
  FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
  FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
  FORECAST_OPENING_CASH_CELL_KEY,
  FORECAST_SUPPLIER_TERMS_CELL_KEY,
  OVERHEAD_LABOR_CELL_KEY,
  OVERHEAD_RENT_CELL_KEY,
  SCENARIO_BAKE_WASTE_CELL_KEY,
  SCENARIO_BULK_TIERS_CELL_KEY,
  SCENARIO_CHANNEL_FEE_CELL_KEY,
  SCENARIO_INCLUDED_TAX_CELL_KEY,
  SCENARIO_LOT_COST_BASIS_CELL_KEY,
  SCENARIO_PREP_REJECT_CELL_KEY,
  SCENARIO_PRESET_CELL_KEY,
  parseRecipeInputCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";
import type { Words } from "@kiji-kinetics/operations/operation";

/**
 * The name of a cell of the Costs & margins draft, as a person reads it on the
 * page (KIT-04). A card shows this name. The key of the cell is for the agent
 * and for the sheet, and a person does not know it.
 *
 * The label holds words of Pantry only. The name of a product, an item or a
 * recipe is text of a person: it is the subject, which a card shows with the
 * value and never in a label (a card in a Slack thread shows its labels).
 */

/** The names of the records that a cell belongs to, from the shop of now. */
export type SheetRecordNames = Readonly<{
  product: (productId: string) => string;
  item: (inventoryItemId: string) => string;
  recipe: (recipeId: string) => string;
}>;

/** `subject`: the record of the cell by its name. Null: a cell of the shop. */
export type SheetCellName = Readonly<{ label: Words; subject: string | null }>;

const SHOP_CELLS: Readonly<Record<string, Words>> = {
  [OVERHEAD_LABOR_CELL_KEY]: { en: "Daily labor cost", ja: "1日の人件費" },
  [OVERHEAD_RENT_CELL_KEY]: { en: "Daily rent cost", ja: "1日の家賃" },
  [SCENARIO_PRESET_CELL_KEY]: { en: "Scenario", ja: "シナリオ" },
  [SCENARIO_BAKE_WASTE_CELL_KEY]: {
    en: "Default shelf spoilage percent",
    ja: "店頭の標準廃棄率 (%)",
  },
  [SCENARIO_PREP_REJECT_CELL_KEY]: {
    en: "Prep reject percent",
    ja: "調理の不良率 (%)",
  },
  [SCENARIO_CHANNEL_FEE_CELL_KEY]: {
    en: "Payment channel fee",
    ja: "決済手数料率",
  },
  [SCENARIO_INCLUDED_TAX_CELL_KEY]: {
    en: "Included consumption tax",
    ja: "内税の消費税率",
  },
  [SCENARIO_BULK_TIERS_CELL_KEY]: { en: "Bulk prices", ja: "まとめ買い価格" },
  [SCENARIO_LOT_COST_BASIS_CELL_KEY]: {
    en: "Lot cost basis",
    ja: "ロット原価の基準",
  },
  [FORECAST_OPENING_CASH_CELL_KEY]: { en: "Opening cash", ja: "期首の資金" },
  [FORECAST_DEMAND_CURVE_CELL_KEY]: {
    en: "12-week demand curve",
    ja: "12週間の需要カーブ",
  },
  [FORECAST_SUPPLIER_TERMS_CELL_KEY]: {
    en: "Supplier payment terms",
    ja: "仕入れ先への支払条件",
  },
  [FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY]: {
    en: "Extra shift demand threshold percent",
    ja: "追加シフトになる需要のしきい値 (%)",
  },
  [FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY]: {
    en: "Extra shift cost a week",
    ja: "追加シフトの週額",
  },
  [FORECAST_CAPEX_MINOR_CELL_KEY]: {
    en: "Week 1 equipment capex",
    ja: "第1週の設備投資",
  },
};

const DAYS: readonly Words[] = [
  { en: "Monday", ja: "月曜" },
  { en: "Tuesday", ja: "火曜" },
  { en: "Wednesday", ja: "水曜" },
  { en: "Thursday", ja: "木曜" },
  { en: "Friday", ja: "金曜" },
  { en: "Saturday", ja: "土曜" },
  { en: "Sunday", ja: "日曜" },
];

/** What a cell of a product holds. */
const PRODUCT_CELLS: Readonly<Record<string, Words>> = {
  daily: { en: "Daily units", ja: "1日の個数" },
  spoil: { en: "Spoilage percent", ja: "廃棄率" },
  price: { en: "Offer price", ja: "価格" },
  cogs: { en: "Unit COGS", ja: "1個の原価" },
  waste: { en: "Unit waste", ja: "1個のロス" },
  sensitivity: { en: "Price sensitivity", ja: "値上げで売上が落ちる度合い" },
};

/** What a cell of a stock item or of a lot holds. */
const SUPPLY_CELLS: Readonly<Record<string, Words>> = {
  packQuantity: { en: "Pack quantity", ja: "1パックの量" },
  packUnit: { en: "Pack unit", ja: "パックの単位" },
  packPriceMajor: { en: "Pack price", ja: "仕入れ価格" },
  bulkMin7dQuantity: { en: "7-day bulk minimum", ja: "まとめ買いの7日最小量" },
  bulkPackQuantity: { en: "Bulk pack quantity", ja: "まとめ買いの量" },
  bulkPackPriceMajor: { en: "Bulk pack price", ja: "まとめ買いの価格" },
  invoiceReference: { en: "Invoice reference", ja: "請求書番号" },
  invoiceTotalMajor: { en: "Invoice total", ja: "請求額" },
};

/** A key that the sheet does not name stays as it is. */
function unnamed(cellKey: string): SheetCellName {
  return { label: { en: cellKey, ja: cellKey }, subject: null };
}

/** The name of one cell. */
export function sheetCellName(
  cellKey: string,
  names: SheetRecordNames,
): SheetCellName {
  const shop = SHOP_CELLS[cellKey];
  if (shop !== undefined) return { label: shop, subject: null };
  const week = /^forecast:week_idx:(\d{1,2})$/u.exec(cellKey);
  if (week !== null) {
    const number = String(Number(week[1]) + 1);
    return {
      label: { en: `Week ${number} demand`, ja: `第${number}週の需要` },
      subject: null,
    };
  }
  const recipe = parseRecipeInputCellKey(cellKey);
  if (recipe !== null)
    return {
      label: { en: "Quantity in one batch", ja: "1バッチの量" },
      subject: `${names.recipe(recipe.recipeId)}: ${names.item(recipe.itemId)}`,
    };
  const part = /^(product|supply|lot):(.+):([A-Za-z0-9]+)$/u.exec(cellKey);
  if (part === null) return unnamed(cellKey);
  const [, kind, id = "", field = ""] = part;
  if (kind === "product") {
    const day = /^(.+):day$/u.exec(id);
    const weekday = day === null ? undefined : DAYS[Number(field)];
    if (day !== null)
      return weekday === undefined
        ? unnamed(cellKey)
        : {
            label: {
              en: `${weekday.en} units`,
              ja: `${weekday.ja}の個数`,
            },
            subject: names.product(day[1] ?? ""),
          };
    const formula = /^(.+):fx$/u.exec(id);
    if (formula !== null)
      return {
        label: { en: `Formula for ${field}`, ja: `数式 (${field})` },
        subject: names.product(formula[1] ?? ""),
      };
    const what = PRODUCT_CELLS[field];
    return what === undefined
      ? unnamed(cellKey)
      : { label: what, subject: names.product(id) };
  }
  const what = SUPPLY_CELLS[field];
  if (what === undefined) return unnamed(cellKey);
  // A lot has no name of its own on the page: the card names it by its id.
  return { label: what, subject: kind === "supply" ? names.item(id) : id };
}
