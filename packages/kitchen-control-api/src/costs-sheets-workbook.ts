import {
  calculateBakery12WeekForecast,
  calculateBakeryCostsAndMargins,
  convertCostQuantity,
  defaultCostAssumptions,
  normalizeCostForecastPlan,
  type CostForecastPlan,
  type CostScenarioAssumptions,
  type CostUnit,
  type CostsOverview,
  type ForecastDemandCurve,
  type ForecastSupplierTerms,
} from "./costs.ts";

export const COSTS_GOOGLE_SHEET_TABS = [
  "Assumptions",
  "Menu",
  "Weekly",
  "Supplies",
  "BOM",
  "Forecast_12w",
] as const;

export type CostsGoogleSheetTab = (typeof COSTS_GOOGLE_SHEET_TABS)[number];

export type SheetCellValue = string | number | boolean;

export type CostsGoogleSheetTabData = Readonly<{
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
    supplies: number;
    bomLines: number;
  }>;
}>;

export type CostsGoogleSheetPullChange = Readonly<{
  cellKey: string;
  value: string | null;
}>;

export type CostsGoogleSheetPullResult = Readonly<{
  changes: readonly CostsGoogleSheetPullChange[];
  skipped: readonly string[];
}>;

const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  JPY: "¥",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AUD: "A$",
  CAD: "C$",
  SGD: "S$",
};

const VALID_COST_UNITS: ReadonlySet<string> = new Set([
  "each",
  "gram",
  "kilogram",
  "milliliter",
  "liter",
]);

const VALID_DEMAND_CURVES: ReadonlySet<string> = new Set([
  "steady",
  "seasonal_holiday",
  "growth_ramp",
  "winter_dip",
  "custom",
]);

const VALID_SUPPLIER_TERMS: ReadonlySet<string> = new Set([
  "cod",
  "net_15",
  "net_30",
]);

const WEEK_COLS = ["B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"] as const;
const DAY_COLS = ["C", "D", "E", "F", "G", "H", "I"] as const;

export function costsSheetCurrencyMinorDigits(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

export function costsSheetCurrencyFormat(currency: string): string {
  const code = currency.toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code] ?? `${code} `;
  return costsSheetCurrencyMinorDigits(code) === 0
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
  const digits = costsSheetCurrencyMinorDigits(currency);
  const currencyFormat = costsSheetCurrencyFormat(currency);
  const defaults = defaultCostAssumptions(overview);
  const assumptions: CostScenarioAssumptions = {
    ...defaults,
    ...input.assumptions,
  };
  const dailyLaborMinor = input.dailyLaborMinor ?? overview.costPlan.dailyLaborMinor;
  const dailyRentMinor = input.dailyRentMinor ?? overview.costPlan.dailyRentMinor;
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
        convertCostQuantity(line.quantityPerUnit, line.unit, line.baseUnit) ?? 0;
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
    [input.title ?? "Purin Pantry — Financial Projections", "", "", "", "", ""],
    [
      "Live financial model synced with Purin Pantry (Kitchen › Costs & margins). Edit blue input cells; formulas update automatically.",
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
      "12w Total Gross Revenue",
      "=Forecast_12w!N7",
    ],
    [
      "Extra Shift Weekly Labor",
      toMajor(forecastPlan.extraShiftWeeklyMinor, digits),
      "Added weekly payroll in peak weeks",
      "",
      "12w Total Operating Profit",
      "=Forecast_12w!N16",
    ],
    [
      "W1 Equipment Capex",
      toMajor(forecastPlan.capexMinor, digits),
      "One-time W1 equipment outflow",
      "",
      "12w Lowest Bank Cash",
      "=MIN(Forecast_12w!B26:M26)",
    ],
    [
      "Open Supplier Payables",
      toMajor(forecast.summary.openPayablesIncludedMinor, digits),
      "Existing unpaid supplier bills",
      "",
      "12w Ending Bank Cash",
      "=Forecast_12w!M26",
    ],
  ];

  // 2. Menu Margins
  const menuRows: SheetCellValue[][] = tabBannerRows(
    19,
    "Menu Unit Economics & Margins",
    "Edit blue cells (Spoil Override, Gross Price, COGS Override, Waste Override). Units / Day flows live from Weekly; BOM COGS flows live from BOM & Supplies.",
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
      saved?.cogsOverrideMinor !== null && saved?.cogsOverrideMinor !== undefined
        ? toMajor(saved.cogsOverrideMinor, digits)
        : "";
    const wasteOverride: SheetCellValue =
      saved?.wasteOverrideMinor !== null && saved?.wasteOverrideMinor !== undefined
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
    const wasteFormula =
      `=IF(M${r}<>"",M${r},IF(C${r}="stocked",` +
      `IF(E${r}>0,MAX(0,${ingrSumExpr}*(F${r}*D${r}/E${r}-1)),${ingrSumExpr}*(1/(MAX(0.05,1-H${r})*MAX(0.05,1-Assumptions!$B$10))-1)),` +
      `J${r}*(1/MAX(0.05,1-Assumptions!$B$10)-1)))`;
    const taxFeeFormula = `=ROUND(I${r}*Assumptions!$B$12/(1+Assumptions!$B$12),${digits})+I${r}*Assumptions!$B$11`;
    const unitNetFormula = `=I${r}-L${r}-N${r}-O${r}`;
    const marginFormula = `=IFERROR(P${r}/I${r},0)`;
    const dailyRevFormula = `=I${r}*E${r}`;
    const dailyNetFormula = `=P${r}*E${r}`;

    menuRows.push([
      prod.productId,
      prod.productTitle,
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
      prod.productId,
      prod.productTitle,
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
    const packUnit: SheetCellValue = terms !== null ? terms.packUnit : sup.baseUnit;
    const packPrice: SheetCellValue =
      terms !== null ? toMajor(terms.packPriceMinor, digits) : "";
    const bulkMin: SheetCellValue =
      terms?.bulkTier != null ? terms.bulkTier.min7dQuantity : "";
    const bulkQty: SheetCellValue =
      terms?.bulkTier != null ? terms.bulkTier.packQuantity : "";
    const bulkPrice: SheetCellValue =
      terms?.bulkTier != null ? toMajor(terms.bulkTier.packPriceMinor, digits) : "";

    const factorFormula = `=IF(G${r}=E${r},1,IF(OR(AND(G${r}="kilogram",E${r}="gram"),AND(G${r}="liter",E${r}="milliliter")),1000,IF(OR(AND(G${r}="gram",E${r}="kilogram"),AND(G${r}="milliliter",E${r}="liter")),0.001,1)))`;
    const stdRateFormula = `=IF(AND(ISNUMBER(F${r}),F${r}>0,ISNUMBER(H${r}),H${r}>=0),H${r}/(F${r}*I${r}),0)`;
    const usageBaseFormula =
      bCount > 0
        ? `=SUMIFS(BOM!$L$${bStart}:$L$${bEnd},BOM!$C$${bStart}:$C$${bEnd},A${r})`
        : 0;
    const usagePackFormula = `=IF(I${r}>0,N${r}/I${r},0)`;
    const bulkStatusFormula = `=IF(AND(Assumptions!$B$13=TRUE,ISNUMBER(K${r}),K${r}>0,ISNUMBER(L${r}),L${r}>0,ISNUMBER(M${r}),O${r}>=K${r}),"UNLOCKED",IF(ISNUMBER(K${r}),"LOCKED","—"))`;
    const effRateFormula = `=IF(P${r}="UNLOCKED",M${r}/(L${r}*I${r}),J${r})`;
    const spendFormula = `=N${r}*Q${r}`;
    const savingsFormula = `=IF(P${r}="UNLOCKED",MAX(0,N${r}*(J${r}-Q${r})),0)`;

    suppliesRows.push([
      sup.inventoryItemId,
      sup.merchantCode,
      sup.name,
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
    sCount > 0 ? `=COUNTIF(P${sStart}:P${sEnd},"UNLOCKED")&" unlocked"` : "0 unlocked",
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
      line.productId,
      line.productTitle,
      line.supplyId,
      line.supplyName,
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

  // 6. 12-Week P&L & Cash Runway Forecast
  const baseCogsExpr =
    pCount > 0
      ? `SUMPRODUCT(Menu!$L$${mStart}:$L$${mEnd},Weekly!$J$${wStart}:$J$${wEnd})`
      : "0";
  const baseWasteExpr =
    pCount > 0
      ? `SUMPRODUCT(Menu!$N$${mStart}:$N$${mEnd},Weekly!$J$${wStart}:$J$${wEnd})`
      : "0";
  const baseSupplyPurchaseExpr = `ROUND((${baseCogsExpr})+(${baseWasteExpr}),${digits})`;

  const demandRow: SheetCellValue[] = [
    "Demand Index %",
    ...forecastPlan.weekDemandPct.map((pct) => round4(pct / 100)),
    "=AVERAGE(B5:M5)",
  ];
  const unitsRow: SheetCellValue[] = [
    "Planned Units",
    ...WEEK_COLS.map((c) => `=ROUND(Weekly!$J$${wTot}*${c}5,0)`),
    "=SUM(B6:M6)",
  ];
  const grossRevRow: SheetCellValue[] = [
    "Gross Revenue",
    ...WEEK_COLS.map((c) => `=ROUND(Weekly!$M$${wTot}*${c}5,${digits})`),
    "=SUM(B7:M7)",
  ];
  const taxRow: SheetCellValue[] = [
    "Included Consumption Tax",
    ...WEEK_COLS.map(
      (c) => `=ROUND(${c}7*Assumptions!$B$12/(1+Assumptions!$B$12),${digits})`,
    ),
    "=SUM(B8:M8)",
  ];
  const feeRow: SheetCellValue[] = [
    "Payment / Channel Fees",
    ...WEEK_COLS.map((c) => `=ROUND(${c}7*Assumptions!$B$11,${digits})`),
    "=SUM(B9:M9)",
  ];
  const cogsRow: SheetCellValue[] = [
    "Ingredient & Packaging COGS",
    ...WEEK_COLS.map((c) => `=ROUND((${baseCogsExpr})*${c}5,${digits})`),
    "=SUM(B10:M10)",
  ];
  const wasteRow: SheetCellValue[] = [
    "Waste & Batch Surplus",
    ...WEEK_COLS.map((c) => `=ROUND((${baseWasteExpr})*${c}5,${digits})`),
    "=SUM(B11:M11)",
  ];
  const contribRow: SheetCellValue[] = [
    "Gross Contribution",
    ...WEEK_COLS.map((c) => `=${c}7-${c}8-${c}9-${c}10-${c}11`),
    "=SUM(B12:M12)",
  ];
  const baseLaborRow: SheetCellValue[] = [
    "Base Weekly Labor",
    ...WEEK_COLS.map(() => "=Assumptions!$B$6*7"),
    "=SUM(B13:M13)",
  ];
  const extraShiftRow: SheetCellValue[] = [
    "Extra Shift Labor",
    ...WEEK_COLS.map(
      (c) =>
        `=IF(AND(${c}5>=Assumptions!$B$19,Assumptions!$B$20>0),Assumptions!$B$20,0)`,
    ),
    "=SUM(B14:M14)",
  ];
  const accrualRentRow: SheetCellValue[] = [
    "Accrual Rent (7d)",
    ...WEEK_COLS.map(() => "=Assumptions!$B$7*7"),
    "=SUM(B15:M15)",
  ];
  const opProfitRow: SheetCellValue[] = [
    "Operating Profit (Accrual)",
    ...WEEK_COLS.map((c) => `=${c}12-${c}13-${c}14-${c}15`),
    "=SUM(B16:M16)",
  ];
  const opMarginRow: SheetCellValue[] = [
    "Operating Margin %",
    ...WEEK_COLS.map((c) => `=IFERROR(${c}16/${c}7,0)`),
    "=IFERROR(N16/N7,0)",
  ];
  const cashInRow: SheetCellValue[] = [
    "Cash In (Net of Tax & Fees)",
    ...WEEK_COLS.map((c) => `=${c}7-${c}8-${c}9`),
    "=SUM(B20:M20)",
  ];
  const laborCashRow: SheetCellValue[] = [
    "Labor Cash Out",
    ...WEEK_COLS.map((c) => `=${c}13+${c}14`),
    "=SUM(B21:M21)",
  ];
  const supplierCashRow: SheetCellValue[] = [
    "Supplier Cash Out",
    ...WEEK_COLS.map((c, idx) => {
      const codExpr =
        idx === 0 ? `${c}10+${c}11+Assumptions!$B$22` : `${c}10+${c}11`;
      let net15Expr: string;
      if (idx === 0) {
        net15Expr = baseSupplyPurchaseExpr;
      } else if (idx === 1) {
        net15Expr = `${baseSupplyPurchaseExpr}+Assumptions!$B$22`;
      } else {
        const prev = WEEK_COLS[idx - 2]!;
        net15Expr = `${prev}10+${prev}11`;
      }
      let net30Expr = "0";
      if (idx === 2) {
        net30Expr = `2*(${baseSupplyPurchaseExpr})+B10+B11+C10+C11+Assumptions!$B$22`;
      } else if (idx === 6) {
        net30Expr = "SUM(D10:G10)+SUM(D11:G11)";
      } else if (idx === 10) {
        net30Expr = "SUM(H10:K10)+SUM(H11:K11)";
      }
      return `=IF(Assumptions!$B$18="cod",${codExpr},IF(Assumptions!$B$18="net_15",${net15Expr},${net30Expr}))`;
    }),
    "=SUM(B22:M22)",
  ];
  const rentCashRow: SheetCellValue[] = [
    "Monthly Rent Cash Out (28d)",
    ...WEEK_COLS.map((_, idx) =>
      idx === 2 || idx === 6 || idx === 10 ? "=Assumptions!$B$7*28" : 0,
    ),
    "=SUM(B23:M23)",
  ];
  const capexCashRow: SheetCellValue[] = [
    "Equipment Capex Cash Out",
    ...WEEK_COLS.map((_, idx) => (idx === 0 ? "=Assumptions!$B$21" : 0)),
    "=SUM(B24:M24)",
  ];
  const netCashFlowRow: SheetCellValue[] = [
    "Net Cash Flow",
    ...WEEK_COLS.map((c) => `=${c}20-${c}21-${c}22-${c}23-${c}24`),
    "=SUM(B25:M25)",
  ];
  const endingCashRow: SheetCellValue[] = [
    "Ending Bank Cash",
    ...WEEK_COLS.map((c, idx) =>
      idx === 0
        ? `=Assumptions!$B$16+${c}25`
        : `=${WEEK_COLS[idx - 1]!}26+${c}25`,
    ),
    "=M26",
  ];

  const forecastRows: SheetCellValue[][] = [
    ["12-Week P&L & Cash Runway Forecast", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    [
      "Edit blue W1–W12 Demand Index % cells or forecast levers on Assumptions. Supplier terms (cod / net_15 / net_30) and 4-week rent cycles recalculate live.",
      "", "", "", "", "", "", "", "", "", "", "", "", "",
    ],
    ["", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    ["P&L & Cash Line Item", ...WEEK_COLS.map((_, idx) => `W${idx + 1}`), "12w Total / Avg"],
    demandRow,
    unitsRow,
    grossRevRow,
    taxRow,
    feeRow,
    cogsRow,
    wasteRow,
    contribRow,
    baseLaborRow,
    extraShiftRow,
    accrualRentRow,
    opProfitRow,
    opMarginRow,
    ["", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    ["WEEKLY BANK CASH FLOW", ...WEEK_COLS.map((_, idx) => `W${idx + 1}`), "12w Total / End"],
    cashInRow,
    laborCashRow,
    supplierCashRow,
    rentCashRow,
    capexCashRow,
    netCashFlowRow,
    endingCashRow,
  ];

  return {
    title: input.title ?? "Purin Pantry — Financial Projections",
    currency,
    minorDigits: digits,
    currencyFormat,
    tabs: [
      { title: "Assumptions", rows: assumptionsRows, frozenRows: 4, frozenCols: 1 },
      { title: "Menu", rows: menuRows, frozenRows: 4, frozenCols: 2 },
      { title: "Weekly", rows: weeklyRows, frozenRows: 4, frozenCols: 2 },
      { title: "Supplies", rows: suppliesRows, frozenRows: 4, frozenCols: 3 },
      { title: "BOM", rows: bomRows, frozenRows: 4, frozenCols: 2 },
      { title: "Forecast_12w", rows: forecastRows, frozenRows: 4, frozenCols: 1 },
    ],
    counts: {
      products: pCount,
      supplies: sCount,
      bomLines: bCount,
    },
  };
}

/**
 * Compares values read from a synced Google Sheet against the current Pantry
 * `CostsOverview` baseline and returns only the changed CostsSheetCRDT draft
 * cells. Writing these into the Yjs draft lets operators review and Undo before
 * clicking Save changes.
 */
export function diffCostsGoogleSheetIntoDraftChanges(
  input: Readonly<{
    overview: CostsOverview;
    sheets: Readonly<Partial<Record<CostsGoogleSheetTab, readonly (readonly unknown[])[]>>>;
  }>,
): CostsGoogleSheetPullResult {
  const { overview, sheets } = input;
  const currency = overview.currency.toUpperCase();
  const digits = costsSheetCurrencyMinorDigits(currency);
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

  const changes: CostsGoogleSheetPullChange[] = [];
  const skipped: string[] = [];

  const pushIfChanged = (
    cellKey: string,
    next: string | null,
    current: string | null,
  ): void => {
    if (next !== current) {
      changes.push({ cellKey, value: next });
    }
  };

  // 1. Assumptions tab
  const assumptionsTab = sheets.Assumptions ?? [];
  const assumptionCell = (row1: number): unknown => assumptionsTab[row1 - 1]?.[1];

  const laborVal = parseNonNegativeNumber(assumptionCell(6));
  if (laborVal !== null) {
    const nextMinor = toMinor(laborVal, digits);
    if (nextMinor !== overview.costPlan.dailyLaborMinor) {
      changes.push({ cellKey: "overhead:dailyLabor", value: String(nextMinor) });
    }
  }
  const rentVal = parseNonNegativeNumber(assumptionCell(7));
  if (rentVal !== null) {
    const nextMinor = toMinor(rentVal, digits);
    if (nextMinor !== overview.costPlan.dailyRentMinor) {
      changes.push({ cellKey: "overhead:dailyRent", value: String(nextMinor) });
    }
  }
  const shelfWaste = parsePercentValue(assumptionCell(9), 0, 95);
  if (shelfWaste !== null && Math.abs(shelfWaste - defaults.bakeShelfWastePct) > 0.005) {
    changes.push({
      cellKey: "scenario:bakeShelfWastePct",
      value: String(round2(shelfWaste)),
    });
  }
  const prepReject = parsePercentValue(assumptionCell(10), 0, 95);
  if (prepReject !== null && Math.abs(prepReject - defaults.prepRejectPct) > 0.005) {
    changes.push({
      cellKey: "scenario:prepRejectPct",
      value: String(round2(prepReject)),
    });
  }
  const channelFeePct = parsePercentValue(assumptionCell(11), 0, 50);
  if (channelFeePct !== null) {
    const bps = Math.round(channelFeePct * 100);
    if (bps !== defaults.channelFeeBps) {
      changes.push({ cellKey: "scenario:channelFeeBps", value: String(bps) });
    }
  }
  const taxPct = parsePercentValue(assumptionCell(12), 0, 100);
  if (taxPct !== null) {
    const bps = Math.round(taxPct * 100);
    if (bps !== defaults.includedTaxBps) {
      changes.push({ cellKey: "scenario:includedTaxBps", value: String(bps) });
    }
  }
  const bulkToggle = parseBooleanValue(assumptionCell(13));
  if (bulkToggle !== null && bulkToggle !== defaults.applyBulkTiers) {
    changes.push({
      cellKey: "scenario:applyBulkTiers",
      value: bulkToggle ? "true" : "false",
    });
  }

  const openingCashVal = parseNonNegativeNumber(assumptionCell(16));
  if (openingCashVal !== null) {
    const minor = toMinor(openingCashVal, digits);
    if (minor !== savedForecast.openingCashMinor) {
      changes.push({ cellKey: "forecast:openingCashMinor", value: String(minor) });
    }
  }
  const curveVal = parseStringCell(assumptionCell(17));
  if (
    curveVal !== null &&
    VALID_DEMAND_CURVES.has(curveVal) &&
    curveVal !== savedForecast.demandCurve
  ) {
    changes.push({
      cellKey: "forecast:demandCurve",
      value: curveVal as ForecastDemandCurve,
    });
  }
  const termsVal = parseStringCell(assumptionCell(18));
  if (
    termsVal !== null &&
    VALID_SUPPLIER_TERMS.has(termsVal) &&
    termsVal !== savedForecast.supplierTerms
  ) {
    changes.push({
      cellKey: "forecast:supplierTerms",
      value: termsVal as ForecastSupplierTerms,
    });
  }
  const shiftThreshold = parsePercentValue(assumptionCell(19), 101, 400);
  if (shiftThreshold !== null) {
    const rounded = Math.round(shiftThreshold);
    if (rounded !== savedForecast.extraShiftThresholdPct) {
      changes.push({
        cellKey: "forecast:extraShiftThresholdPct",
        value: String(rounded),
      });
    }
  }
  const shiftWeeklyVal = parseNonNegativeNumber(assumptionCell(20));
  if (shiftWeeklyVal !== null) {
    const minor = toMinor(shiftWeeklyVal, digits);
    if (minor !== savedForecast.extraShiftWeeklyMinor) {
      changes.push({
        cellKey: "forecast:extraShiftWeeklyMinor",
        value: String(minor),
      });
    }
  }
  const capexVal = parseNonNegativeNumber(assumptionCell(21));
  if (capexVal !== null) {
    const minor = toMinor(capexVal, digits);
    if (minor !== savedForecast.capexMinor) {
      changes.push({ cellKey: "forecast:capexMinor", value: String(minor) });
    }
  }

  // 2. Menu tab (rows 5+)
  const productById = new Map(baselineCalc.products.map((p) => [p.productId, p]));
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
      skipped.push(`Unknown product row: ${productId}`);
      continue;
    }
    const saved = savedPlanById.get(productId);

    // Col G (index 6): Spoil Override %
    if (prod.fulfillmentKind === "stocked") {
      const spoilRaw = row[6];
      const currentSpoilBps = saved?.spoilBps ?? null;
      if (isBlankCell(spoilRaw)) {
        if (currentSpoilBps !== null) {
          changes.push({ cellKey: `product:${productId}:spoil`, value: "default" });
        }
      } else {
        const spoilPct = parsePercentValue(spoilRaw, 0, 95);
        if (spoilPct !== null) {
          const nextBps = Math.round(spoilPct * 100);
          if (nextBps !== currentSpoilBps) {
            changes.push({
              cellKey: `product:${productId}:spoil`,
              value: String(nextBps),
            });
          }
        }
      }
    }

    // Col I (index 8): Gross Price
    const priceVal = parseNonNegativeNumber(row[8]);
    if (priceVal !== null) {
      const nextPriceMinor = toMinor(priceVal, digits);
      if (nextPriceMinor !== prod.grossPriceMinor) {
        changes.push({
          cellKey: `product:${productId}:price`,
          value: String(nextPriceMinor),
        });
      }
    }

    // Col K (index 10): COGS Override
    const cogsRaw = row[10];
    const currentCogs = saved?.cogsOverrideMinor ?? null;
    if (isBlankCell(cogsRaw)) {
      if (currentCogs !== null) {
        changes.push({ cellKey: `product:${productId}:cogs`, value: "default" });
      }
    } else {
      const cogsVal = parseNonNegativeNumber(cogsRaw);
      if (cogsVal !== null) {
        const nextCogsMinor = toMinor(cogsVal, digits);
        if (nextCogsMinor !== currentCogs) {
          changes.push({
            cellKey: `product:${productId}:cogs`,
            value: String(nextCogsMinor),
          });
        }
      }
    }

    // Col M (index 12): Waste Override
    const wasteRaw = row[12];
    const currentWaste = saved?.wasteOverrideMinor ?? null;
    if (isBlankCell(wasteRaw)) {
      if (currentWaste !== null) {
        changes.push({ cellKey: `product:${productId}:waste`, value: "default" });
      }
    } else {
      const wasteVal = parseNonNegativeNumber(wasteRaw);
      if (wasteVal !== null) {
        const nextWasteMinor = toMinor(wasteVal, digits);
        if (nextWasteMinor !== currentWaste) {
          changes.push({
            cellKey: `product:${productId}:waste`,
            value: String(nextWasteMinor),
          });
        }
      }
    }
  }

  // 3. Weekly tab (rows 5+, Mon..Sun at cols C..I = indices 2..8)
  const weeklyTab = sheets.Weekly ?? [];
  for (let rowIdx = 4; rowIdx < weeklyTab.length; rowIdx += 1) {
    const row = weeklyTab[rowIdx];
    if (row === undefined) continue;
    const productId = parseStringCell(row[0]);
    if (productId === null || productId === "TOTAL") continue;
    const prod = productById.get(productId);
    if (prod === undefined) continue;
    for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
      const unitsVal = parseNonNegativeNumber(row[2 + dayIdx]);
      if (unitsVal === null) continue;
      const clamped = Math.min(100_000, Math.round(unitsVal));
      if (clamped !== prod.weekUnits[dayIdx]) {
        changes.push({
          cellKey: `product:${productId}:day:${dayIdx}`,
          value: String(clamped),
        });
      }
    }
  }

  // 4. Supplies tab (rows 5+)
  const supplyById = new Map(
    overview.items
      .filter((item) => item.category !== "finished_good")
      .map((item) => [item.id, item]),
  );
  const suppliesTab = sheets.Supplies ?? [];
  for (let rowIdx = 4; rowIdx < suppliesTab.length; rowIdx += 1) {
    const row = suppliesTab[rowIdx];
    if (row === undefined) continue;
    const itemId = parseStringCell(row[0]);
    if (itemId === null || itemId === "TOTAL") continue;
    const item = supplyById.get(itemId);
    if (item === undefined) {
      skipped.push(`Unknown supply row: ${itemId}`);
      continue;
    }
    const terms = item.costTerms;

    const packQty = parsePositiveNumber(row[5]);
    const packUnitRaw = parseStringCell(row[6]);
    const packPrice = parseNonNegativeNumber(row[7]);
    if (packQty !== null && packQty !== terms?.packQuantity) {
      changes.push({
        cellKey: `supply:${itemId}:packQuantity`,
        value: String(packQty),
      });
    }
    if (
      packUnitRaw !== null &&
      VALID_COST_UNITS.has(packUnitRaw) &&
      packUnitRaw !== (terms?.packUnit ?? item.baseUnit)
    ) {
      changes.push({
        cellKey: `supply:${itemId}:packUnit`,
        value: packUnitRaw,
      });
    }
    if (packPrice !== null) {
      const nextPriceMajor =
        digits === 0 ? String(Math.round(packPrice)) : packPrice.toFixed(digits);
      const currPriceMajor =
        terms !== null
          ? digits === 0
            ? String(terms.packPriceMinor)
            : (terms.packPriceMinor / 10 ** digits).toFixed(digits)
          : null;
      pushIfChanged(
        `supply:${itemId}:packPriceMajor`,
        nextPriceMajor,
        currPriceMajor,
      );
    }

    const bulkMin = parsePositiveNumber(row[10]);
    const bulkQty = parsePositiveNumber(row[11]);
    const bulkPrice = parseNonNegativeNumber(row[12]);
    const currBulk = terms?.bulkTier ?? null;
    if (isBlankCell(row[10]) && isBlankCell(row[11]) && isBlankCell(row[12])) {
      if (currBulk !== null) {
        changes.push({ cellKey: `supply:${itemId}:bulkMin7d`, value: "" });
        changes.push({ cellKey: `supply:${itemId}:bulkPackQty`, value: "" });
        changes.push({ cellKey: `supply:${itemId}:bulkPackPriceMajor`, value: "" });
      }
    } else {
      if (bulkMin !== null && bulkMin !== currBulk?.min7dQuantity) {
        changes.push({
          cellKey: `supply:${itemId}:bulkMin7d`,
          value: String(bulkMin),
        });
      }
      if (bulkQty !== null && bulkQty !== currBulk?.packQuantity) {
        changes.push({
          cellKey: `supply:${itemId}:bulkPackQty`,
          value: String(bulkQty),
        });
      }
      if (bulkPrice !== null) {
        const nextBulkPrice =
          digits === 0 ? String(Math.round(bulkPrice)) : bulkPrice.toFixed(digits);
        const currBulkPrice =
          currBulk !== null
            ? digits === 0
              ? String(currBulk.packPriceMinor)
              : (currBulk.packPriceMinor / 10 ** digits).toFixed(digits)
            : null;
        pushIfChanged(
          `supply:${itemId}:bulkPackPriceMajor`,
          nextBulkPrice,
          currBulkPrice,
        );
      }
    }
  }

  // 5. Forecast_12w tab: row 5 (index 4), cols B..M (indices 1..12)
  const forecastTab = sheets.Forecast_12w ?? [];
  const demandRow = forecastTab[4];
  if (demandRow !== undefined) {
    let anyWeekChanged = false;
    for (let w = 0; w < 12; w += 1) {
      const pct = parsePercentValue(demandRow[1 + w], 10, 500);
      if (pct === null) continue;
      const rounded = Math.round(pct);
      if (rounded !== savedForecast.weekDemandPct[w]) {
        anyWeekChanged = true;
        changes.push({
          cellKey: `forecast:week_idx:${w}`,
          value: String(rounded),
        });
      }
    }
    if (
      anyWeekChanged &&
      !changes.some((c) => c.cellKey === "forecast:demandCurve") &&
      savedForecast.demandCurve !== "custom"
    ) {
      changes.push({ cellKey: "forecast:demandCurve", value: "custom" });
    }
  }

  return { changes, skipped };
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
    const cleaned = value.trim().replace(/^[¥$€£A-Za-z\s]+/u, "").replaceAll(",", "");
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
