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
  SCENARIO_PREP_REJECT_CELL_KEY,
  forecastWeekIndexCellKey,
  isCostsSheetCellEntry,
  isCostsSheetCellKey,
  productCogsCellKey,
  productDayCellKey,
  productPriceCellKey,
  productSpoilCellKey,
  productWasteCellKey,
  supplyFieldCellKey,
  type CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  calculateBakery12WeekForecast,
  calculateBakeryCostsAndMargins,
  convertCostQuantity,
  currencyMinorDigits,
  defaultCostAssumptions,
  normalizeCostForecastPlan,
  type CostForecastPlan,
  type CostScenarioAssumptions,
  type CostUnit,
  type CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";

export const COSTS_GOOGLE_SHEET_TABS = [
  "Income_Statement",
  "Assumptions",
  "Menu",
  "Weekly",
  "Supplies",
  "BOM",
  "Forecast_12w",
] as const;

export type CostsGoogleSheetTab = (typeof COSTS_GOOGLE_SHEET_TABS)[number];

type SheetCellValue = string | number | boolean;

type CostsGoogleSheetTabData = Readonly<{
  title: CostsGoogleSheetTab;
  rows: readonly (readonly SheetCellValue[])[];
  frozenRows: number;
  frozenCols: number;
}>;

export type CostsGoogleSheetWorkbook = Readonly<{
  title: string;
  currency: string;
  minorDigits: number;
  currencyFormat: string;
  tabs: readonly CostsGoogleSheetTabData[];
  counts: Readonly<{
    products: number;
    categories: number;
    supplies: number;
    bomLines: number;
  }>;
}>;

/**
 * The draft cells that a pull changes. Each change is a valid cell entry of
 * the shared sheet: a number, a unit, a curve or terms name, or "default".
 * A pull carries no free text of the Sheet into the draft.
 */
type CostsGoogleSheetPullResult = Readonly<{
  changes: readonly CostsSheetCellChange[];
  /** Rows and cells of the Sheet that the pull did not take. */
  skippedCount: number;
}>;

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  JPY: "¥",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AUD: "A$",
  CAD: "C$",
  SGD: "S$",
};

const WEEK_COLS = [
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
] as const;
const DAY_COLS = ["C", "D", "E", "F", "G", "H", "I"] as const;

/**
 * The text of a record, such as a name or an id. Google Sheets reads a text
 * that starts with "=", "+", "-" or "@" as a formula, so such a text gets a
 * leading apostrophe and stays text. A pull reads it back without the mark.
 */
function textCell(value: string): string {
  return /^[=+\-@]/u.test(value) ? `'${value}` : value;
}

function costsSheetCurrencyFormat(currency: string): string {
  const code = currency.toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code] ?? `${code} `;
  return currencyMinorDigits(code) === 0
    ? `${symbol}#,##0`
    : `${symbol}#,##0.00`;
}

function toMajor(minor: number, digits: number): number {
  const scale = 10 ** digits;
  return digits === 0 ? Math.round(minor) : Math.round(minor) / scale;
}

function toMinor(major: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.max(0, Math.round(major * scale));
}

export function buildCostsGoogleSheetWorkbook(
  input: Readonly<{
    overview: CostsOverview;
    title?: string;
    assumptions?: Partial<CostScenarioAssumptions>;
    dailyLaborMinor?: number;
    dailyRentMinor?: number;
    forecastPlan?: Partial<CostForecastPlan>;
  }>,
): CostsGoogleSheetWorkbook {
  const { overview } = input;
  const currency = overview.currency.toUpperCase();
  const digits = currencyMinorDigits(currency);
  const currencyFormat = costsSheetCurrencyFormat(currency);
  const defaults = defaultCostAssumptions(overview);
  const assumptions: CostScenarioAssumptions = {
    ...defaults,
    ...input.assumptions,
  };
  const dailyLaborMinor =
    input.dailyLaborMinor ?? overview.costPlan.dailyLaborMinor;
  const dailyRentMinor =
    input.dailyRentMinor ?? overview.costPlan.dailyRentMinor;
  const forecastPlan = normalizeCostForecastPlan(
    { ...overview.costPlan.forecast, ...input.forecastPlan },
    currency,
  );

  const calc = calculateBakeryCostsAndMargins({
    overview,
    demandMode: "weekly",
    dailyLaborMinor,
    dailyRentMinor,
    assumptions,
  });
  const forecast = calculateBakery12WeekForecast({
    overview,
    forecastPlan,
    dailyLaborMinor,
    dailyRentMinor,
    assumptions,
  });

  const savedPlanByProductId = new Map(
    overview.costPlan.products.map((entry) => [entry.productId, entry]),
  );

  const products = calc.products;
  const supplies = calc.supplies;

  const formatCategory = (raw: string): string => {
    const clean = raw.trim();
    if (clean.length === 0) return "Other";
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  };
  const categories = [
    ...new Set(products.map((prod) => formatCategory(prod.productType))),
  ].sort((a, b) => a.localeCompare(b));
  const cCount = categories.length;

  const bomEntries: Array<
    Readonly<{
      productId: string;
      productTitle: string;
      fulfillmentKind: "stocked" | "prepared";
      supplyId: string;
      supplyName: string;
      category: string;
      source: "recipe" | "direct_packaging";
      qtyPerBatch: number;
      unit: CostUnit;
      batchYield: number;
      qtyPerUnitBase: number;
    }>
  > = [];

  for (const prod of products) {
    for (const line of prod.bomLines) {
      const qtyPerUnitBase =
        convertCostQuantity(line.quantityPerUnit, line.unit, line.baseUnit) ??
        0;
      bomEntries.push({
        productId: prod.productId,
        productTitle: prod.productTitle,
        fulfillmentKind: prod.fulfillmentKind,
        supplyId: line.inventoryItemId,
        supplyName: line.name,
        category: line.category,
        source: line.source,
        qtyPerBatch: round6(line.quantityPerBatch),
        unit: line.unit,
        batchYield: prod.batchYield,
        qtyPerUnitBase: round6(qtyPerUnitBase),
      });
    }
  }

  const pCount = products.length;
  const sCount = supplies.length;
  const bCount = bomEntries.length;

  const mStart = 5;
  const mEnd = Math.max(mStart, mStart + pCount - 1);
  const mTot = mStart + pCount;

  const wStart = 5;
  const wEnd = Math.max(wStart, wStart + pCount - 1);
  const wTot = wStart + pCount;

  const sStart = 5;
  const sEnd = Math.max(sStart, sStart + sCount - 1);
  const sTot = sStart + sCount;

  const bStart = 5;
  const bEnd = Math.max(bStart, bStart + bCount - 1);

  // 1. Assumptions & Executive KPI Summary
  const assumptionsRows: SheetCellValue[][] = [
    [
      textCell(input.title ?? "Kiji Pantry — Financial Projections"),
      "",
      "",
      "",
      "",
      "",
    ],
    [
      "Live financial model synced with Kiji Pantry (Kitchen › Costs & margins). Edit blue input cells; formulas update automatically.",
      "",
      "",
      "",
      "",
      "",
    ],
    ["", "", "", "", "", ""],
    [
      "OPERATING & MARGIN ASSUMPTIONS",
      "Value",
      "Unit / Notes",
      "",
      "EXECUTIVE KPI SUMMARY (LIVE)",
      "Value",
    ],
    [
      "Currency",
      currency,
      "ISO 4217 currency code",
      "",
      "Active SKUs",
      pCount > 0 ? `=COUNTA(Menu!A${mStart}:A${mEnd})` : 0,
    ],
    [
      "Daily Labor Overhead",
      toMajor(dailyLaborMinor, digits),
      "Fixed daily payroll",
      "",
      "Planned Units / Day",
      `=Menu!E${mTot}`,
    ],
    [
      "Daily Rent Overhead",
      toMajor(dailyRentMinor, digits),
      "Fixed daily rent (accrual)",
      "",
      "Daily Gross Revenue",
      `=Menu!R${mTot}`,
    ],
    [
      "Operating Days / Month",
      assumptions.operatingDaysPerMonth,
      "Operating days per month (default 26)",
      "",
      "Daily Variable Costs",
      `=Menu!R${mTot}-Menu!S${mTot}`,
    ],
    [
      "Default Shelf Spoilage %",
      round4(assumptions.bakeShelfWastePct / 100),
      "Stocked bakes only",
      "",
      "Daily Net Contribution",
      `=Menu!S${mTot}`,
    ],
    [
      "Prep Reject Loss %",
      round4(assumptions.prepRejectPct / 100),
      "Kitchen prep reject rate",
      "",
      "Blended Net Margin %",
      "=IFERROR(F9/F7,0)",
    ],
    [
      "Payment / Channel Fee %",
      round4(assumptions.channelFeeBps / 10_000),
      "POS & card processing fee",
      "",
      "Daily Fixed Overhead",
      "=B6+B7",
    ],
    [
      "Included Consumption Tax %",
      round4(assumptions.includedTaxBps / 10_000),
      "Tax included in menu prices",
      "",
      "Daily Operating Profit",
      "=F9-F11",
    ],
    [
      "Apply 7-Day Bulk Tiers",
      assumptions.applyBulkTiers,
      "TRUE unlocks 7d bulk pack pricing",
      "",
      "Operating Margin %",
      "=IFERROR(F12/F7,0)",
    ],
    [
      "",
      "",
      "",
      "",
      "Break-Even Units / Day",
      '=IF(F11=0,0,IF(AND(F6>0,F9>0),CEILING(F11/(F9/F6),1),"N/A"))',
    ],
    [
      "12-WEEK CASH FORECAST LEVERS",
      "Value",
      "Unit / Notes",
      "",
      "Monthly Gross Revenue",
      "=F7*B8",
    ],
    [
      "Opening Bank Cash",
      toMajor(forecastPlan.openingCashMinor, digits),
      "Cash balance before W1",
      "",
      "Monthly Operating Profit",
      "=F12*B8",
    ],
    [
      "Demand Curve",
      forecastPlan.demandCurve,
      "steady / seasonal_holiday / growth_ramp / winter_dip / custom",
      "",
      "Weekly Bulk Tier Savings",
      sCount > 0 ? `=Supplies!S${sTot}` : 0,
    ],
    [
      "Supplier Payment Terms",
      forecastPlan.supplierTerms,
      "cod / net_15 / net_30",
      "",
      "Unlocked Bulk Tiers",
      sCount > 0 ? `=COUNTIF(Supplies!P${sStart}:P${sEnd},"UNLOCKED")` : 0,
    ],
    [
      "Extra Shift Threshold %",
      round4(forecastPlan.extraShiftThresholdPct / 100),
      "Adds extra shift when demand >= threshold",
      "",
      "12w Total Net Revenue",
      "=Forecast_12w!N9",
    ],
    [
      "Extra Shift Weekly Labor",
      toMajor(forecastPlan.extraShiftWeeklyMinor, digits),
      "Added weekly payroll in peak weeks",
      "",
      "12w Total Operating Income",
      "=Forecast_12w!N21",
    ],
    [
      "W1 Equipment Capex",
      toMajor(forecastPlan.capexMinor, digits),
      "One-time W1 equipment outflow",
      "",
      "12w Lowest Bank Cash",
      "=MIN(Forecast_12w!B32:M32)",
    ],
    [
      "Open Supplier Payables",
      toMajor(forecast.summary.openPayablesIncludedMinor, digits),
      "Existing unpaid supplier bills",
      "",
      "12w Ending Bank Cash",
      "=Forecast_12w!M32",
    ],
  ];

  // 1. Income Statement & Breakdowns (Executive Financial Statement)
  const catStart = 34;
  const catEnd = Math.max(catStart, catStart + cCount - 1);
  const catTot = catStart + cCount;

  const incomeStatementRows: SheetCellValue[][] = [
    [
      textCell(
        `${input.title ?? "Kiji Pantry — Financial Projections"} · Income Statement`,
      ),
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    [
      "Traditional P&L, category gross-margin breakdown, cost structure, and 12-week cash bridge. All values flow live from Assumptions, Menu, Weekly, Supplies, and Forecast_12w.",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    ["", "", "", "", "", "", ""],
    [
      "INCOME STATEMENT (P&L)",
      "Daily",
      "Weekly (7d)",
      "Monthly (26d)",
      "12-Week Forecast",
      "Annualized (12 mo)",
      "% of Net Rev",
    ],
    ["REVENUE", "", "", "", "", "", ""],
    [
      "  Gross Sales (Tax-Inclusive)",
      `=Menu!R${mTot}`,
      `=Weekly!M${wTot}`,
      "=B6*Assumptions!$B$8",
      "=Forecast_12w!N7",
      "=D6*12",
      "=IFERROR(B6/$B$8,0)",
    ],
    [
      "  Less: Consumption Tax Collected",
      `=Menu!AB${mTot}`,
      "=B7*7",
      "=B7*Assumptions!$B$8",
      "=Forecast_12w!N8",
      "=D7*12",
      "=IFERROR(B7/$B$8,0)",
    ],
    [
      "Net Revenue (Ex-Tax)",
      "=B6-B7",
      "=C6-C7",
      "=D6-D7",
      "=E6-E7",
      "=F6-F7",
      "=IFERROR(B8/$B$8,0)",
    ],
    ["COST OF GOODS SOLD (COGS)", "", "", "", "", "", ""],
    [
      "  Direct Ingredients (Sold Units)",
      `=Menu!Y${mTot}`,
      "=B10*7",
      "=B10*Assumptions!$B$8",
      "=Forecast_12w!N10",
      "=D10*12",
      "=IFERROR(B10/$B$8,0)",
    ],
    [
      "  Direct Packaging (Sold Units)",
      `=Menu!Z${mTot}`,
      "=B11*7",
      "=B11*Assumptions!$B$8",
      "=Forecast_12w!N11",
      "=D11*12",
      "=IFERROR(B11/$B$8,0)",
    ],
    [
      "  Spoilage & Whole-Batch Surplus",
      `=Menu!AA${mTot}`,
      "=B12*7",
      "=B12*Assumptions!$B$8",
      "=Forecast_12w!N12",
      "=D12*12",
      "=IFERROR(B12/$B$8,0)",
    ],
    [
      "Total Cost of Goods Sold (COGS)",
      "=SUM(B10:B12)",
      "=SUM(C10:C12)",
      "=SUM(D10:D12)",
      "=SUM(E10:E12)",
      "=SUM(F10:F12)",
      "=IFERROR(B13/$B$8,0)",
    ],
    [
      "Gross Profit",
      "=B8-B13",
      "=C8-C13",
      "=D8-D13",
      "=E8-E13",
      "=F8-F13",
      "=IFERROR(B14/$B$8,0)",
    ],
    [
      "  Gross Margin %",
      "=IFERROR(B14/B8,0)",
      "=IFERROR(C14/C8,0)",
      "=IFERROR(D14/D8,0)",
      "=IFERROR(E14/E8,0)",
      "=IFERROR(F14/F8,0)",
      "",
    ],
    ["OPERATING EXPENSES (OPEX)", "", "", "", "", "", ""],
    [
      "  Payment & Channel Fees (POS / Card)",
      `=Menu!AC${mTot}`,
      "=B17*7",
      "=B17*Assumptions!$B$8",
      "=Forecast_12w!N16",
      "=D17*12",
      "=IFERROR(B17/$B$8,0)",
    ],
    [
      "  Store & Kitchen Payroll (Base Labor)",
      "=Assumptions!$B$6",
      "=B18*7",
      "=B18*Assumptions!$B$8",
      "=Forecast_12w!N17",
      "=D18*12",
      "=IFERROR(B18/$B$8,0)",
    ],
    [
      "  Peak Extra-Shift Payroll",
      0,
      0,
      0,
      "=Forecast_12w!N18",
      "=E19*(52/12)",
      "=IFERROR(E19/$E$8,0)",
    ],
    [
      "  Store Rent & Occupancy",
      "=Assumptions!$B$7",
      "=B20*7",
      "=B20*Assumptions!$B$8",
      "=Forecast_12w!N19",
      "=D20*12",
      "=IFERROR(B20/$B$8,0)",
    ],
    [
      "Total Operating Expenses (OpEx)",
      "=SUM(B17:B20)",
      "=SUM(C17:C20)",
      "=SUM(D17:D20)",
      "=SUM(E17:E20)",
      "=SUM(F17:F20)",
      "=IFERROR(B21/$B$8,0)",
    ],
    [
      "Operating Income (EBIT / EBITDA)",
      "=B14-B21",
      "=C14-C21",
      "=D14-D21",
      "=E14-E21",
      "=F14-F21",
      "=IFERROR(B22/$B$8,0)",
    ],
    [
      "  Operating Margin %",
      "=IFERROR(B22/B8,0)",
      "=IFERROR(C22/C8,0)",
      "=IFERROR(D22/D8,0)",
      "=IFERROR(E22/E8,0)",
      "=IFERROR(F22/F8,0)",
      "",
    ],
    ["", "", "", "", "", "", ""],
    ["UNIT ECONOMICS & BREAK-EVEN (MEMO)", "", "", "", "", "", ""],
    [
      "  Planned Units Sold",
      `=Menu!E${mTot}`,
      `=Weekly!J${wTot}`,
      "=B26*Assumptions!$B$8",
      "=Forecast_12w!N6",
      "=D26*12",
      "",
    ],
    [
      "  Average Net Selling Price / Unit",
      "=IFERROR(B8/B26,0)",
      "=IFERROR(C8/C26,0)",
      "=IFERROR(D8/D26,0)",
      "=IFERROR(E8/E26,0)",
      "=IFERROR(F8/F26,0)",
      "",
    ],
    [
      "  Average Total COGS / Unit",
      "=IFERROR(B13/B26,0)",
      "=IFERROR(C13/C26,0)",
      "=IFERROR(D13/D26,0)",
      "=IFERROR(E13/E26,0)",
      "=IFERROR(F13/F26,0)",
      "",
    ],
    [
      "  Contribution / Unit (After Card Fee)",
      "=IFERROR((B14-B17)/B26,0)",
      "=IFERROR((C14-C17)/C26,0)",
      "=IFERROR((D14-D17)/D26,0)",
      "=IFERROR((E14-E17)/E26,0)",
      "=IFERROR((F14-F17)/F26,0)",
      "",
    ],
    [
      "  Break-Even Volume (Units)",
      '=IF(B18+B20=0,0,IF(B29>0,CEILING((B18+B20)/B29,1),"N/A"))',
      '=IF(ISNUMBER(B30),B30*7,"N/A")',
      '=IF(ISNUMBER(B30),B30*Assumptions!$B$8,"N/A")',
      '=IF(ISNUMBER(B30),B30*84,"N/A")',
      '=IF(ISNUMBER(B30),D30*12,"N/A")',
      "",
    ],
    [
      "  Bulk Tier Savings (Included in COGS)",
      "=IFERROR(C31/7,0)",
      sCount > 0 ? `=Supplies!S${sTot}` : 0,
      "=B31*Assumptions!$B$8",
      "=C31*12",
      "=D31*12",
      "=IFERROR(B31/$B$8,0)",
    ],
    ["", "", "", "", "", "", ""],
    // Row 33: Breakdown by Product Category
    [
      "GROSS PROFIT BY CATEGORY (DAILY)",
      "SKUs",
      "Units / Day",
      "Net Revenue",
      "Total COGS",
      "Gross Profit",
      "Gross Margin %",
    ],
  ];

  for (let i = 0; i < cCount; i += 1) {
    const cat = categories[i]!;
    const r = catStart + i;
    incomeStatementRows.push([
      textCell(cat),
      pCount > 0 ? `=COUNTIF(Menu!$T$${mStart}:$T$${mEnd},A${r})` : 0,
      pCount > 0
        ? `=SUMIFS(Menu!$E$${mStart}:$E$${mEnd},Menu!$T$${mStart}:$T$${mEnd},A${r})`
        : 0,
      pCount > 0
        ? `=SUMIFS(Menu!$R$${mStart}:$R$${mEnd},Menu!$T$${mStart}:$T$${mEnd},A${r})-SUMIFS(Menu!$AB$${mStart}:$AB$${mEnd},Menu!$T$${mStart}:$T$${mEnd},A${r})`
        : 0,
      pCount > 0
        ? `=SUMIFS(Menu!$Y$${mStart}:$Y$${mEnd},Menu!$T$${mStart}:$T$${mEnd},A${r})+SUMIFS(Menu!$Z$${mStart}:$Z$${mEnd},Menu!$T$${mStart}:$T$${mEnd},A${r})+SUMIFS(Menu!$AA$${mStart}:$AA$${mEnd},Menu!$T$${mStart}:$T$${mEnd},A${r})`
        : 0,
      `=D${r}-E${r}`,
      `=IFERROR(F${r}/D${r},0)`,
    ]);
  }
  incomeStatementRows.push([
    "Total All Categories",
    cCount > 0 ? `=SUM(B${catStart}:B${catEnd})` : 0,
    cCount > 0 ? `=SUM(C${catStart}:C${catEnd})` : 0,
    cCount > 0 ? `=SUM(D${catStart}:D${catEnd})` : 0,
    cCount > 0 ? `=SUM(E${catStart}:E${catEnd})` : 0,
    cCount > 0 ? `=SUM(F${catStart}:F${catEnd})` : 0,
    `=IFERROR(F${catTot}/D${catTot},0)`,
  ]);

  // Blank + 12-Week Cash Flow Summary Bridge right below categories
  const cfStart = catTot + 2;
  incomeStatementRows.push(["", "", "", "", "", "", ""]);
  incomeStatementRows.push([
    "12-WEEK CASH FLOW SUMMARY BRIDGE",
    "12w Total",
    "Notes",
    "",
    "SUPPLY SPEND (7D)",
    "Weekly Spend",
    "% of Spend",
  ]);
  incomeStatementRows.push([
    "  Opening Bank Cash",
    "=Assumptions!$B$16",
    "Starting cash before W1",
    "",
    "  Ingredients",
    sCount > 0
      ? `=SUMIFS(Supplies!$R$${sStart}:$R$${sEnd},Supplies!$D$${sStart}:$D$${sEnd},"ingredient")`
      : 0,
    `=IFERROR(F${cfStart + 1}/$F$${cfStart + 4},0)`,
  ]);
  incomeStatementRows.push([
    "  Net Operating Cash Flow (12w)",
    "=Forecast_12w!N29",
    "Receipts less payroll, suppliers & 28d rent",
    "",
    "  Packaging",
    sCount > 0
      ? `=SUMIFS(Supplies!$R$${sStart}:$R$${sEnd},Supplies!$D$${sStart}:$D$${sEnd},"packaging")`
      : 0,
    `=IFERROR(F${cfStart + 2}/$F$${cfStart + 4},0)`,
  ]);
  incomeStatementRows.push([
    "  Equipment Capex (Investing)",
    "=-Forecast_12w!N30",
    "One-time W1 equipment cash outflow",
    "",
    "  Operating Supplies",
    sCount > 0
      ? `=SUMIFS(Supplies!$R$${sStart}:$R$${sEnd},Supplies!$D$${sStart}:$D$${sEnd},"operating_supply")`
      : 0,
    `=IFERROR(F${cfStart + 3}/$F$${cfStart + 4},0)`,
  ]);
  incomeStatementRows.push([
    "Ending Bank Cash (End of W12)",
    "=Forecast_12w!M32",
    "Opening cash + 12w net cash change",
    "",
    "Total Supply Spend (7d)",
    `=SUM(F${cfStart + 1}:F${cfStart + 3})`,
    `=IFERROR(F${cfStart + 4}/$F$${cfStart + 4},0)`,
  ]);
  incomeStatementRows.push([
    "  Lowest Cash Trough (W1–W12)",
    "=MIN(Forecast_12w!B32:M32)",
    "Minimum weekly ending balance",
    "",
    "  Bulk Tier Savings (7d)",
    sCount > 0 ? `=Supplies!S${sTot}` : 0,
    `=IFERROR(F${cfStart + 5}/(F${cfStart + 4}+F${cfStart + 5}),0)`,
  ]);

  // 3. Menu Margins & Accounting Breakdowns (Cols A..S preserved for sync; T..AD feed Income_Statement)
  const menuRows: SheetCellValue[][] = tabBannerRows(
    30,
    "Menu Unit Economics & Accounting Breakdown",
    "Edit blue cells (Spoil Override, Gross Price, COGS Override, Waste Override). Columns T–AD split Ingredients, Packaging, Waste, Tax, Fees, and Gross Profit for Income_Statement.",
    [
      "Product ID",
      "Product",
      "Fulfillment",
      "Batch Yield",
      "Units / Day",
      "Batches / Day",
      "Spoil Override %",
      "Effective Spoil %",
      "Gross Price",
      "BOM COGS",
      "COGS Override",
      "Effective COGS",
      "Waste Override",
      "Waste & Surplus",
      "Tax & Fee",
      "Unit Net",
      "Net Margin %",
      "Daily Revenue",
      "Daily Net Contribution",
      "Category",
      "Ingr COGS / Unit",
      "Pack COGS / Unit",
      "Included Tax / Unit",
      "Channel Fee / Unit",
      "Daily Ingr COGS",
      "Daily Pack COGS",
      "Daily Waste",
      "Daily Tax",
      "Daily Channel Fee",
      "Daily Gross Profit",
    ],
  );

  for (let i = 0; i < pCount; i += 1) {
    const prod = products[i]!;
    const r = mStart + i;
    const saved = savedPlanByProductId.get(prod.productId);
    const spoilOverride: SheetCellValue =
      saved?.spoilBps !== null && saved?.spoilBps !== undefined
        ? round4(saved.spoilBps / 10_000)
        : "";
    const cogsOverride: SheetCellValue =
      saved?.cogsOverrideMinor !== null &&
      saved?.cogsOverrideMinor !== undefined
        ? toMajor(saved.cogsOverrideMinor, digits)
        : "";
    const wasteOverride: SheetCellValue =
      saved?.wasteOverrideMinor !== null &&
      saved?.wasteOverrideMinor !== undefined
        ? toMajor(saved.wasteOverrideMinor, digits)
        : "";

    const unitsFormula = `=IFERROR(INDEX(Weekly!$K$${wStart}:$K$${wEnd},MATCH(A${r},Weekly!$A$${wStart}:$A$${wEnd},0)),0)`;
    const batchesFormula = `=IF(C${r}="stocked",IF(E${r}>0,MAX(1,CEILING(E${r}/MAX(0.05,1-H${r})/MAX(0.05,1-Assumptions!$B$10)/D${r},1)),0),E${r})`;
    const effSpoilFormula = `=IF(C${r}="stocked",IF(G${r}="",Assumptions!$B$9,G${r}),0)`;
    const bomCogsFormula =
      bCount > 0
        ? `=SUMIFS(BOM!$M$${bStart}:$M$${bEnd},BOM!$A$${bStart}:$A$${bEnd},A${r})`
        : 0;
    const effCogsFormula = `=IF(K${r}="",J${r},K${r})`;
    const ingrSumExpr =
      bCount > 0
        ? `SUMIFS(BOM!$M$${bStart}:$M$${bEnd},BOM!$A$${bStart}:$A$${bEnd},A${r},BOM!$E$${bStart}:$E$${bEnd},"<>packaging")`
        : "0";
    const packSumExpr =
      bCount > 0
        ? `SUMIFS(BOM!$M$${bStart}:$M$${bEnd},BOM!$A$${bStart}:$A$${bEnd},A${r},BOM!$E$${bStart}:$E$${bEnd},"packaging")`
        : "0";
    const wasteFormula =
      `=IF(M${r}<>"",M${r},IF(C${r}="stocked",` +
      `IF(E${r}>0,MAX(0,${ingrSumExpr}*(F${r}*D${r}/E${r}-1)),${ingrSumExpr}*(1/(MAX(0.05,1-H${r})*MAX(0.05,1-Assumptions!$B$10))-1)),` +
      `J${r}*(1/MAX(0.05,1-Assumptions!$B$10)-1)))`;
    const taxUnitFormula = `=ROUND(I${r}*Assumptions!$B$12/(1+Assumptions!$B$12),${digits})`;
    const feeUnitFormula = `=I${r}*Assumptions!$B$11`;
    const taxFeeFormula = `=W${r}+X${r}`;
    const unitNetFormula = `=I${r}-L${r}-N${r}-O${r}`;
    const marginFormula = `=IFERROR(P${r}/I${r},0)`;
    const dailyRevFormula = `=I${r}*E${r}`;
    const dailyNetFormula = `=P${r}*E${r}`;

    menuRows.push([
      textCell(prod.productId),
      textCell(prod.productTitle),
      prod.fulfillmentKind,
      prod.batchYield,
      unitsFormula,
      batchesFormula,
      spoilOverride,
      effSpoilFormula,
      toMajor(prod.grossPriceMinor, digits),
      bomCogsFormula,
      cogsOverride,
      effCogsFormula,
      wasteOverride,
      wasteFormula,
      taxFeeFormula,
      unitNetFormula,
      marginFormula,
      dailyRevFormula,
      dailyNetFormula,
      textCell(formatCategory(prod.productType)),
      `=${ingrSumExpr}`,
      `=${packSumExpr}`,
      taxUnitFormula,
      feeUnitFormula,
      `=IF(J${r}>0,U${r}*(L${r}/J${r}),L${r})*E${r}`,
      `=IF(J${r}>0,V${r}*(L${r}/J${r}),0)*E${r}`,
      `=N${r}*E${r}`,
      `=W${r}*E${r}`,
      `=X${r}*E${r}`,
      `=(R${r}-AB${r})-(Y${r}+Z${r}+AA${r})`,
    ]);
  }

  menuRows.push([
    "TOTAL",
    `All Products (${pCount})`,
    "",
    "",
    pCount > 0 ? `=SUM(E${mStart}:E${mEnd})` : 0,
    pCount > 0 ? `=SUM(F${mStart}:F${mEnd})` : 0,
    "",
    "",
    pCount > 0 ? `=IFERROR(AVERAGE(I${mStart}:I${mEnd}),0)` : 0,
    pCount > 0 ? `=IFERROR(AVERAGE(J${mStart}:J${mEnd}),0)` : 0,
    "",
    pCount > 0 ? `=IFERROR(AVERAGE(L${mStart}:L${mEnd}),0)` : 0,
    "",
    pCount > 0 ? `=IFERROR(AVERAGE(N${mStart}:N${mEnd}),0)` : 0,
    pCount > 0 ? `=IFERROR(AVERAGE(O${mStart}:O${mEnd}),0)` : 0,
    pCount > 0 ? `=IFERROR(AVERAGE(P${mStart}:P${mEnd}),0)` : 0,
    `=IFERROR(S${mTot}/R${mTot},0)`,
    pCount > 0 ? `=SUM(R${mStart}:R${mEnd})` : 0,
    pCount > 0 ? `=SUM(S${mStart}:S${mEnd})` : 0,
    "",
    pCount > 0 ? `=IFERROR(AVERAGE(U${mStart}:U${mEnd}),0)` : 0,
    pCount > 0 ? `=IFERROR(AVERAGE(V${mStart}:V${mEnd}),0)` : 0,
    pCount > 0 ? `=IFERROR(AVERAGE(W${mStart}:W${mEnd}),0)` : 0,
    pCount > 0 ? `=IFERROR(AVERAGE(X${mStart}:X${mEnd}),0)` : 0,
    pCount > 0 ? `=SUM(Y${mStart}:Y${mEnd})` : 0,
    pCount > 0 ? `=SUM(Z${mStart}:Z${mEnd})` : 0,
    pCount > 0 ? `=SUM(AA${mStart}:AA${mEnd})` : 0,
    pCount > 0 ? `=SUM(AB${mStart}:AB${mEnd})` : 0,
    pCount > 0 ? `=SUM(AC${mStart}:AC${mEnd})` : 0,
    pCount > 0 ? `=SUM(AD${mStart}:AD${mEnd})` : 0,
  ]);

  // 3. Weekly Demand & Production Plan (7d)
  const weeklyRows: SheetCellValue[][] = tabBannerRows(
    14,
    "7-Day Demand & Batch Production Plan",
    "Edit blue Mon–Sun unit counts. Drives 7-day batches, ingredient usage, bulk tier unlocks, Menu daily averages, and the 12-week cash forecast.",
    [
      "Product ID",
      "Product",
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
      "7d Units",
      "Avg / Day",
      "7d Batches",
      "7d Gross Revenue",
      "7d Net Contribution",
    ],
  );

  for (let i = 0; i < pCount; i += 1) {
    const prod = products[i]!;
    const r = wStart + i;
    const dayBatchTerms = DAY_COLS.map(
      (col) =>
        `IF(${col}${r}>0,MAX(1,CEILING(${col}${r}/MAX(0.05,1-Menu!H${r})/MAX(0.05,1-Assumptions!$B$10)/Menu!D${r},1)),0)`,
    ).join("+");
    const sevenDayBatchesFormula = `=IF(Menu!C${r}="stocked",${dayBatchTerms},J${r})`;
    const sevenDayRevFormula = `=J${r}*Menu!I${r}`;
    const sevenDayNetFormula = `=J${r}*Menu!P${r}`;

    weeklyRows.push([
      textCell(prod.productId),
      textCell(prod.productTitle),
      prod.weekUnits[0],
      prod.weekUnits[1],
      prod.weekUnits[2],
      prod.weekUnits[3],
      prod.weekUnits[4],
      prod.weekUnits[5],
      prod.weekUnits[6],
      `=SUM(C${r}:I${r})`,
      `=J${r}/7`,
      sevenDayBatchesFormula,
      sevenDayRevFormula,
      sevenDayNetFormula,
    ]);
  }

  weeklyRows.push([
    "TOTAL",
    `Weekly Totals (${pCount} SKUs)`,
    pCount > 0 ? `=SUM(C${wStart}:C${wEnd})` : 0,
    pCount > 0 ? `=SUM(D${wStart}:D${wEnd})` : 0,
    pCount > 0 ? `=SUM(E${wStart}:E${wEnd})` : 0,
    pCount > 0 ? `=SUM(F${wStart}:F${wEnd})` : 0,
    pCount > 0 ? `=SUM(G${wStart}:G${wEnd})` : 0,
    pCount > 0 ? `=SUM(H${wStart}:H${wEnd})` : 0,
    pCount > 0 ? `=SUM(I${wStart}:I${wEnd})` : 0,
    pCount > 0 ? `=SUM(J${wStart}:J${wEnd})` : 0,
    pCount > 0 ? `=SUM(K${wStart}:K${wEnd})` : 0,
    pCount > 0 ? `=SUM(L${wStart}:L${wEnd})` : 0,
    pCount > 0 ? `=SUM(M${wStart}:M${wEnd})` : 0,
    pCount > 0 ? `=SUM(N${wStart}:N${wEnd})` : 0,
  ]);

  // 4. Supplies & 7-Day Bulk Tiers
  const suppliesRows: SheetCellValue[][] = tabBannerRows(
    19,
    "Ingredients, Packaging & 7-Day Bulk Tiers",
    "Edit blue supplier pack & bulk tier cells. 7-day usage rolls up live from Weekly + BOM; bulk tiers unlock automatically when 7d usage reaches Bulk Min 7d.",
    [
      "Supply ID",
      "Code",
      "Supply",
      "Category",
      "Base Unit",
      "Pack Qty",
      "Pack Unit",
      "Pack Price",
      "Pack→Base Factor",
      "Std Rate / Base",
      "Bulk Min 7d",
      "Bulk Pack Qty",
      "Bulk Pack Price",
      "7d Usage (Base)",
      "7d Usage (Pack Unit)",
      "Bulk Tier Status",
      "Effective Rate / Base",
      "7d Spend",
      "7d Bulk Savings",
    ],
  );

  for (let i = 0; i < sCount; i += 1) {
    const sup = supplies[i]!;
    const r = sStart + i;
    const terms = sup.costTerms;
    const packQty: SheetCellValue = terms !== null ? terms.packQuantity : "";
    const packUnit: SheetCellValue =
      terms !== null ? terms.packUnit : sup.baseUnit;
    const packPrice: SheetCellValue =
      terms !== null ? toMajor(terms.packPriceMinor, digits) : "";
    const bulkMin: SheetCellValue =
      terms?.bulkTier != null ? terms.bulkTier.min7dQuantity : "";
    const bulkQty: SheetCellValue =
      terms?.bulkTier != null ? terms.bulkTier.packQuantity : "";
    const bulkPrice: SheetCellValue =
      terms?.bulkTier != null
        ? toMajor(terms.bulkTier.packPriceMinor, digits)
        : "";

    const factorFormula = `=IF(G${r}=E${r},1,IF(OR(AND(G${r}="kilogram",E${r}="gram"),AND(G${r}="liter",E${r}="milliliter")),1000,IF(OR(AND(G${r}="gram",E${r}="kilogram"),AND(G${r}="milliliter",E${r}="liter")),0.001,1)))`;
    const stdRateFormula = `=IF(AND(ISNUMBER(F${r}),F${r}>0,ISNUMBER(H${r}),H${r}>=0),H${r}/(F${r}*I${r}),0)`;
    const usageBaseFormula =
      bCount > 0
        ? `=SUMIFS(BOM!$L$${bStart}:$L$${bEnd},BOM!$C$${bStart}:$C$${bEnd},A${r})`
        : 0;
    const usagePackFormula = `=IF(I${r}>0,N${r}/I${r},0)`;
    const indicatorFallbackRate =
      sup.costSource === "market_indicator" &&
      sup.effectiveCostPerBaseUnitMinor !== null
        ? round4(sup.effectiveCostPerBaseUnitMinor / 10 ** digits)
        : 0;
    const bulkFallbackLabel =
      sup.costSource === "market_indicator" ? "Market est." : "—";
    const bulkStatusFormula = `=IF(AND(Assumptions!$B$13=TRUE,ISNUMBER(K${r}),K${r}>0,ISNUMBER(L${r}),L${r}>0,ISNUMBER(M${r}),O${r}>=K${r}),"UNLOCKED",IF(ISNUMBER(K${r}),"LOCKED","${bulkFallbackLabel}"))`;
    const effRateFormula =
      indicatorFallbackRate > 0
        ? `=IF(P${r}="UNLOCKED",M${r}/(L${r}*I${r}),IF(J${r}>0,J${r},${indicatorFallbackRate}))`
        : `=IF(P${r}="UNLOCKED",M${r}/(L${r}*I${r}),J${r})`;
    const spendFormula = `=N${r}*Q${r}`;
    const savingsFormula = `=IF(P${r}="UNLOCKED",MAX(0,N${r}*(J${r}-Q${r})),0)`;

    suppliesRows.push([
      textCell(sup.inventoryItemId),
      textCell(sup.merchantCode),
      textCell(sup.name),
      sup.category,
      sup.baseUnit,
      packQty,
      packUnit,
      packPrice,
      factorFormula,
      stdRateFormula,
      bulkMin,
      bulkQty,
      bulkPrice,
      usageBaseFormula,
      usagePackFormula,
      bulkStatusFormula,
      effRateFormula,
      spendFormula,
      savingsFormula,
    ]);
  }

  suppliesRows.push([
    "TOTAL",
    "",
    `All Supplies (${sCount})`,
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    sCount > 0
      ? `=COUNTIF(P${sStart}:P${sEnd},"UNLOCKED")&" unlocked"`
      : "0 unlocked",
    "",
    sCount > 0 ? `=SUM(R${sStart}:R${sEnd})` : 0,
    sCount > 0 ? `=SUM(S${sStart}:S${sEnd})` : 0,
  ]);

  // 5. BOM (Recipe Bill of Materials)
  const bomRows: SheetCellValue[][] = tabBannerRows(
    13,
    "Recipe Bill of Materials (Live Link: Weekly → Supplies → Menu COGS)",
    "Managed by Pantry recipes. Links 7-day demand to ingredient usage and rolls effective supply rates into Menu COGS.",
    [
      "Product ID",
      "Product",
      "Supply ID",
      "Supply",
      "Category",
      "Source",
      "Qty / Batch",
      "Unit",
      "Batch Yield",
      "Qty / Unit (Base)",
      "Supply Rate / Base",
      "7d Usage (Base)",
      "Cost / Unit",
    ],
  );

  for (let i = 0; i < bCount; i += 1) {
    const line = bomEntries[i]!;
    const r = bStart + i;
    const rateFormula =
      sCount > 0
        ? `=IFERROR(INDEX(Supplies!$Q$${sStart}:$Q$${sEnd},MATCH(C${r},Supplies!$A$${sStart}:$A$${sEnd},0)),0)`
        : 0;
    const weeklyUnitsExpr = `IFERROR(INDEX(Weekly!$J$${wStart}:$J$${wEnd},MATCH(A${r},Weekly!$A$${wStart}:$A$${wEnd},0)),0)`;
    const weeklyBatchesExpr = `IFERROR(INDEX(Weekly!$L$${wStart}:$L$${wEnd},MATCH(A${r},Weekly!$A$${wStart}:$A$${wEnd},0)),0)`;
    let usage7dFormula: string;
    if (line.source === "direct_packaging") {
      usage7dFormula = `=J${r}*${weeklyUnitsExpr}`;
    } else if (line.fulfillmentKind === "stocked") {
      usage7dFormula =
        line.category === "packaging"
          ? `=J${r}*${weeklyUnitsExpr}`
          : `=J${r}*I${r}*${weeklyBatchesExpr}`;
    } else {
      usage7dFormula = `=J${r}*${weeklyUnitsExpr}/MAX(0.05,1-Assumptions!$B$10)`;
    }

    bomRows.push([
      textCell(line.productId),
      textCell(line.productTitle),
      textCell(line.supplyId),
      textCell(line.supplyName),
      line.category,
      line.source,
      line.qtyPerBatch,
      line.unit,
      line.batchYield,
      line.qtyPerUnitBase,
      rateFormula,
      usage7dFormula,
      `=J${r}*K${r}`,
    ]);
  }

  // 7. 12-Week Income Statement & Cash Flow Statement
  const baseIngrExpr = `Menu!$Y$${mTot}*7`;
  const basePackExpr = `Menu!$Z$${mTot}*7`;
  const baseWasteExpr = `Menu!$AA$${mTot}*7`;
  const baseSupplyPurchaseExpr = `ROUND((${baseIngrExpr})+(${basePackExpr})+(${baseWasteExpr}),${digits})`;

  const demandRow: SheetCellValue[] = [
    "Demand Index %",
    ...forecastPlan.weekDemandPct.map((pct) => round4(pct / 100)),
    "=AVERAGE(B5:M5)",
    "",
  ];
  const unitsRow: SheetCellValue[] = [
    "Planned Units Sold",
    ...WEEK_COLS.map((c) => `=ROUND(Weekly!$J$${wTot}*${c}5,0)`),
    "=SUM(B6:M6)",
    "",
  ];
  const grossRevRow: SheetCellValue[] = [
    "Gross Sales (Tax-Inclusive)",
    ...WEEK_COLS.map((c) => `=ROUND(Weekly!$M$${wTot}*${c}5,${digits})`),
    "=SUM(B7:M7)",
    "=IFERROR(N7/$N$9,0)",
  ];
  const taxRow: SheetCellValue[] = [
    "Less: Consumption Tax Collected",
    ...WEEK_COLS.map((c) => `=ROUND(Menu!$AB$${mTot}*7*${c}5,${digits})`),
    "=SUM(B8:M8)",
    "=IFERROR(N8/$N$9,0)",
  ];
  const netRevRow: SheetCellValue[] = [
    "Net Revenue (Ex-Tax)",
    ...WEEK_COLS.map((c) => `=${c}7-${c}8`),
    "=SUM(B9:M9)",
    "=IFERROR(N9/$N$9,0)",
  ];
  const ingrCogsRow: SheetCellValue[] = [
    "  Direct Ingredients (Sold Units)",
    ...WEEK_COLS.map((c) => `=ROUND((${baseIngrExpr})*${c}5,${digits})`),
    "=SUM(B10:M10)",
    "=IFERROR(N10/$N$9,0)",
  ];
  const packCogsRow: SheetCellValue[] = [
    "  Direct Packaging (Sold Units)",
    ...WEEK_COLS.map((c) => `=ROUND((${basePackExpr})*${c}5,${digits})`),
    "=SUM(B11:M11)",
    "=IFERROR(N11/$N$9,0)",
  ];
  const wasteRow: SheetCellValue[] = [
    "  Spoilage & Whole-Batch Surplus",
    ...WEEK_COLS.map((c) => `=ROUND((${baseWasteExpr})*${c}5,${digits})`),
    "=SUM(B12:M12)",
    "=IFERROR(N12/$N$9,0)",
  ];
  const totalCogsRow: SheetCellValue[] = [
    "Total COGS",
    ...WEEK_COLS.map((c) => `=SUM(${c}10:${c}12)`),
    "=SUM(B13:M13)",
    "=IFERROR(N13/$N$9,0)",
  ];
  const grossProfitRow: SheetCellValue[] = [
    "Gross Profit",
    ...WEEK_COLS.map((c) => `=${c}9-${c}13`),
    "=SUM(B14:M14)",
    "=IFERROR(N14/$N$9,0)",
  ];
  const grossMarginRow: SheetCellValue[] = [
    "  Gross Margin %",
    ...WEEK_COLS.map((c) => `=IFERROR(${c}14/${c}9,0)`),
    "=IFERROR(N14/N9,0)",
    "",
  ];
  const feeRow: SheetCellValue[] = [
    "  Payment & Channel Fees",
    ...WEEK_COLS.map((c) => `=ROUND(Menu!$AC$${mTot}*7*${c}5,${digits})`),
    "=SUM(B16:M16)",
    "=IFERROR(N16/$N$9,0)",
  ];
  const baseLaborRow: SheetCellValue[] = [
    "  Store & Kitchen Payroll (Base)",
    ...WEEK_COLS.map(() => "=Assumptions!$B$6*7"),
    "=SUM(B17:M17)",
    "=IFERROR(N17/$N$9,0)",
  ];
  const extraShiftRow: SheetCellValue[] = [
    "  Peak Extra-Shift Payroll",
    ...WEEK_COLS.map(
      (c) =>
        `=IF(AND(${c}5>=Assumptions!$B$19,Assumptions!$B$20>0),Assumptions!$B$20,0)`,
    ),
    "=SUM(B18:M18)",
    "=IFERROR(N18/$N$9,0)",
  ];
  const accrualRentRow: SheetCellValue[] = [
    "  Store Rent (Accrual 7d)",
    ...WEEK_COLS.map(() => "=Assumptions!$B$7*7"),
    "=SUM(B19:M19)",
    "=IFERROR(N19/$N$9,0)",
  ];
  const totalOpexRow: SheetCellValue[] = [
    "Total Operating Expenses (OpEx)",
    ...WEEK_COLS.map((c) => `=SUM(${c}16:${c}19)`),
    "=SUM(B20:M20)",
    "=IFERROR(N20/$N$9,0)",
  ];
  const opProfitRow: SheetCellValue[] = [
    "Operating Income (EBIT)",
    ...WEEK_COLS.map((c) => `=${c}14-${c}20`),
    "=SUM(B21:M21)",
    "=IFERROR(N21/$N$9,0)",
  ];
  const opMarginRow: SheetCellValue[] = [
    "  Operating Margin %",
    ...WEEK_COLS.map((c) => `=IFERROR(${c}21/${c}9,0)`),
    "=IFERROR(N21/N9,0)",
    "",
  ];

  // Cash Flow Statement (Direct Operating + Investing)
  const cashInRow: SheetCellValue[] = [
    "  Cash Receipts (Net of Tax & Fees)",
    ...WEEK_COLS.map((c) => `=${c}9-${c}16`),
    "=SUM(B25:M25)",
    "",
  ];
  const laborCashRow: SheetCellValue[] = [
    "  Cash Paid to Employees (Payroll)",
    ...WEEK_COLS.map((c) => `=${c}17+${c}18`),
    "=SUM(B26:M26)",
    "",
  ];
  const supplierCashRow: SheetCellValue[] = [
    "  Cash Paid to Suppliers",
    ...WEEK_COLS.map((c, idx) => {
      const codExpr =
        idx === 0 ? `${c}13+Assumptions!$B$22` : `${c}13`;
      let net15Expr: string;
      if (idx === 0) {
        net15Expr = baseSupplyPurchaseExpr;
      } else if (idx === 1) {
        net15Expr = `${baseSupplyPurchaseExpr}+Assumptions!$B$22`;
      } else {
        const prev = WEEK_COLS[idx - 2]!;
        net15Expr = `${prev}13`;
      }
      let net30Expr = "0";
      if (idx === 2) {
        net30Expr = `2*(${baseSupplyPurchaseExpr})+B13+C13+Assumptions!$B$22`;
      } else if (idx === 6) {
        net30Expr = "SUM(D13:G13)";
      } else if (idx === 10) {
        net30Expr = "SUM(H13:K13)";
      }
      return `=IF(Assumptions!$B$18="cod",${codExpr},IF(Assumptions!$B$18="net_15",${net15Expr},${net30Expr}))`;
    }),
    "=SUM(B27:M27)",
    "",
  ];
  const rentCashRow: SheetCellValue[] = [
    "  Cash Paid for Rent (28-Day Cycle)",
    ...WEEK_COLS.map((_, idx) =>
      idx === 2 || idx === 6 || idx === 10 ? "=Assumptions!$B$7*28" : 0,
    ),
    "=SUM(B28:M28)",
    "",
  ];
  const opCashFlowRow: SheetCellValue[] = [
    "Net Operating Cash Flow",
    ...WEEK_COLS.map((c) => `=${c}25-${c}26-${c}27-${c}28`),
    "=SUM(B29:M29)",
    "",
  ];
  const capexCashRow: SheetCellValue[] = [
    "  Equipment Capex (Investing)",
    ...WEEK_COLS.map((_, idx) => (idx === 0 ? "=Assumptions!$B$21" : 0)),
    "=SUM(B30:M30)",
    "",
  ];
  const netCashFlowRow: SheetCellValue[] = [
    "Net Change in Cash",
    ...WEEK_COLS.map((c) => `=${c}29-${c}30`),
    "=SUM(B31:M31)",
    "",
  ];
  const endingCashRow: SheetCellValue[] = [
    "Ending Bank Cash",
    ...WEEK_COLS.map((c, idx) =>
      idx === 0
        ? `=Assumptions!$B$16+${c}31`
        : `=${WEEK_COLS[idx - 1]!}32+${c}31`,
    ),
    "=M32",
    "",
  ];

  const forecastRows: SheetCellValue[][] = [
    ...tabBannerRows(
      15,
      "12-Week Income Statement & Cash Flow Forecast",
      "Edit blue W1–W12 Demand Index % cells or levers on Assumptions. Matches the Income Statement structure line for line.",
      [
        "INCOME STATEMENT (WEEKLY)",
        ...WEEK_COLS.map((_, idx) => `W${idx + 1}`),
        "12w Total",
        "% of Net Rev",
      ],
    ),
    demandRow,
    unitsRow,
    grossRevRow,
    taxRow,
    netRevRow,
    ingrCogsRow,
    packCogsRow,
    wasteRow,
    totalCogsRow,
    grossProfitRow,
    grossMarginRow,
    feeRow,
    baseLaborRow,
    extraShiftRow,
    accrualRentRow,
    totalOpexRow,
    opProfitRow,
    opMarginRow,
    ["", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    [
      "CASH FLOW STATEMENT (WEEKLY)",
      ...WEEK_COLS.map((_, idx) => `W${idx + 1}`),
      "12w Total / End",
      "",
    ],
    cashInRow,
    laborCashRow,
    supplierCashRow,
    rentCashRow,
    opCashFlowRow,
    capexCashRow,
    netCashFlowRow,
    endingCashRow,
  ];

  return {
    title: input.title ?? "Kiji Pantry — Financial Projections",
    currency,
    minorDigits: digits,
    currencyFormat,
    tabs: [
      {
        title: "Income_Statement",
        rows: incomeStatementRows,
        frozenRows: 4,
        frozenCols: 1,
      },
      {
        title: "Assumptions",
        rows: assumptionsRows,
        frozenRows: 4,
        frozenCols: 1,
      },
      { title: "Menu", rows: menuRows, frozenRows: 4, frozenCols: 2 },
      { title: "Weekly", rows: weeklyRows, frozenRows: 4, frozenCols: 2 },
      { title: "Supplies", rows: suppliesRows, frozenRows: 4, frozenCols: 3 },
      { title: "BOM", rows: bomRows, frozenRows: 4, frozenCols: 2 },
      {
        title: "Forecast_12w",
        rows: forecastRows,
        frozenRows: 4,
        frozenCols: 1,
      },
    ],
    counts: {
      products: pCount,
      categories: cCount,
      supplies: sCount,
      bomLines: bCount,
    },
  };
}

/**
 * Compares the values of a linked Google Sheet with the saved Costs &
 * margins model and returns the draft cells that differ. The pull writes them
 * into the shared draft, where people review and undo them before Save
 * changes. A value that is not a valid cell entry of the shared sheet stays
 * out of the draft and counts as skipped, so no free text of the Sheet enters.
 */
export function diffCostsGoogleSheetIntoDraftChanges(
  input: Readonly<{
    overview: CostsOverview;
    sheets: Readonly<
      Partial<Record<CostsGoogleSheetTab, readonly (readonly unknown[])[]>>
    >;
  }>,
): CostsGoogleSheetPullResult {
  const { overview, sheets } = input;
  const currency = overview.currency.toUpperCase();
  const digits = currencyMinorDigits(currency);
  const defaults = defaultCostAssumptions(overview);
  const savedForecast = normalizeCostForecastPlan(
    overview.costPlan.forecast,
    currency,
  );
  const baselineCalc = calculateBakeryCostsAndMargins({
    overview,
    demandMode: "weekly",
    assumptions: defaults,
  });

  const proposed: CostsSheetCellChange[] = [];
  let skippedCount = 0;
  const change = (cellKey: string, value: string): void => {
    proposed.push({ cellKey, value });
  };
  const changeMinor = (
    cellKey: string,
    major: number | null,
    savedMinor: number,
  ): void => {
    if (major === null) return;
    const nextMinor = toMinor(major, digits);
    if (nextMinor !== savedMinor) change(cellKey, String(nextMinor));
  };
  /** An override cell: blank goes back to the default, a number overrides. */
  const changeOverride = (
    cellKey: string,
    raw: unknown,
    saved: number | null,
    parse: (value: unknown) => number | null,
  ): void => {
    if (isBlankCell(raw)) {
      if (saved !== null) change(cellKey, "default");
      return;
    }
    const next = parse(raw);
    if (next === null) {
      skippedCount += 1;
    } else if (next !== saved) {
      change(cellKey, String(next));
    }
  };

  // 1. Assumptions tab (column B)
  const assumptionsTab = sheets.Assumptions ?? [];
  const assumptionCell = (row1: number): unknown =>
    assumptionsTab[row1 - 1]?.[1];

  changeMinor(
    OVERHEAD_LABOR_CELL_KEY,
    parseNonNegativeNumber(assumptionCell(6)),
    overview.costPlan.dailyLaborMinor,
  );
  changeMinor(
    OVERHEAD_RENT_CELL_KEY,
    parseNonNegativeNumber(assumptionCell(7)),
    overview.costPlan.dailyRentMinor,
  );
  const shelfWaste = parsePercentValue(assumptionCell(9), 0, 95);
  if (
    shelfWaste !== null &&
    Math.abs(shelfWaste - defaults.bakeShelfWastePct) > 0.005
  ) {
    change(SCENARIO_BAKE_WASTE_CELL_KEY, String(round2(shelfWaste)));
  }
  const prepReject = parsePercentValue(assumptionCell(10), 0, 95);
  if (
    prepReject !== null &&
    Math.abs(prepReject - defaults.prepRejectPct) > 0.005
  ) {
    change(SCENARIO_PREP_REJECT_CELL_KEY, String(round2(prepReject)));
  }
  const channelFeePct = parsePercentValue(assumptionCell(11), 0, 50);
  if (
    channelFeePct !== null &&
    Math.round(channelFeePct * 100) !== defaults.channelFeeBps
  ) {
    change(
      SCENARIO_CHANNEL_FEE_CELL_KEY,
      String(Math.round(channelFeePct * 100)),
    );
  }
  const taxPct = parsePercentValue(assumptionCell(12), 0, 100);
  if (taxPct !== null && Math.round(taxPct * 100) !== defaults.includedTaxBps) {
    change(SCENARIO_INCLUDED_TAX_CELL_KEY, String(Math.round(taxPct * 100)));
  }
  const bulkToggle = parseBooleanValue(assumptionCell(13));
  if (bulkToggle !== null && bulkToggle !== defaults.applyBulkTiers) {
    change(SCENARIO_BULK_TIERS_CELL_KEY, bulkToggle ? "true" : "false");
  }

  changeMinor(
    FORECAST_OPENING_CASH_CELL_KEY,
    parseNonNegativeNumber(assumptionCell(16)),
    savedForecast.openingCashMinor,
  );
  const curveVal = parseStringCell(assumptionCell(17));
  if (curveVal !== null && curveVal !== savedForecast.demandCurve) {
    change(FORECAST_DEMAND_CURVE_CELL_KEY, curveVal);
  }
  const termsVal = parseStringCell(assumptionCell(18));
  if (termsVal !== null && termsVal !== savedForecast.supplierTerms) {
    change(FORECAST_SUPPLIER_TERMS_CELL_KEY, termsVal);
  }
  const shiftThreshold = parsePercentValue(assumptionCell(19), 101, 400);
  if (
    shiftThreshold !== null &&
    Math.round(shiftThreshold) !== savedForecast.extraShiftThresholdPct
  ) {
    change(
      FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
      String(Math.round(shiftThreshold)),
    );
  }
  changeMinor(
    FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
    parseNonNegativeNumber(assumptionCell(20)),
    savedForecast.extraShiftWeeklyMinor,
  );
  changeMinor(
    FORECAST_CAPEX_MINOR_CELL_KEY,
    parseNonNegativeNumber(assumptionCell(21)),
    savedForecast.capexMinor,
  );

  // 2. Menu tab (rows 5+)
  const productById = new Map(
    baselineCalc.products.map((p) => [p.productId, p]),
  );
  const savedPlanById = new Map(
    overview.costPlan.products.map((p) => [p.productId, p]),
  );
  const menuTab = sheets.Menu ?? [];
  for (let rowIdx = 4; rowIdx < menuTab.length; rowIdx += 1) {
    const row = menuTab[rowIdx];
    if (row === undefined) continue;
    const productId = parseStringCell(row[0]);
    if (productId === null || productId === "TOTAL") continue;
    const prod = productById.get(productId);
    if (prod === undefined) {
      skippedCount += 1;
      continue;
    }
    const saved = savedPlanById.get(productId);

    // Col G (index 6): Spoil Override %
    if (prod.fulfillmentKind === "stocked") {
      changeOverride(
        productSpoilCellKey(productId),
        row[6],
        saved?.spoilBps ?? null,
        (value) => {
          const pct = parsePercentValue(value, 0, 95);
          return pct === null ? null : Math.round(pct * 100);
        },
      );
    }
    // Col I (index 8): Gross Price
    changeMinor(
      productPriceCellKey(productId),
      parseNonNegativeNumber(row[8]),
      prod.grossPriceMinor,
    );
    // Col K (index 10): COGS Override; col M (index 12): Waste Override
    const parseMinor = (value: unknown): number | null => {
      const major = parseNonNegativeNumber(value);
      return major === null ? null : toMinor(major, digits);
    };
    changeOverride(
      productCogsCellKey(productId),
      row[10],
      saved?.cogsOverrideMinor ?? null,
      parseMinor,
    );
    changeOverride(
      productWasteCellKey(productId),
      row[12],
      saved?.wasteOverrideMinor ?? null,
      parseMinor,
    );
  }

  // 3. Weekly tab (rows 5+, Mon..Sun at cols C..I = indices 2..8)
  const weeklyTab = sheets.Weekly ?? [];
  for (let rowIdx = 4; rowIdx < weeklyTab.length; rowIdx += 1) {
    const row = weeklyTab[rowIdx];
    if (row === undefined) continue;
    const productId = parseStringCell(row[0]);
    if (productId === null || productId === "TOTAL") continue;
    const prod = productById.get(productId);
    if (prod === undefined) {
      skippedCount += 1;
      continue;
    }
    for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
      const unitsVal = parseNonNegativeNumber(row[2 + dayIdx]);
      if (unitsVal === null) continue;
      const clamped = Math.min(100_000, Math.round(unitsVal));
      if (clamped !== prod.weekUnits[dayIdx]) {
        change(productDayCellKey(productId, dayIdx), String(clamped));
      }
    }
  }

  // 4. Supplies tab (rows 5+). The draft holds supply prices in major units.
  const supplyById = new Map(
    overview.items
      .filter((item) => item.category !== "finished_good")
      .map((item) => [item.id, item]),
  );
  const majorText = (major: number): string =>
    digits === 0 ? String(Math.round(major)) : major.toFixed(digits);
  const savedMajorText = (minor: number): string =>
    digits === 0 ? String(minor) : (minor / 10 ** digits).toFixed(digits);
  const suppliesTab = sheets.Supplies ?? [];
  for (let rowIdx = 4; rowIdx < suppliesTab.length; rowIdx += 1) {
    const row = suppliesTab[rowIdx];
    if (row === undefined) continue;
    const itemId = parseStringCell(row[0]);
    if (itemId === null || itemId === "TOTAL") continue;
    const item = supplyById.get(itemId);
    if (item === undefined) {
      skippedCount += 1;
      continue;
    }
    const terms = item.costTerms;

    const packQty = parsePositiveNumber(row[5]);
    if (packQty !== null && packQty !== terms?.packQuantity) {
      change(supplyFieldCellKey(itemId, "packQuantity"), String(packQty));
    }
    const packUnit = parseStringCell(row[6]);
    if (packUnit !== null && packUnit !== (terms?.packUnit ?? item.baseUnit)) {
      change(supplyFieldCellKey(itemId, "packUnit"), packUnit);
    }
    const packPrice = parseNonNegativeNumber(row[7]);
    if (
      packPrice !== null &&
      majorText(packPrice) !==
        (terms !== null ? savedMajorText(terms.packPriceMinor) : null)
    ) {
      change(
        supplyFieldCellKey(itemId, "packPriceMajor"),
        majorText(packPrice),
      );
    }

    const currBulk = terms?.bulkTier ?? null;
    if (isBlankCell(row[10]) && isBlankCell(row[11]) && isBlankCell(row[12])) {
      if (currBulk !== null) {
        change(supplyFieldCellKey(itemId, "bulkMin7dQuantity"), "");
        change(supplyFieldCellKey(itemId, "bulkPackQuantity"), "");
        change(supplyFieldCellKey(itemId, "bulkPackPriceMajor"), "");
      }
      continue;
    }
    const bulkMin = parsePositiveNumber(row[10]);
    if (bulkMin !== null && bulkMin !== currBulk?.min7dQuantity) {
      change(supplyFieldCellKey(itemId, "bulkMin7dQuantity"), String(bulkMin));
    }
    const bulkQty = parsePositiveNumber(row[11]);
    if (bulkQty !== null && bulkQty !== currBulk?.packQuantity) {
      change(supplyFieldCellKey(itemId, "bulkPackQuantity"), String(bulkQty));
    }
    const bulkPrice = parseNonNegativeNumber(row[12]);
    if (
      bulkPrice !== null &&
      majorText(bulkPrice) !==
        (currBulk !== null ? savedMajorText(currBulk.packPriceMinor) : null)
    ) {
      change(
        supplyFieldCellKey(itemId, "bulkPackPriceMajor"),
        majorText(bulkPrice),
      );
    }
  }

  // 5. Forecast_12w tab: row 5 (index 4), cols B..M (indices 1..12)
  const demandRow = (sheets.Forecast_12w ?? [])[4];
  if (demandRow !== undefined) {
    let anyWeekChanged = false;
    for (let w = 0; w < 12; w += 1) {
      const pct = parsePercentValue(demandRow[1 + w], 10, 500);
      if (pct === null || Math.round(pct) === savedForecast.weekDemandPct[w]) {
        continue;
      }
      anyWeekChanged = true;
      change(forecastWeekIndexCellKey(w), String(Math.round(pct)));
    }
    if (
      anyWeekChanged &&
      !proposed.some((c) => c.cellKey === FORECAST_DEMAND_CURVE_CELL_KEY) &&
      savedForecast.demandCurve !== "custom"
    ) {
      change(FORECAST_DEMAND_CURVE_CELL_KEY, "custom");
    }
  }

  const changes = proposed.filter(
    (entry) =>
      isCostsSheetCellKey(entry.cellKey) &&
      entry.value !== null &&
      isCostsSheetCellEntry(entry.cellKey, entry.value),
  );
  return {
    changes,
    skippedCount: skippedCount + proposed.length - changes.length,
  };
}

function tabBannerRows(
  colCount: number,
  title: string,
  subtitle: string,
  headers: readonly SheetCellValue[],
): SheetCellValue[][] {
  const pad = (first: SheetCellValue): SheetCellValue[] => [
    first,
    ...Array.from({ length: Math.max(0, colCount - 1) }, () => ""),
  ];
  return [pad(title), pad(subtitle), pad(""), [...headers]];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

function isBlankCell(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim().length === 0)
  );
}

function parseStringCell(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseBooleanValue(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "true" || lower === "yes" || lower === "1") return true;
    if (lower === "false" || lower === "no" || lower === "0") return false;
  }
  return null;
}

function parseNumericRaw(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value
      .trim()
      .replace(/^[¥$€£A-Za-z\s]+/u, "")
      .replaceAll(",", "");
    if (cleaned.length === 0) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseNonNegativeNumber(value: unknown): number | null {
  const n = parseNumericRaw(value);
  return n !== null && n >= 0 ? n : null;
}

function parsePositiveNumber(value: unknown): number | null {
  const n = parseNumericRaw(value);
  return n !== null && n > 0 ? n : null;
}

/**
 * Parses a percentage value from Google Sheets (UNFORMATTED_VALUE returns 0.07
 * for 7%, whereas FORMATTED_VALUE returns "7.0%"). Normalizes into 0..500%.
 */
function parsePercentValue(
  value: unknown,
  minPct: number,
  maxPct: number,
): number | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.endsWith("%")) {
      const parsed = Number(trimmed.slice(0, -1).replaceAll(",", "").trim());
      if (Number.isFinite(parsed) && parsed >= minPct && parsed <= maxPct) {
        return parsed;
      }
      return null;
    }
  }
  const num = parseNumericRaw(value);
  if (num === null) return null;
  // Sheets stores percentage-formatted cells as fractions (0.07 = 7%, 1.25 = 125%)
  const asPct = num * 100;
  if (asPct >= minPct && asPct <= maxPct) {
    return asPct;
  }
  if (num >= minPct && num <= maxPct) {
    return num;
  }
  return null;
}
