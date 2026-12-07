import {
  PRICE_SENSITIVITY_ELASTICITY,
  calculateProductOptions,
  calculateProductPriceTest,
  type Bakery12WeekForecastCalculation,
  type BakeryCostCalculation,
  type BakeryPlanVsActualsCalculation,
  type CalculatedProductMargin,
  type CostProductOptions,
  type CostUnit,
  type MeasuredWasteSummary,
  type ProductPlanVsActualRow,
  type SupplyCostItem,
} from "@kiji-kinetics/kitchen-control-api";
import type {
  PortalPageViewFact,
  PortalPageViewSection,
  PortalPageViewV1,
} from "@kiji-kinetics/control-api";
import {
  COSTS_SHEET_TABS,
  recipeInputCellKey,
  type CostsSheetTab,
} from "@kiji-kinetics/costs-sheet-crdt";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  registerSurfaceView,
  type SurfaceCommandOutcome,
  type SurfaceViewSource,
} from "@kiji-kinetics/ui/features/surface-observation";
import type { CostsViewCommand } from "@kiji-kinetics/control-api";
import { COSTS_COMMANDS } from "./costs-view-commands";
import { formatCostQuantity } from "./api";
import type { CostsEngineInput } from "./costs-engine-input";
import type { PresetId, ProjectedCostsSheet } from "./costs-sheet-draft";

/** The values that the Costs & margins page computes for one render. */
type CostsPageSnapshot = Readonly<{
  state: Readonly<{
    tab: CostsSheetTab;
    recipesView?: "one" | "all";
    sectionFilter: string;
    search: string;
    bomOpen: boolean;
    overview: Readonly<{
      measuredWaste: MeasuredWasteSummary;
      options?: readonly CostProductOptions[];
    }>;
  }>;
  projected: ProjectedCostsSheet;
  calculation: BakeryCostCalculation;
  /** The input of `calculation`: the price test runs the model again. */
  engine: CostsEngineInput;
  selectedProduct: CalculatedProductMargin | null;
  /** True when the sheet holds edits that are not saved. */
  unsaved: boolean;
  /** The product rows after the category filter and the search. */
  products: readonly CalculatedProductMargin[];
  /** Plan vs actuals calculation and filtered rows when available. */
  actuals?: BakeryPlanVsActualsCalculation;
  actualsRows?: readonly ProductPlanVsActualRow[];
  /** 12-week rolling P&L and cash runway calculation when available. */
  forecast?: Bakery12WeekForecastCalculation;
  /** The supply rows after the search. */
  supplies: readonly SupplyCostItem[];
}>;

/**
 * The Costs & margins page as the chat sees it. The page sets the snapshot
 * on each render; the chat reads it when the person sends a message.
 */
export class CostsPageViewSource implements SurfaceViewSource {
  snapshot: CostsPageSnapshot | null = null;
  private unregisterView: (() => void) | null = null;

  constructor(
    private readonly page: Readonly<{
      props: Readonly<{ organisationId: string }>;
      runViewCommand(command: CostsViewCommand): Promise<SurfaceCommandOutcome>;
    }>,
  ) {}

  surfaceCommands(): readonly string[] {
    return this.snapshot === null ? [] : COSTS_COMMANDS;
  }

  runSurfaceCommand(command: CostsViewCommand): Promise<SurfaceCommandOutcome> {
    return this.page.runViewCommand(command);
  }

  pageOrganisationId(): string {
    return this.page.props.organisationId;
  }

  surfacePage(): "costs" {
    return "costs";
  }

  capturePageView(): PortalPageViewV1 | null {
    return this.snapshot === null
      ? null
      : costsPageView(this.snapshot, window.location.pathname);
  }

  register(): void {
    this.unregisterView ??= registerSurfaceView(this);
  }

  unregister(): void {
    this.unregisterView?.();
    this.unregisterView = null;
    this.snapshot = null;
  }
}

const TAB_TITLES: Readonly<Record<CostsSheetTab, string>> = {
  supplies: "1. Ingredients: Supplier Pack Prices",
  recipes: "2. Recipes: Cost of Each Recipe Line",
  margins: "3. Prices: Product Margins",
  weekly: "3. Prices: Mon–Sun Plan (7d)",
  pricing: "3. Prices: Price Test",
  actuals: "4. Profit: Plan vs Actuals",
  forecast: "4. Profit: 12-Week P&L & Cash",
};

const PRESET_TITLES: Readonly<Record<PresetId, string>> = {
  saved: "Saved plan",
  weekend: "Weekend ×1.5",
  rainy: "Rainy ×0.7",
  custom: "Custom",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** What each tab holds, in the words of a question about it. */
const TAB_CONTENTS: Readonly<Record<CostsSheetTab, string>> = {
  supplies:
    "supplier pack prices, volume tiers, stock coverage, spend a day, SKU reach, price rise impact and lot costs",
  recipes:
    "recipe lines with the quantity in a batch, the cost of each line, where the price goes, margin levers, and an ingredient by product grid",
  margins: "price, COGS, waste, tax and margin for each product",
  weekly: "units for each weekday, Mon to Sun",
  pricing: "how the sales change with the price, and the best price",
  actuals:
    "7d and 30d margin bridge comparing planned targets against POS + online orders, lot invoices and bake/shelf waste",
  forecast:
    "12-week rolling seasonality demand, bulk-tier unlocks, step shift labor, supplier terms, monthly rent, cash trough and equipment capex payback",
};

/**
 * Every tab of the page, also the ones that are not open. The relevance check
 * of Plan 87 section 3A reads only section titles, so the title names the
 * tabs: a question about supplier packs matches the page from any tab.
 */
const TABS_SECTION: PortalPageViewSection = {
  title: `Tabs: ${COSTS_SHEET_TABS.map((tab) => TAB_TITLES[tab]).join(", ")}`,
  facts: COSTS_SHEET_TABS.map((tab) => ({
    label: TAB_TITLES[tab],
    value: TAB_CONTENTS[tab],
  })),
  table: null,
};

function costsPageView(
  snapshot: CostsPageSnapshot,
  path: string,
): PortalPageViewV1 {
  return {
    kind: "portal-page-view",
    schemaVersion: 1,
    page: "costs",
    title: "Costs & margins",
    path,
    capturedAt: Date.now(),
    sections: [
      viewSection(snapshot),
      TABS_SECTION,
      scenarioSection(snapshot),
      summarySection(snapshot.calculation),
      tableSection(snapshot),
      ...optionsSection(snapshot),
    ],
  };
}

/**
 * Plan 108 phase 3: the options of the products in view, as the product
 * drawer shows them. No section when no product in view has options.
 */
function optionsSection(
  snapshot: CostsPageSnapshot,
): readonly PortalPageViewSection[] {
  const rows = snapshot.products.flatMap(function optionRows(product) {
    const money = (minor: number): string =>
      formatMoneyMinor(Math.round(minor), product.currency);
    return calculateProductOptions(
      snapshot.state.overview.options,
      product.productId,
      snapshot.calculation,
    ).map((option) => [
      product.productId,
      product.productTitle,
      option.groupName,
      option.name,
      money(option.priceDeltaMinor),
      money(option.netPriceDeltaMinor),
      option.lines
        .map(
          (line) =>
            `${line.kind === "add" ? "+" : "−"}${formatCostQuantity(line.quantity, line.unit)} ${line.name} ${line.costMinor === null ? "no cost" : money(line.costMinor)}`,
        )
        .join("; ") || "no stock change",
      money(option.costDeltaMinor),
      money(option.contributionDeltaMinor),
      String(option.missingCostItemIds.length),
    ]);
  });
  if (rows.length === 0) return [];
  return [
    {
      title: "Options of the products in view",
      facts: [],
      table: {
        columns: [
          "Product id",
          "Product",
          "Option group",
          "Option",
          "Price change",
          "Net price change",
          "Stock lines",
          "Cost change",
          "Contribution change",
          "Supplies with no cost",
        ],
        rows,
        totalRows: rows.length,
      },
    },
  ];
}

function viewSection(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const state = snapshot.state;
  const facts: PortalPageViewFact[] = [
    { label: "Open tab", value: TAB_TITLES[state.tab] },
    {
      label: "Category filter",
      value: state.sectionFilter === "all" ? "All" : state.sectionFilter,
    },
    { label: "Search", value: state.search.trim() || "(none)" },
    {
      label: "Unsaved changes",
      value: snapshot.unsaved
        ? "Yes: the values below include edits that are not saved"
        : "No: the values below match the saved plan",
    },
  ];
  if (snapshot.selectedProduct !== null)
    facts.push({
      label: state.bomOpen ? "BOM Inspector open for" : "Selected product",
      value: snapshot.selectedProduct.productTitle,
    });
  return { title: "Page state", facts, table: null };
}

function scenarioSection(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const assumptions = snapshot.projected.assumptions;
  const measured = snapshot.state.overview.measuredWaste;
  const currency = snapshot.calculation.summary.currency;
  return {
    title: "Scenario inputs",
    facts: [
      {
        label: "Demand preset",
        value: PRESET_TITLES[snapshot.projected.preset],
      },
      {
        label: "Shelf waste (spoil)",
        value: `${assumptions.bakeShelfWastePct}%`,
      },
      { label: "Prep reject", value: `${assumptions.prepRejectPct}%` },
      { label: "Channel fee", value: `${assumptions.channelFeeBps / 100}%` },
      { label: "Included tax", value: `${assumptions.includedTaxBps / 100}%` },
      {
        label: "7d bulk tiers",
        value: assumptions.applyBulkTiers ? "On" : "Off",
      },
      {
        label: "Operating days per month",
        value: String(assumptions.operatingDaysPerMonth),
      },
      {
        label: "Daily labor",
        value: formatMoneyMinor(snapshot.projected.dailyLaborMinor, currency),
      },
      {
        label: "Daily rent",
        value: formatMoneyMinor(snapshot.projected.dailyRentMinor, currency),
      },
      {
        label: "Measured 30d shelf waste",
        value:
          measured.measuredShelfWastePct === null
            ? "none recorded"
            : `${measured.measuredShelfWastePct.toFixed(1)}%`,
      },
      {
        label: "Measured 30d batch reject",
        value:
          measured.measuredBatchRejectPct === null
            ? "none recorded"
            : `${measured.measuredBatchRejectPct.toFixed(1)}%`,
      },
    ],
    table: null,
  };
}

function summarySection(
  calculation: BakeryCostCalculation,
): PortalPageViewSection {
  const summary = calculation.summary;
  const money = (minor: number): string =>
    formatMoneyMinor(minor, summary.currency);
  return {
    title: "Totals for the whole plan",
    facts: [
      { label: "Units sold per day", value: String(summary.dailyUnitsSold) },
      {
        label: "Daily gross revenue",
        value: money(summary.dailyGrossRevenueMinor),
      },
      {
        label: "Daily included tax",
        value: money(summary.dailyIncludedTaxMinor),
      },
      {
        label: "Daily ingredient spend",
        value: money(summary.dailyIngredientSpendMinor),
      },
      {
        label: "Daily packaging spend",
        value: money(summary.dailyPackagingSpendMinor),
      },
      {
        label: "Daily waste spend",
        value: money(summary.dailyWasteSpendMinor),
      },
      {
        label: "Daily channel fees",
        value: money(summary.dailyChannelFeeMinor),
      },
      {
        label: "Daily net contribution",
        value: money(summary.dailyNetContributionMinor),
      },
      { label: "Net margin", value: percent(summary.netMarginPct) },
      { label: "Net margin ex tax", value: percent(summary.netMarginExTaxPct) },
      { label: "Daily fixed costs", value: money(summary.dailyFixedCostMinor) },
      {
        label: "Daily operating profit",
        value: money(summary.dailyOperatingProfitMinor),
      },
      { label: "Operating margin", value: percent(summary.operatingMarginPct) },
      {
        label: "Break-even units per day",
        value:
          summary.breakEvenUnitsPerDay === null
            ? "not reachable"
            : String(summary.breakEvenUnitsPerDay),
      },
      {
        label: "Monthly gross revenue",
        value: money(summary.monthlyGrossRevenueMinor),
      },
      {
        label: "Monthly operating profit",
        value: money(summary.monthlyOperatingProfitMinor),
      },
      {
        label: "Bulk tiers unlocked",
        value: String(summary.unlockedBulkTierCount),
      },
      {
        label: "Daily bulk tier savings",
        value: money(summary.dailyTierSavingsMinor),
      },
      {
        label: "Supplies with no cost",
        value: String(summary.missingSupplyCostCount),
      },
      {
        label: "Supplies needing reorder (<4d)",
        value: String(
          calculation.supplies.filter((supply) => supply.reorderSuggested)
            .length,
        ),
      },
    ],
    table: null,
  };
}

function tableSection(snapshot: CostsPageSnapshot): PortalPageViewSection {
  switch (snapshot.state.tab) {
    case "recipes":
      return snapshot.state.recipesView === "all"
        ? allRecipesTable(snapshot)
        : recipeLinesTable(snapshot);
    case "margins":
      return marginsTable(snapshot);
    case "pricing":
      return pricingTable(snapshot);
    case "weekly":
      return weeklyTable(snapshot);
    case "actuals":
      return actualsTable(snapshot);
    case "forecast":
      return forecastTable(snapshot);
    case "supplies":
      return suppliesTable(snapshot);
  }
}

function forecastTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const forecast = snapshot.forecast;
  const currency = snapshot.calculation.summary.currency;
  const money = (minor: number): string => formatMoneyMinor(minor, currency);
  if (forecast === undefined) {
    return {
      title: "12-week P&L & cash table",
      facts: [],
      table: null,
    };
  }
  const s = forecast.summary;
  const facts: PortalPageViewFact[] = [
    { label: "Opening bank cash", value: money(s.openingCashMinor) },
    { label: "Demand curve", value: s.demandCurve },
    { label: "Supplier terms", value: s.supplierTerms },
    {
      label: "Extra shift threshold",
      value: `${s.extraShiftThresholdPct}% (${money(s.extraShiftWeeklyMinor)}/wk)`,
    },
    { label: "Equipment capex", value: money(s.capexMinor) },
    { label: "12w projected sales", value: money(s.totalGrossSalesMinor) },
    {
      label: "12w operating profit",
      value: `${money(s.totalOperatingProfitMinor)} (${percent(s.operatingMarginPct)})`,
    },
    {
      label: "Lowest cash trough",
      value: `${money(s.lowestCashMinor)} on ${s.lowestCashWeekCode} (${s.lowestCashReason})`,
    },
    {
      label: "Ending bank cash (W12)",
      value: `${money(s.endingCashMinor)} (build ${money(s.netCashBuildMinor)})`,
    },
    ...(s.capexPaybackWeeks !== null
      ? [{ label: "Capex payback", value: `${s.capexPaybackWeeks} weeks` }]
      : []),
  ];
  const rows = forecast.weeks.map((wk) => [
    wk.shortLabel,
    `${wk.demandIndexPct}%`,
    String(wk.plannedUnits),
    money(wk.grossSalesMinor),
    money(wk.cogsMinor),
    money(wk.wasteTaxFeeMinor),
    money(wk.grossContributionMinor),
    wk.extraShiftActive
      ? `${money(wk.laborMinor)} (+shift)`
      : money(wk.laborMinor),
    money(wk.accrualRentMinor),
    money(wk.operatingProfitMinor),
    money(wk.endingCashMinor),
  ]);
  return {
    title: "12-week P&L & cash table",
    facts,
    table: {
      columns: [
        "Week",
        "Demand idx",
        "Units",
        "Gross sales",
        "COGS",
        "Waste + tax + fees",
        "Gross contrib",
        "Labor",
        "Rent",
        "Operating profit",
        "Ending cash",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

function actualsTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const actuals = snapshot.actuals;
  const rowsSource = snapshot.actualsRows ?? actuals?.products ?? [];
  const currency = snapshot.calculation.summary.currency;
  const money = (minor: number): string => formatMoneyMinor(minor, currency);
  const facts: PortalPageViewFact[] =
    actuals === undefined
      ? []
      : [
          { label: "Window", value: `${actuals.windowDays}d` },
          {
            label: "Orders in window",
            value: `${actuals.summary.orderCount} (${actuals.summary.posOrderCount} POS · ${actuals.summary.onlineOrderCount} online)`,
          },
          {
            label: "Actual net sales",
            value: money(actuals.summary.actualNetSalesMinor),
          },
          {
            label: "Realized COGS (invoices)",
            value: money(actuals.summary.actualCogsMinor),
          },
          {
            label: "Realized bake & shelf waste",
            value: money(actuals.summary.actualWasteMinor),
          },
          {
            label: "Realized operating profit",
            value: `${money(actuals.summary.actualOperatingProfitMinor)} (Δ ${money(actuals.summary.operatingProfitDeltaMinor)})`,
          },
          ...actuals.drivers.slice(0, 4).map((driver, idx) => ({
            label: `Margin bridge #${idx + 1}`,
            value: `${driver.label} (${money(driver.profitImpactMinor)})`,
          })),
        ];
  const rows = rowsSource.map((row) => [
    row.productId,
    row.productTitle,
    String(row.plannedUnits),
    String(row.actualUnitsSold),
    String(row.volumeDeltaUnits),
    money(row.theoreticalUnitCogsMinor),
    money(row.actualUnitCogsMinor),
    row.actualWastePct === null
      ? `${row.plannedWastePct}% -> -`
      : `${row.plannedWastePct}% -> ${row.actualWastePct}%`,
    row.actualMarginPct === null
      ? `(plan ${percent(row.plannedMarginPct)})`
      : `${percent(row.actualMarginPct)} (plan ${percent(row.plannedMarginPct)})`,
    money(row.profitDeltaMinor),
    row.primaryNote,
  ]);
  return {
    title: "Plan vs actuals table (rows in view)",
    facts,
    table: {
      columns: [
        "Product id",
        "Product",
        "Plan units",
        "Actual units",
        "Volume delta",
        "Theo COGS",
        "Actual COGS",
        "Waste (Plan -> Actual)",
        "Actual margin",
        "Profit delta",
        "Note",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

function marginsTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const rows = snapshot.products.map(function marginRow(product) {
    const money = (minor: number): string =>
      formatMoneyMinor(minor, product.currency);
    return [
      product.productId,
      product.productTitle,
      product.productType,
      product.recipeName ?? "no recipe linked",
      String(product.dailyTargetUnits),
      String(product.batchesPerDay),
      `${product.effectiveSpoilagePct}%`,
      money(product.grossPriceMinor),
      money(product.ingredientUnitCostMinor),
      money(product.packagingUnitCostMinor),
      money(product.wasteAndSurplusUnitMinor),
      money(product.channelFeeMinor),
      money(product.allInUnitCostMinor),
      money(product.netContributionUnitMinor),
      percent(product.netMarginPct),
      money(product.dailyNetContributionMinor),
      String(product.missingCostItemIds.length),
    ];
  });
  return {
    title: "Product margins table (rows in view)",
    facts: [],
    table: {
      columns: [
        "Product id",
        "Product",
        "Category",
        "Recipe",
        "Units per day",
        "Runs per day",
        "Spoil",
        "Price",
        "Ingredients per unit",
        "Packaging per unit",
        "Waste per unit",
        "Channel fee per unit",
        "All-in cost per unit",
        "Net contribution per unit",
        "Net margin",
        "Daily net contribution",
        "Supplies with no cost",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

/**
 * The Recipes stage with one recipe open: the cost of each line of the
 * selected product. A recipe line names its draft cell, so the chat can
 * change the quantity with costs_sheet_edit; Save changes saves a new revision
 * of the recipe.
 */
function recipeLinesTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const product = snapshot.selectedProduct;
  if (product === null)
    return {
      title: "Recipe lines (no product in view)",
      facts: [],
      table: null,
    };
  const money = (minor: number): string =>
    formatMoneyMinor(minor, product.currency);
  const piece = (minor: number): string =>
    `${money(minor)} (${percent(sharePct(minor, product.grossPriceMinor))})`;
  const facts: PortalPageViewFact[] = [
    {
      label: "Product",
      value: `${product.productTitle} (${product.productId})`,
    },
    {
      label: "Recipe",
      value:
        product.recipeId === null
          ? "no recipe linked"
          : `${product.recipeName ?? product.recipeId} (${product.recipeId}, revision ${product.recipeRevision ?? "?"})`,
    },
    { label: "Pieces a batch", value: String(product.batchYield) },
    { label: "Batches a day", value: String(product.batchesPerDay) },
    { label: "Sold a day", value: String(product.dailyTargetUnits) },
    { label: "Price", value: money(product.grossPriceMinor) },
    {
      label: "Ingredients a piece",
      value: piece(product.ingredientUnitCostMinor),
    },
    {
      label: "Packaging a piece",
      value: piece(product.packagingUnitCostMinor),
    },
    {
      label: "Unsold pieces a piece",
      value: piece(product.wasteAndSurplusUnitMinor),
    },
    {
      label: "Tax and fees a piece",
      value: piece(product.includedTaxMinor + product.channelFeeMinor),
    },
    {
      label: "Margin a piece",
      value: `${money(product.netContributionUnitMinor)} (${percent(product.netMarginPct)})`,
    },
    { label: "Profit a day", value: money(product.dailyNetContributionMinor) },
  ];
  const rows = [...product.bomLines]
    .sort((first, second) => second.costPerBatchMinor - first.costPerBatchMinor)
    .map(function recipeLineRow(line) {
      return [
        line.inventoryItemId,
        line.name,
        line.source === "recipe" ? "Recipe" : "Packaging, not in the recipe",
        formatCostQuantity(line.quantityPerBatch, line.unit),
        rateOfLine(
          line.effectiveRatePerBaseUnitMinor,
          line.baseUnit,
          product.currency,
        ),
        line.costSource,
        money(line.costPerBatchMinor),
        `${line.shareOfBomPct.toFixed(1)}%`,
        money(line.costPerUnitMinor),
        line.source === "recipe" && product.recipeId !== null
          ? recipeInputCellKey(product.recipeId, line.inventoryItemId)
          : "(not editable here)",
      ];
    });
  return {
    title: `Recipe lines of ${product.productTitle}`,
    facts,
    table: {
      columns: [
        "Item id",
        "Ingredient",
        "Line",
        "In a batch",
        "Price",
        "Price source",
        "Cost a batch",
        "Share of the cost",
        "Cost a piece",
        "Quantity cell",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

/**
 * The Recipes stage with all recipes: for each product, where its price goes
 * and its costliest line.
 */
function allRecipesTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const rows = snapshot.products.map(function recipeRow(product) {
    const money = (minor: number): string =>
      formatMoneyMinor(minor, product.currency);
    const costliest = product.bomLines.reduce<
      (typeof product.bomLines)[number] | null
    >(
      (best, line) =>
        best === null || line.costPerUnitMinor > best.costPerUnitMinor
          ? line
          : best,
      null,
    );
    return [
      product.productId,
      product.productTitle,
      product.recipeName ?? "no recipe linked",
      money(product.ingredientUnitCostMinor + product.packagingUnitCostMinor),
      money(product.wasteAndSurplusUnitMinor),
      money(product.includedTaxMinor + product.channelFeeMinor),
      money(product.grossPriceMinor),
      `${money(product.netContributionUnitMinor)} (${percent(product.netMarginPct)})`,
      String(product.dailyTargetUnits),
      money(product.dailyNetContributionMinor),
      costliest === null
        ? "none"
        : `${costliest.name} ${money(costliest.costPerUnitMinor)}`,
    ];
  });
  return {
    title: "All recipes: where the price of one piece goes",
    facts: [],
    table: {
      columns: [
        "Product id",
        "Product",
        "Recipe",
        "Cost of one piece",
        "Unsold pieces a piece",
        "Tax and fees a piece",
        "Price",
        "Margin a piece",
        "Sold a day",
        "Profit a day",
        "Costliest line a piece",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

function sharePct(part: number, whole: number): number {
  return whole === 0 ? 0 : (part / whole) * 100;
}

/** The price of a recipe line per kg, per L or each. */
function rateOfLine(
  rate: number | null,
  baseUnit: CostUnit,
  currency: string,
): string {
  if (rate === null) return "no price";
  if (baseUnit === "gram")
    return `${formatMoneyMinor(Math.round(rate * 1000), currency)} / kg`;
  if (baseUnit === "milliliter")
    return `${formatMoneyMinor(Math.round(rate * 1000), currency)} / L`;
  return `${formatMoneyMinor(Math.round(rate), currency)} / ${baseUnit}`;
}

/** The price test (Plan 109): the best price of each product in view. */
function pricingTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const rows = snapshot.products.flatMap(function priceTestRow(product) {
    const sensitivity =
      snapshot.projected.priceSensitivities[product.productId] ?? "normal";
    const test = calculateProductPriceTest({
      engine: snapshot.engine,
      base: snapshot.calculation,
      productId: product.productId,
      sensitivity,
      detail: "best",
    });
    if (test === null) return [];
    const money = (minor: number): string =>
      formatMoneyMinor(Math.round(minor), product.currency);
    return [
      [
        product.productId,
        product.productTitle,
        money(test.current.priceMinor),
        money(test.best.priceMinor),
        `${money(test.goodLowMinor)} to ${money(test.goodHighMinor)}`,
        String(test.current.dailyUnits),
        String(test.best.dailyUnits),
        sensitivity,
        money(test.current.profitMinor),
        money(test.best.profitMinor),
        money(test.profitChangeMinor),
      ],
    ];
  });
  return {
    title: "Price test table (rows in view)",
    facts: [
      {
        label: "Based on",
        value: `Estimate: units follow a line through the planned price and units. Sales fall levels: little ${PRICE_SENSITIVITY_ELASTICITY.little}, normal ${PRICE_SENSITIVITY_ELASTICITY.normal}, a_lot ${PRICE_SENSITIVITY_ELASTICITY.a_lot}. The profit includes the change to the other products (bulk tiers).`,
      },
      {
        label: "Change a level",
        value:
          "costs_sheet_edit the cell product:<productId>:sensitivity to little, normal, a_lot or default",
      },
    ],
    table: {
      columns: [
        "Product id",
        "Product",
        "Price now",
        "Best price",
        "Within 2% of the best profit",
        "Units per day now",
        "Units per day at the best price",
        "Sales fall",
        "Daily profit now",
        "Daily profit at the best price",
        "Daily profit change",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

function weeklyTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const rows = snapshot.products.map(function weekRow(product) {
    return [
      product.productId,
      product.productTitle,
      ...product.weekUnits.map(String),
      String(product.sevenDayUnits),
      String(product.sevenDayBatches),
      formatMoneyMinor(product.sevenDayGrossRevenueMinor, product.currency),
      formatMoneyMinor(product.sevenDayNetContributionMinor, product.currency),
    ];
  });
  return {
    title: "Mon–Sun plan table (rows in view)",
    facts: [],
    table: {
      columns: [
        "Product id",
        "Product",
        ...WEEKDAYS,
        "7d units",
        "7d batches",
        "7d gross revenue",
        "7d net contribution",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

function suppliesTable(snapshot: CostsPageSnapshot): PortalPageViewSection {
  const usage = new Map(
    snapshot.calculation.supplies.map((supply) => [
      supply.inventoryItemId,
      supply,
    ]),
  );
  const rows = snapshot.supplies.map(function supplyRow(item) {
    const terms = item.costTerms;
    const used = usage.get(item.id);
    const coverageText =
      used === undefined || used.onHandBaseQuantity === null
        ? "uncounted"
        : used.daysOfSupply !== null
          ? used.reorderSuggested
            ? `${used.daysOfSupply.toFixed(1)}d left (reorder)`
            : `${used.daysOfSupply.toFixed(1)}d on hand`
          : formatCostQuantity(used.onHandBaseQuantity, item.baseUnit);
    return [
      item.name,
      item.merchantCode,
      item.category,
      terms === null
        ? "no cost"
        : `${formatCostQuantity(terms.packQuantity, terms.packUnit)} for ${formatMoneyMinor(terms.packPriceMinor, terms.currency)}`,
      terms?.bulkTier == null
        ? "none"
        : `${formatCostQuantity(terms.bulkTier.packQuantity, terms.packUnit)} for ${formatMoneyMinor(terms.bulkTier.packPriceMinor, terms.currency)} from ${formatCostQuantity(terms.bulkTier.min7dQuantity, item.baseUnit)} per 7d`,
      used === undefined
        ? "not used"
        : formatCostQuantity(used.sevenDayBaseUsage, item.baseUnit),
      coverageText,
      String(used?.usedInProductCount ?? 0),
      used === undefined ? "no" : used.bulkUnlocked ? "yes" : "no",
      used === undefined || terms === null
        ? "-"
        : formatMoneyMinor(used.dailySpendMinor, terms.currency),
    ];
  });
  return {
    title: "Supplier pack prices table (rows in view)",
    facts: [],
    table: {
      columns: [
        "Supply",
        "Code",
        "Category",
        "Pack",
        "Bulk tier",
        "7d usage",
        "Stock coverage",
        "Used in SKUs",
        "Bulk unlocked",
        "Daily spend",
      ],
      rows,
      totalRows: rows.length,
    },
  };
}

function percent(value: number): string {
  return `${Math.round(value * 100) / 100}%`;
}
