// The useful lives and the depreciation rates of Japan that a bakery and a
// café needs (Plan 113, phase 1). Each life is a row of the ministry order on
// useful lives (減価償却資産の耐用年数等に関する省令), read at e-Gov on 13
// December 2026 in its text in force from 22 May 2026. The year end of phase
// 2 reads this file; a class that is not here gets its life from a person.
import { Type, type Static } from "typebox";

import { PositiveInteger, StrictObject } from "@kiji-kinetics/contract-schema";

/** The order on useful lives at e-Gov. */
export const JP_USEFUL_LIFE_ORDER_URL =
  "https://laws.e-gov.go.jp/law/340M50000040015";

/**
 * The methods that the law allows for a class of asset that a company got
 * from 1 April 2016 (法人税法施行令 第48条の2). The first one is the method
 * of the law when the company filed no choice (第53条): it is also the one
 * with the larger early deduction.
 */
const depreciationMethodSchema = Type.Union([
  Type.Literal("declining_balance"),
  Type.Literal("straight_line"),
]);

export const jpAssetClassSchema = StrictObject({
  /** A stable code: the table and the class in it. */
  code: Type.String({ pattern: "^[a-z0-9_]+$" }),
  nameEn: Type.String({ minLength: 1 }),
  /** The words of the order: the kind, the structure or use, the detail. */
  nameJa: Type.String({ minLength: 1 }),
  /** 別表第一 or 別表第二 of the order, with the row. */
  table: Type.String({ minLength: 1 }),
  years: PositiveInteger,
  methods: Type.Array(depreciationMethodSchema, { minItems: 1 }),
});
type JpAssetClass = Static<typeof jpAssetClassSchema>;

const EQUIPMENT = ["declining_balance", "straight_line"] as const;
const FIXTURE = ["straight_line"] as const;

function assetClass(
  code: string,
  nameEn: string,
  nameJa: string,
  table: string,
  years: number,
  methods: readonly ("declining_balance" | "straight_line")[],
): JpAssetClass {
  return { code, nameEn, nameJa, table, years, methods: [...methods] };
}

/**
 * The classes of a bakery and a café. The order sorts "machinery and
 * equipment" (別表第二) by the trade that uses it, and "tools and fixtures"
 * and "equipment attached to a building" (別表第一) by the thing. Equipment
 * attached to a building is straight-line only. A person confirms the class
 * of each asset: the table gives the life of a class, not the class of a
 * thing.
 */
export const JP_ASSET_CLASSES: readonly JpAssetClass[] = [
  assetClass(
    "machinery_food_production",
    "Machines of food production (the bakery)",
    "機械及び装置 食料品製造業用設備",
    "別表第二 1",
    10,
    EQUIPMENT,
  ),
  assetClass(
    "machinery_food_retail",
    "Machines of a food shop",
    "機械及び装置 飲食料品小売業用設備",
    "別表第二 44",
    9,
    EQUIPMENT,
  ),
  assetClass(
    "machinery_restaurant",
    "Machines of a café or restaurant",
    "機械及び装置 飲食店業用設備",
    "別表第二 48",
    8,
    EQUIPMENT,
  ),
  assetClass(
    "fixture_electrical",
    "Electrical work and lighting",
    "建物附属設備 電気設備（照明設備を含む。） その他のもの",
    "別表第一",
    15,
    FIXTURE,
  ),
  assetClass(
    "fixture_plumbing_gas",
    "Water, drain, sanitary and gas work",
    "建物附属設備 給排水又は衛生設備及びガス設備",
    "別表第一",
    15,
    FIXTURE,
  ),
  assetClass(
    "fixture_air_small",
    "Air conditioning, chiller of 22 kW or less",
    "建物附属設備 冷房、暖房、通風又はボイラー設備 冷暖房設備（冷凍機の出力が二十二キロワット以下のもの）",
    "別表第一",
    13,
    FIXTURE,
  ),
  assetClass(
    "fixture_air_other",
    "Other air conditioning, ventilation or boiler work",
    "建物附属設備 冷房、暖房、通風又はボイラー設備 その他のもの",
    "別表第一",
    15,
    FIXTURE,
  ),
  assetClass(
    "fixture_shop_simple",
    "Simple shop fittings",
    "建物附属設備 店用簡易装備",
    "別表第一",
    3,
    FIXTURE,
  ),
  assetClass(
    "fixture_partition_simple",
    "Movable partitions, simple",
    "建物附属設備 可動間仕切り 簡易なもの",
    "別表第一",
    3,
    FIXTURE,
  ),
  assetClass(
    "fixture_partition_other",
    "Movable partitions, other",
    "建物附属設備 可動間仕切り その他のもの",
    "別表第一",
    15,
    FIXTURE,
  ),
  assetClass(
    "fixture_other_metal",
    "Other attached equipment, mainly metal",
    "建物附属設備 前掲のもの以外のもの及び前掲の区分によらないもの 主として金属製のもの",
    "別表第一",
    18,
    FIXTURE,
  ),
  assetClass(
    "fixture_other",
    "Other attached equipment",
    "建物附属設備 前掲のもの以外のもの及び前掲の区分によらないもの その他のもの",
    "別表第一",
    10,
    FIXTURE,
  ),
  assetClass(
    "tool_showcase_cooled",
    "Showcases with a freezer or a cooler",
    "器具及び備品 1 陳列だな及び陳列ケース 冷凍機付又は冷蔵機付のもの",
    "別表第一",
    6,
    EQUIPMENT,
  ),
  assetClass(
    "tool_showcase_other",
    "Other shelves and showcases",
    "器具及び備品 1 陳列だな及び陳列ケース その他のもの",
    "別表第一",
    8,
    EQUIPMENT,
  ),
  assetClass(
    "tool_furniture_guest",
    "Tables and chairs for guests",
    "器具及び備品 1 その他の家具 接客業用のもの",
    "別表第一",
    5,
    EQUIPMENT,
  ),
  assetClass(
    "tool_furniture_metal",
    "Other furniture, mainly metal",
    "器具及び備品 1 その他の家具 その他のもの 主として金属製のもの",
    "別表第一",
    15,
    EQUIPMENT,
  ),
  assetClass(
    "tool_furniture_other",
    "Other furniture",
    "器具及び備品 1 その他の家具 その他のもの その他のもの",
    "別表第一",
    8,
    EQUIPMENT,
  ),
  assetClass(
    "tool_air_conditioner",
    "Room air conditioners and heaters",
    "器具及び備品 1 冷房用又は暖房用機器",
    "別表第一",
    6,
    EQUIPMENT,
  ),
  assetClass(
    "tool_fridge_gas",
    "Fridges, washers and like electric or gas appliances",
    "器具及び備品 1 電気冷蔵庫、電気洗濯機その他これらに類する電気又はガス機器",
    "別表第一",
    6,
    EQUIPMENT,
  ),
  assetClass(
    "tool_tableware_fragile",
    "Tableware and kitchenware of china or glass",
    "器具及び備品 1 食事又はちゆう房用品 陶磁器製又はガラス製のもの",
    "別表第一",
    2,
    EQUIPMENT,
  ),
  assetClass(
    "tool_tableware_other",
    "Other tableware and kitchenware",
    "器具及び備品 1 食事又はちゆう房用品 その他のもの",
    "別表第一",
    5,
    EQUIPMENT,
  ),
  assetClass(
    "tool_computer",
    "Personal computers",
    "器具及び備品 2 電子計算機 パーソナルコンピュータ（サーバー用のものを除く。）",
    "別表第一",
    4,
    EQUIPMENT,
  ),
  assetClass(
    "tool_register",
    "Tills, copiers and time recorders",
    "器具及び備品 2 複写機、計算機（電子計算機を除く。）、金銭登録機、タイムレコーダーその他これらに類するもの",
    "別表第一",
    5,
    EQUIPMENT,
  ),
  assetClass(
    "tool_sign",
    "Signs and neon signs",
    "器具及び備品 5 看板及び広告器具 看板、ネオンサイン及び気球",
    "別表第一",
    3,
    EQUIPMENT,
  ),
];

export const jpDepreciationRateSchema = StrictObject({
  years: PositiveInteger,
  /** 別表第八: the straight-line rate. */
  straightLine: Type.Number(),
  /** 別表第十: the 200% declining-balance rate of an asset from 1 April 2012. */
  decliningBalance: Type.Number(),
  /** 別表第十: 改定償却率 and 保証率; a life of 2 years has none. */
  revisedRate: Type.Union([Type.Number(), Type.Null()]),
  guaranteeRate: Type.Union([Type.Number(), Type.Null()]),
});
type JpDepreciationRate = Static<typeof jpDepreciationRateSchema>;

// Each row: the life in years, 別表第八, then the three numbers of 別表第十.
// A script wrote the rows from the text of the order at e-Gov.
const RATE_ROWS: readonly (readonly [
  number,
  number,
  number,
  number | null,
  number | null,
])[] = [
  [2, 0.5, 1.0, null, null],
  [3, 0.334, 0.667, 1.0, 0.11089],
  [4, 0.25, 0.5, 1.0, 0.12499],
  [5, 0.2, 0.4, 0.5, 0.108],
  [6, 0.167, 0.333, 0.334, 0.09911],
  [7, 0.143, 0.286, 0.334, 0.0868],
  [8, 0.125, 0.25, 0.334, 0.07909],
  [9, 0.112, 0.222, 0.25, 0.07126],
  [10, 0.1, 0.2, 0.25, 0.06552],
  [11, 0.091, 0.182, 0.2, 0.05992],
  [12, 0.084, 0.167, 0.2, 0.05566],
  [13, 0.077, 0.154, 0.167, 0.0518],
  [14, 0.072, 0.143, 0.167, 0.04854],
  [15, 0.067, 0.133, 0.143, 0.04565],
  [16, 0.063, 0.125, 0.143, 0.04294],
  [17, 0.059, 0.118, 0.125, 0.04038],
  [18, 0.056, 0.111, 0.112, 0.03884],
  [19, 0.053, 0.105, 0.112, 0.03693],
  [20, 0.05, 0.1, 0.112, 0.03486],
  [21, 0.048, 0.095, 0.1, 0.03335],
  [22, 0.046, 0.091, 0.1, 0.03182],
  [23, 0.044, 0.087, 0.091, 0.03052],
  [24, 0.042, 0.083, 0.084, 0.02969],
  [25, 0.04, 0.08, 0.084, 0.02841],
  [26, 0.039, 0.077, 0.084, 0.02716],
  [27, 0.038, 0.074, 0.077, 0.02624],
  [28, 0.036, 0.071, 0.072, 0.02568],
  [29, 0.035, 0.069, 0.072, 0.02463],
  [30, 0.034, 0.067, 0.072, 0.02366],
  [31, 0.033, 0.065, 0.067, 0.02286],
  [32, 0.032, 0.063, 0.067, 0.02216],
  [33, 0.031, 0.061, 0.063, 0.02161],
  [34, 0.03, 0.059, 0.063, 0.02097],
  [35, 0.029, 0.057, 0.059, 0.02051],
  [36, 0.028, 0.056, 0.059, 0.01974],
  [37, 0.028, 0.054, 0.056, 0.0195],
  [38, 0.027, 0.053, 0.056, 0.01882],
  [39, 0.026, 0.051, 0.053, 0.0186],
  [40, 0.025, 0.05, 0.053, 0.01791],
  [41, 0.025, 0.049, 0.05, 0.01741],
  [42, 0.024, 0.048, 0.05, 0.01694],
  [43, 0.024, 0.047, 0.048, 0.01664],
  [44, 0.023, 0.045, 0.046, 0.01664],
  [45, 0.023, 0.044, 0.046, 0.01634],
  [46, 0.022, 0.043, 0.044, 0.01601],
  [47, 0.022, 0.043, 0.044, 0.01532],
  [48, 0.021, 0.042, 0.044, 0.01499],
  [49, 0.021, 0.041, 0.042, 0.01475],
  [50, 0.02, 0.04, 0.042, 0.0144],
];

/** The rates of each life from 2 to 50 years. */
export const JP_DEPRECIATION_RATES: readonly JpDepreciationRate[] =
  RATE_ROWS.map(
    ([years, straightLine, decliningBalance, revisedRate, guaranteeRate]) => ({
      years,
      straightLine,
      decliningBalance,
      revisedRate,
      guaranteeRate,
    }),
  );
