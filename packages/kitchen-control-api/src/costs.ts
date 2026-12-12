import { Type, type Static } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  PositiveInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import { recipeRevisionResourceSchema } from "@kiji-kinetics/commerce-contracts/records/api-food-service";
import {
  COST_SCENARIO_LIMITS,
  evaluateCostFormula,
  isCostFormulaColumn,
  isValidCostFormulaString,
} from "./costs-formulas.ts";
import { costForecastPlanSchema } from "./costs-forecast.ts";
import { costProductOptionsSchema } from "./costs-options.ts";
import {
  channelFeeOfGrossMinor,
  currencyMinorDigits,
  includedTaxOfGrossMinor,
} from "./costs-price.ts";
export { currencyMinorDigits };
import type { PriceSensitivity } from "./costs-sensitivity.ts";
import {
  madeItems,
  partBatches,
  partCostRates,
  partUsers,
} from "./recipe-parts.ts";
export * from "./costs-formulas.ts";

const text = Type.String({ minLength: 1 });
const nullableText = Type.Union([text, Type.Null()]);
const revision = PositiveInteger;
const nonNegativeInt = NonNegativeInteger;

const costUnitSchema = Type.Union([
  Type.Literal("each"),
  Type.Literal("gram"),
  Type.Literal("kilogram"),
  Type.Literal("milliliter"),
  Type.Literal("liter"),
]);

export type CostUnit = Static<typeof costUnitSchema>;

const supplyCostBulkTierSchema = Type.Object({
  min7dQuantity: Type.Number({ exclusiveMinimum: 0 }),
  packQuantity: Type.Number({ exclusiveMinimum: 0 }),
  packPriceMinor: nonNegativeInt,
});

export type SupplyCostBulkTier = Static<typeof supplyCostBulkTierSchema>;

const supplyCostTermsSchema = Type.Object({
  entryId: text,
  entryRevision: revision,
  currency: text,
  packQuantity: Type.Number({ exclusiveMinimum: 0 }),
  packUnit: costUnitSchema,
  packPriceMinor: nonNegativeInt,
  supplierId: nullableText,
  bulkTier: Type.Union([supplyCostBulkTierSchema, Type.Null()]),
  notes: nullableText,
});

export type SupplyCostTerms = Static<typeof supplyCostTermsSchema>;

const supplyCostItemSchema = Type.Object({
  id: text,
  merchantCode: Type.String(),
  name: text,
  category: Type.Union([
    Type.Literal("ingredient"),
    Type.Literal("packaging"),
    Type.Literal("finished_good"),
    Type.Literal("operating_supply"),
  ]),
  baseUnit: costUnitSchema,
  lifecycle: Type.Union([Type.Literal("active"), Type.Literal("inactive")]),
  costTerms: Type.Union([supplyCostTermsSchema, Type.Null()]),
  onHandQuantity: Type.Optional(
    Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  ),
});

export type SupplyCostItem = Static<typeof supplyCostItemSchema>;

const directPackagingInputSchema = Type.Object({
  inventoryItemId: text,
  quantity: Type.Object({
    amount: PositiveInteger,
    scale: nonNegativeInt,
    unit: costUnitSchema,
  }),
});

const costProductLinkSchema = Type.Object({
  productId: text,
  productTitle: text,
  productType: Type.String(),
  variantId: text,
  variantTitle: text,
  offerId: text,
  offerRevision: revision,
  priceMinor: nonNegativeInt,
  currency: text,
  fulfillmentKind: Type.Union([
    Type.Literal("stocked"),
    Type.Literal("prepared"),
  ]),
  recipeId: nullableText,
  finishedGoodItemId: nullableText,
  directPackagingInputs: Type.Array(directPackagingInputSchema),
  defaultDailyUnits: nonNegativeInt,
  imageUrl: Type.Optional(nullableText),
});

export type CostProductLink = Static<typeof costProductLinkSchema>;

const weekUnitsSchema = Type.Tuple([
  nonNegativeInt,
  nonNegativeInt,
  nonNegativeInt,
  nonNegativeInt,
  nonNegativeInt,
  nonNegativeInt,
  nonNegativeInt,
]);

export type WeekUnits = Static<typeof weekUnitsSchema>;

const productCostFormulasSchema = Type.Record(
  textLimit(Type.String({ minLength: 1, maxLength: 24 })),
  textLimit(Type.String({ minLength: 1, maxLength: 160 })),
);

const productCostPlanEntrySchema = Type.Object({
  productId: text,
  weekUnits: weekUnitsSchema,
  spoilBps: Type.Union([
    Type.Integer({ minimum: 0, maximum: 9_500 }),
    Type.Null(),
  ]),
  cogsOverrideMinor: Type.Optional(
    Type.Union([nonNegativeInt, Type.Null()]),
  ),
  wasteOverrideMinor: Type.Optional(
    Type.Union([nonNegativeInt, Type.Null()]),
  ),
  formulas: Type.Optional(productCostFormulasSchema),
  /** Plan 109: how much sales fall when the price rises; null is `normal`. */
  priceSensitivity: Type.Optional(
    Type.Union([
      Type.Literal("little"),
      Type.Literal("normal"),
      Type.Literal("a_lot"),
      Type.Null(),
    ]),
  ),
});

export type ProductCostPlanEntry = Static<typeof productCostPlanEntrySchema>;

// The schema's levels are the levels of `costs-sensitivity.ts`.
type SchemaSensitivity = NonNullable<ProductCostPlanEntry["priceSensitivity"]>;
const SENSITIVITY_LEVELS_MATCH: [SchemaSensitivity] extends [PriceSensitivity]
  ? [PriceSensitivity] extends [SchemaSensitivity]
    ? true
    : never
  : never = true;
void SENSITIVITY_LEVELS_MATCH;

const organisationCostPlanSchema = Type.Object({
  revision: Type.Union([revision, Type.Null()]),
  dailyLaborMinor: nonNegativeInt,
  dailyRentMinor: nonNegativeInt,
  products: Type.Array(productCostPlanEntrySchema),
  forecast: Type.Optional(costForecastPlanSchema),
});

export type OrganisationCostPlan = Static<typeof organisationCostPlanSchema>;

const measuredWasteSummarySchema = Type.Object({
  windowDays: revision,
  stockedUnitsProduced: Type.Number({ minimum: 0 }),
  stockedUnitsWasted: Type.Number({ minimum: 0 }),
  measuredShelfWastePct: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  plannedBatchUnits: Type.Number({ minimum: 0 }),
  actualBatchUnits: Type.Number({ minimum: 0 }),
  measuredBatchRejectPct: Type.Union([
    Type.Number({ minimum: 0 }),
    Type.Null(),
  ]),
  supplyLossMovementsCount: nonNegativeInt,
});

export type MeasuredWasteSummary = Static<typeof measuredWasteSummarySchema>;

const costValuationBasisSchema = Type.Union([
  Type.Literal("standing"),
  Type.Literal("fifo_lot"),
  Type.Literal("weighted_lot"),
]);

export type CostValuationBasis = Static<typeof costValuationBasisSchema>;

const supplyLotInvoiceCostSchema = Type.Object({
  source: Type.Union([
    Type.Literal("lot_invoice"),
    Type.Literal("supplier_payable"),
  ]),
  invoiceReference: nullableText,
  supplierId: nullableText,
  currency: text,
  invoicedQuantity: Type.Number({ exclusiveMinimum: 0 }),
  invoicedUnit: costUnitSchema,
  invoiceTotalMinor: nonNegativeInt,
  revision: revision,
});

export type SupplyLotInvoiceCost = Static<typeof supplyLotInvoiceCostSchema>;

const supplyLotCostSchema = Type.Object({
  id: text,
  inventoryItemId: text,
  locationId: text,
  lotCode: text,
  receivedAt: text,
  expiresAt: nullableText,
  receivedQuantity: Type.Number({ minimum: 0 }),
  remainingQuantity: Type.Number({ minimum: 0 }),
  baseUnit: costUnitSchema,
  lifecycle: Type.Union([
    Type.Literal("active"),
    Type.Literal("depleted"),
    Type.Literal("expired"),
  ]),
  sourceMovementId: text,
  receiptId: nullableText,
  purchaseRequestId: nullableText,
  invoiceCost: Type.Union([supplyLotInvoiceCostSchema, Type.Null()]),
});

export type SupplyLotCost = Static<typeof supplyLotCostSchema>;

const actualsWindowDaysSchema = Type.Union([
  Type.Literal(7),
  Type.Literal(30),
]);

export type ActualsWindowDays = Static<typeof actualsWindowDaysSchema>;

const productActualsObservationSchema = Type.Object({
  productId: text,
  unitsSold: Type.Number({ minimum: 0 }),
  posUnitsSold: Type.Number({ minimum: 0 }),
  onlineUnitsSold: Type.Number({ minimum: 0 }),
  grossSalesMinor: Type.Number({ minimum: 0 }),
  includedTaxMinor: Type.Number({ minimum: 0 }),
  batchCount: nonNegativeInt,
  plannedBatchUnits: Type.Number({ minimum: 0 }),
  actualBatchUnits: Type.Number({ minimum: 0 }),
  stockedUnitsProduced: Type.Number({ minimum: 0 }),
  stockedUnitsWasted: Type.Number({ minimum: 0 }),
});

export type ProductActualsObservation = Static<
  typeof productActualsObservationSchema
>;

const supplyActualLossObservationSchema = Type.Object({
  inventoryItemId: text,
  movementCount: nonNegativeInt,
  wastedBaseQuantity: Type.Number({ minimum: 0 }),
});

export type SupplyActualLossObservation = Static<
  typeof supplyActualLossObservationSchema
>;

const costsActualsWindowSnapshotSchema = Type.Object({
  windowDays: actualsWindowDaysSchema,
  windowStartAt: text,
  windowEndAt: text,
  orderCount: nonNegativeInt,
  posOrderCount: nonNegativeInt,
  onlineOrderCount: nonNegativeInt,
  grossSalesMinor: Type.Number({ minimum: 0 }),
  includedTaxMinor: Type.Number({ minimum: 0 }),
  refundsMinor: Type.Number({ minimum: 0 }),
  settledPayablesMinor: Type.Number({ minimum: 0 }),
  openPayablesMinor: Type.Number({ minimum: 0 }),
  payableCount: nonNegativeInt,
  products: Type.Array(productActualsObservationSchema),
  supplyLosses: Type.Array(supplyActualLossObservationSchema),
});

export type CostsActualsWindowSnapshot = Static<
  typeof costsActualsWindowSnapshotSchema
>;

const costsActualsSnapshotSchema = Type.Object({
  windows: Type.Array(costsActualsWindowSnapshotSchema),
});

export type CostsActualsSnapshot = Static<typeof costsActualsSnapshotSchema>;

const costsGoogleSheetLinkSchema = Type.Object({
  spreadsheetId: text,
  spreadsheetUrl: text,
  title: text,
  autoPushOnSave: Type.Boolean(),
  lastPushedAt: nullableText,
  lastPulledAt: nullableText,
  lastSyncError: nullableText,
});

/** The Google Sheet that a person linked to Costs & margins. */
export type CostsGoogleSheetLink = Static<typeof costsGoogleSheetLinkSchema>;

const costsGoogleSheetStatusSchema = Type.Object({
  driveConnected: Type.Boolean(),
  driveAccountEmail: nullableText,
  link: Type.Union([costsGoogleSheetLinkSchema, Type.Null()]),
});

export type CostsGoogleSheetStatus = Static<typeof costsGoogleSheetStatusSchema>;

const costsOverviewSchema = Type.Object({
  ok: Type.Literal(true),
  merchantRevision: nonNegativeInt,
  currency: text,
  canEditPrices: Type.Boolean(),
  defaultIncludedTaxBps: Type.Integer({ minimum: 0, maximum: 10_000 }),
  includedTaxSource: Type.Union([
    Type.Literal("checkout_profile"),
    Type.Literal("orders"),
    Type.Literal("jpy_food_default"),
    Type.Literal("none"),
  ]),
  recipes: Type.Array(recipeRevisionResourceSchema),
  items: Type.Array(supplyCostItemSchema),
  products: Type.Array(costProductLinkSchema),
  measuredWaste: measuredWasteSummarySchema,
  costPlan: organisationCostPlanSchema,
  lots: Type.Optional(Type.Array(supplyLotCostSchema)),
  actuals: Type.Optional(costsActualsSnapshotSchema),
  googleSheet: Type.Optional(costsGoogleSheetStatusSchema),
  /** Plan 108 phase 3: the options of each product that a café menu sells. */
  options: Type.Optional(Type.Array(costProductOptionsSchema)),
});

export type CostsOverview = Static<typeof costsOverviewSchema>;

const supplyCostWriteSchema = Type.Object({
  merchantRevision: nonNegativeInt,
  requestedAt: text,
  inventoryItemId: text,
  expectedEntryRevision: Type.Union([revision, Type.Null()]),
  currency: text,
  packQuantity: Type.Number({ exclusiveMinimum: 0 }),
  packUnit: costUnitSchema,
  packPriceMinor: nonNegativeInt,
  supplierId: nullableText,
  bulkTier: Type.Union([supplyCostBulkTierSchema, Type.Null()]),
  notes: nullableText,
});

export type SupplyCostWrite = Static<typeof supplyCostWriteSchema>;

const lotCostLineWriteSchema = Type.Object({
  lotId: text,
  inventoryItemId: text,
  expectedRevision: Type.Union([revision, Type.Null()]),
  currency: text,
  invoicedQuantity: Type.Number({ exclusiveMinimum: 0 }),
  invoicedUnit: costUnitSchema,
  invoiceTotalMinor: nonNegativeInt,
  invoiceReference: text,
  supplierId: nullableText,
});

export type LotCostLineWrite = Static<typeof lotCostLineWriteSchema>;

const lotCostWriteSchema = Type.Object({
  kind: Type.Literal("save_lot_cost"),
  merchantRevision: nonNegativeInt,
  requestedAt: text,
  lotId: text,
  inventoryItemId: text,
  expectedRevision: Type.Union([revision, Type.Null()]),
  currency: text,
  invoicedQuantity: Type.Number({ exclusiveMinimum: 0 }),
  invoicedUnit: costUnitSchema,
  invoiceTotalMinor: nonNegativeInt,
  invoiceReference: text,
  supplierId: nullableText,
});

type LotCostWrite = Static<typeof lotCostWriteSchema>;

const offerPriceWriteSchema = Type.Object({
  offerId: text,
  expectedOfferRevision: revision,
  currency: text,
  priceMinor: nonNegativeInt,
});

export type OfferPriceWrite = Static<typeof offerPriceWriteSchema>;

const costPlanWriteSchema = Type.Object({
  expectedPlanRevision: Type.Union([revision, Type.Null()]),
  dailyLaborMinor: nonNegativeInt,
  dailyRentMinor: nonNegativeInt,
  products: Type.Array(productCostPlanEntrySchema),
  forecast: Type.Optional(costForecastPlanSchema),
});

export type CostPlanWrite = Static<typeof costPlanWriteSchema>;

const supplyCostLineWriteSchema = Type.Object({
  inventoryItemId: text,
  expectedEntryRevision: Type.Union([revision, Type.Null()]),
  currency: text,
  packQuantity: Type.Number({ exclusiveMinimum: 0 }),
  packUnit: costUnitSchema,
  packPriceMinor: nonNegativeInt,
  supplierId: nullableText,
  bulkTier: Type.Union([supplyCostBulkTierSchema, Type.Null()]),
  notes: nullableText,
});

export type SupplyCostLineWrite = Static<typeof supplyCostLineWriteSchema>;

/**
 * New quantities of the inputs of one recipe (Plan 109). The save makes a new
 * revision of the recipe with the same name, output and other inputs.
 */
const recipeQuantityWriteSchema = Type.Object({
  recipeId: text,
  expectedRecipeRevision: revision,
  inputs: Type.Array(directPackagingInputSchema, { minItems: 1 }),
});

export type RecipeQuantityWrite = Static<typeof recipeQuantityWriteSchema>;

const costsSheetWriteSchema = Type.Object({
  kind: Type.Literal("save_sheet"),
  merchantRevision: nonNegativeInt,
  requestedAt: text,
  planWrite: Type.Union([costPlanWriteSchema, Type.Null()]),
  priceWrites: Type.Array(offerPriceWriteSchema),
  supplyWrites: Type.Array(supplyCostLineWriteSchema),
  lotWrites: Type.Optional(Type.Array(lotCostLineWriteSchema)),
  recipeWrites: Type.Optional(Type.Array(recipeQuantityWriteSchema)),
});

export type CostsSheetWrite = Static<typeof costsSheetWriteSchema>;

const costsSheetWriteResultSchema = Type.Object({
  ok: Type.Literal(true),
  merchantRevision: nonNegativeInt,
  planRevision: Type.Union([revision, Type.Null()]),
  updatedOfferCount: nonNegativeInt,
  updatedSupplyCount: nonNegativeInt,
  updatedLotCount: Type.Optional(nonNegativeInt),
  updatedRecipeCount: Type.Optional(nonNegativeInt),
  googleSheetPushed: Type.Optional(Type.Boolean()),
  googleSheetSyncError: Type.Optional(nullableText),
});

export type CostsSheetWriteResult = Static<typeof costsSheetWriteResultSchema>;

/** The records of a refused sheet save that saved before the refusal. */
const costsSheetSavedSchema = Type.Object({
  offerIds: Type.Array(text),
  inventoryItemIds: Type.Array(text),
  recipeIds: Type.Optional(Type.Array(text)),
});

export type CostsSheetSaved = Static<typeof costsSheetSavedSchema>;

const costsSheetRefusalSchema = Type.Object({
  ok: Type.Literal(false),
  error: text,
  detail: Type.Optional(text),
  saved: costsSheetSavedSchema,
});

const decodeOverview = recordParser(costsOverviewSchema);
const decodeSupplyWrite = recordParser(supplyCostWriteSchema);
const decodeLotCostWrite = recordParser(lotCostWriteSchema);
const decodeSheetWrite = recordParser(costsSheetWriteSchema);
const decodeSheetWriteResult = recordParser(costsSheetWriteResultSchema);
const decodeSheetRefusal = recordParser(costsSheetRefusalSchema);

const DEFAULT_WEEK_WEIGHTS: readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] = [0.75, 0.8, 0.85, 0.95, 1.1, 1.35, 1.2];

export function parseCostsOverview(value: unknown): CostsOverview {
  const result = decodeOverview(value);
  if (!result.ok) {
    throw new Error("Costs and margins could not be read.");
  }
  return result.value;
}

function validateSupplyLineFields(line: SupplyCostLineWrite): void {
  if (!/^[A-Z]{3}$/u.test(line.currency)) {
    throw new Error("Currency must be a 3-letter ISO code such as JPY.");
  }
  if (!Number.isFinite(line.packQuantity) || line.packQuantity <= 0) {
    throw new Error("Enter a positive pack quantity.");
  }
  if (line.bulkTier !== null) {
    if (
      !Number.isFinite(line.bulkTier.min7dQuantity) ||
      line.bulkTier.min7dQuantity <= 0 ||
      !Number.isFinite(line.bulkTier.packQuantity) ||
      line.bulkTier.packQuantity <= 0
    ) {
      throw new Error("Enter positive 7-day tier quantities.");
    }
  }
}

/** The longest values that a row of bakery_lot_invoice_cost holds. */
export const LOT_INVOICE_LIMITS = Object.freeze({
  id: 160,
  invoiceReference: 120,
  supplierId: 128,
} as const);

const MISSING_INVOICE_REFERENCE = `Enter the supplier invoice reference, 1 to ${LOT_INVOICE_LIMITS.invoiceReference} characters.`;

/**
 * Why one lot invoice line cannot be saved, or null when it can. The person's
 * save, the cost sheet save and lot_cost_save give this reason.
 */
export function lotCostLineProblem(
  line: Pick<
    LotCostLineWrite,
    | "lotId"
    | "inventoryItemId"
    | "currency"
    | "invoicedQuantity"
    | "invoiceReference"
    | "supplierId"
  >,
): string | null {
  if (!/^[A-Z]{3}$/u.test(line.currency))
    return "Currency must be a 3-letter ISO code such as JPY.";
  if (!Number.isFinite(line.invoicedQuantity) || line.invoicedQuantity <= 0)
    return "Enter a positive invoiced quantity.";
  if (
    line.lotId.length > LOT_INVOICE_LIMITS.id ||
    line.inventoryItemId.length > LOT_INVOICE_LIMITS.id
  )
    return `A lot id and an item id have at most ${LOT_INVOICE_LIMITS.id} characters.`;
  if (
    line.invoiceReference.trim().length === 0 ||
    line.invoiceReference.length > LOT_INVOICE_LIMITS.invoiceReference
  )
    return MISSING_INVOICE_REFERENCE;
  if (
    line.supplierId !== null &&
    line.supplierId.length > LOT_INVOICE_LIMITS.supplierId
  )
    return `A supplier id has at most ${LOT_INVOICE_LIMITS.supplierId} characters.`;
  return null;
}

function validateLotCostLineFields(line: LotCostLineWrite): void {
  const problem = lotCostLineProblem(line);
  if (problem !== null) throw new Error(problem);
}

export function parseSupplyCostWrite(value: unknown): SupplyCostWrite {
  const result = decodeSupplyWrite(value);
  if (!result.ok) {
    throw new Error("The supply cost terms are invalid.");
  }
  if (!Number.isFinite(Date.parse(result.value.requestedAt))) {
    throw new Error("The supply cost save time is invalid.");
  }
  validateSupplyLineFields(result.value);
  return result.value;
}

export function parseLotCostWrite(value: unknown): LotCostWrite {
  const result = decodeLotCostWrite(value);
  if (!result.ok) {
    throw new Error(
      isRecord(value) &&
        (typeof value.invoiceReference !== "string" ||
          value.invoiceReference.length === 0)
        ? MISSING_INVOICE_REFERENCE
        : "The lot invoice cost fields are invalid.",
    );
  }
  if (!Number.isFinite(Date.parse(result.value.requestedAt))) {
    throw new Error("The lot invoice save time is invalid.");
  }
  validateLotCostLineFields(result.value);
  return result.value;
}

export function parseCostsSheetWrite(value: unknown): CostsSheetWrite {
  const result = decodeSheetWrite(value);
  if (!result.ok) {
    throw new Error("The cost sheet changes are invalid.");
  }
  const sheet = result.value;
  if (!Number.isFinite(Date.parse(sheet.requestedAt))) {
    throw new Error("The cost sheet save time is invalid.");
  }
  const lotWrites = sheet.lotWrites ?? [];
  const recipeWrites = sheet.recipeWrites ?? [];
  if (
    sheet.planWrite === null &&
    sheet.priceWrites.length === 0 &&
    sheet.supplyWrites.length === 0 &&
    lotWrites.length === 0 &&
    recipeWrites.length === 0
  ) {
    throw new Error("There are no changes to save.");
  }
  const seenOffers = new Set<string>();
  for (const priceWrite of sheet.priceWrites) {
    if (!/^[A-Z]{3}$/u.test(priceWrite.currency)) {
      throw new Error("Currency must be a 3-letter ISO code such as JPY.");
    }
    if (seenOffers.has(priceWrite.offerId)) {
      throw new Error("Each offer may appear only once in a save.");
    }
    seenOffers.add(priceWrite.offerId);
  }
  const seenSupplies = new Set<string>();
  for (const supplyWrite of sheet.supplyWrites) {
    validateSupplyLineFields(supplyWrite);
    if (seenSupplies.has(supplyWrite.inventoryItemId)) {
      throw new Error("Each supply item may appear only once in a save.");
    }
    seenSupplies.add(supplyWrite.inventoryItemId);
  }
  const seenLots = new Set<string>();
  for (const lotWrite of lotWrites) {
    validateLotCostLineFields(lotWrite);
    if (seenLots.has(lotWrite.lotId)) {
      throw new Error("Each inventory lot may appear only once in a save.");
    }
    seenLots.add(lotWrite.lotId);
  }
  const seenRecipes = new Set<string>();
  for (const recipeWrite of recipeWrites) {
    const items = new Set(
      recipeWrite.inputs.map((input) => input.inventoryItemId),
    );
    if (
      seenRecipes.has(recipeWrite.recipeId) ||
      items.size !== recipeWrite.inputs.length
    ) {
      throw new Error("Each recipe line may appear only once in a save.");
    }
    seenRecipes.add(recipeWrite.recipeId);
  }
  if (sheet.planWrite !== null) {
    const seenProducts = new Set<string>();
    for (const entry of sheet.planWrite.products) {
      if (seenProducts.has(entry.productId)) {
        throw new Error("Each product may appear only once in a cost plan.");
      }
      seenProducts.add(entry.productId);
    }
  }
  return sheet;
}

export function parseCostsSheetWriteResult(
  value: unknown,
): CostsSheetWriteResult {
  const result = decodeSheetWriteResult(value);
  if (!result.ok) {
    throw new Error("The cost sheet save receipt is invalid.");
  }
  return result.value;
}

/**
 * The records that a refused sheet save saved, or null when the refusal saved
 * none or is not a sheet save refusal.
 */
export function parseCostsSheetSaved(value: unknown): CostsSheetSaved | null {
  const result = decodeSheetRefusal(value);
  if (
    !result.ok ||
    (result.value.saved.offerIds.length === 0 &&
      result.value.saved.inventoryItemIds.length === 0 &&
      (result.value.saved.recipeIds ?? []).length === 0)
  ) {
    return null;
  }
  return result.value.saved;
}

export function defaultWeekUnitsForDaily(dailyUnits: number): WeekUnits {
  const clamped = clampInteger(dailyUnits, 0, 100_000);
  if (clamped === 0) {
    return [0, 0, 0, 0, 0, 0, 0];
  }
  return allocateWeekUnits(DEFAULT_WEEK_WEIGHTS, clamped * 7);
}

export function scaleWeekUnitsToDaily(
  current: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ],
  dailyUnits: number,
): WeekUnits {
  const clamped = clampInteger(dailyUnits, 0, 100_000);
  if (clamped === 0) {
    return [0, 0, 0, 0, 0, 0, 0];
  }
  const currentTotal = current.reduce((sum, day) => sum + Math.max(0, day), 0);
  const weights = currentTotal > 0 ? current : DEFAULT_WEEK_WEIGHTS;
  return allocateWeekUnits(weights, clamped * 7);
}

function allocateWeekUnits(
  weights: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ],
  sevenDayTotal: number,
): WeekUnits {
  const totalWeight = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (totalWeight <= 0 || sevenDayTotal <= 0) {
    return [0, 0, 0, 0, 0, 0, 0];
  }
  const raw = weights.map((w) => (Math.max(0, w) / totalWeight) * sevenDayTotal);
  const floors = raw.map((val) => Math.floor(val));
  let remainderUnits =
    sevenDayTotal - floors.reduce((sum, val) => sum + val, 0);
  const order = raw
    .map((val, idx) => ({ idx, frac: val - (floors[idx] ?? 0) }))
    .sort((left, right) => right.frac - left.frac || left.idx - right.idx);
  for (let i = 0; i < order.length && remainderUnits > 0; i += 1) {
    const entry = order[i];
    if (entry !== undefined) {
      floors[entry.idx] = (floors[entry.idx] ?? 0) + 1;
      remainderUnits -= 1;
    }
  }
  return [
    floors[0] ?? 0,
    floors[1] ?? 0,
    floors[2] ?? 0,
    floors[3] ?? 0,
    floors[4] ?? 0,
    floors[5] ?? 0,
    floors[6] ?? 0,
  ];
}

export function backSolveGrossPriceMinorForMargin(input: Readonly<{
  fixedUnitCostMinor: number;
  includedTaxBps: number;
  channelFeeBps: number;
  targetNetMarginPct: number;
}>): number | null {
  const targetPct = clampNumber(input.targetNetMarginPct, -200, 95);
  const taxBps = clampInteger(
    input.includedTaxBps,
    0,
    COST_SCENARIO_LIMITS.includedTaxBps,
  );
  const feeBps = clampInteger(
    input.channelFeeBps,
    0,
    COST_SCENARIO_LIMITS.channelFeeBps,
  );
  const fixedCost = Math.max(0, input.fixedUnitCostMinor);
  if (fixedCost === 0) {
    return 0;
  }
  const taxShare = taxBps > 0 ? taxBps / (10_000 + taxBps) : 0;
  const feeShare = feeBps / 10_000;
  const keepRatio = 1 - taxShare - feeShare - targetPct / 100;
  if (keepRatio <= 0.01) {
    return null;
  }
  const approx = Math.max(1, Math.ceil(fixedCost / keepRatio));
  const start = Math.max(1, approx - 4);
  const end = Math.min(100_000_000, approx + 8);
  for (let candidate = start; candidate <= end; candidate += 1) {
    const taxMinor =
      taxBps > 0 ? Math.round((candidate * taxBps) / (10_000 + taxBps)) : 0;
    const feeMinor = (candidate * feeBps) / 10_000;
    const netMinor = candidate - fixedCost - taxMinor - feeMinor;
    const pct = (netMinor / candidate) * 100;
    if (pct + 1e-9 >= targetPct) {
      return candidate;
    }
  }
  return clampInteger(approx, 1, 100_000_000);
}

export function areCostUnitsCompatible(
  left: CostUnit,
  right: CostUnit,
): boolean {
  return convertCostQuantity(1, left, right) !== null;
}

export function convertCostQuantity(
  amount: number,
  from: CostUnit,
  to: CostUnit,
): number | null {
  if (from === to) {
    return amount;
  }
  if (from === "kilogram" && to === "gram") {
    return amount * 1_000;
  }
  if (from === "gram" && to === "kilogram") {
    return amount / 1_000;
  }
  if (from === "liter" && to === "milliliter") {
    return amount * 1_000;
  }
  if (from === "milliliter" && to === "liter") {
    return amount / 1_000;
  }
  return null;
}

export function scaledQuantityAmount(
  quantity: Readonly<{ amount: number; scale: number }>,
): number {
  return quantity.amount / 10 ** quantity.scale;
}

/**
 * The invoice cost of one base unit of a lot, in minor units. Null when the
 * lot has no invoice or the invoiced unit does not convert.
 */
export function lotCostPerBaseUnitMinor(
  invoice: SupplyLotInvoiceCost | null,
  baseUnit: CostUnit,
): number | null {
  if (invoice === null || invoice.invoicedQuantity <= 0) {
    return null;
  }
  const invoicedInBase = convertCostQuantity(
    invoice.invoicedQuantity,
    invoice.invoicedUnit,
    baseUnit,
  );
  return invoicedInBase === null || invoicedInBase <= 0
    ? null
    : invoice.invoiceTotalMinor / invoicedInBase;
}

export type CostScenarioAssumptions = Readonly<{
  bakeShelfWastePct: number;
  prepRejectPct: number;
  channelFeeBps: number;
  includedTaxBps: number;
  applyBulkTiers: boolean;
  lotCostBasis: CostValuationBasis;
  operatingDaysPerMonth: number;
}>;

type SupplyCostSourceKind =
  | "standing_pack"
  | "bulk_tier"
  | "fifo_lot"
  | "weighted_lot"
  /** A part: the cost comes from the recipe that makes the item. */
  | "recipe"
  | "unpriced";

type CalculatedSupplySkuImpact = Readonly<{
  productId: string;
  productTitle: string;
  quantityPerUnit: number;
  unit: CostUnit;
  unitCostMinor: number;
  currentMarginPct: number;
  lotUnitDeltaMinor: number | null;
  lotMarginDeltaPct: number | null;
  tenPctHikeUnitDeltaMinor: number;
  tenPctHikeMarginDeltaPct: number;
}>;

/** What the use of an item in one piece of a product needs from a line. */
type ProductItemUse = Pick<
  CalculatedProductBomLine,
  | "inventoryItemId"
  | "quantityPerUnit"
  | "unit"
  | "baseUnit"
  | "category"
  | "costPerUnitMinor"
>;

export type CalculatedProductBomLine = Readonly<{
  inventoryItemId: string;
  merchantCode: string;
  name: string;
  category: SupplyCostItem["category"];
  source: "recipe" | "direct_packaging";
  quantityPerBatch: number;
  quantityPerUnit: number;
  unit: CostUnit;
  baseUnit: CostUnit;
  activePackQuantity: number | null;
  activePackUnit: CostUnit | null;
  activePackPriceMinor: number | null;
  effectiveRatePerBaseUnitMinor: number | null;
  costPerBatchMinor: number;
  costPerUnitMinor: number;
  shareOfBomPct: number;
  bulkUnlocked: boolean;
  hasCostTerms: boolean;
  costSource: SupplyCostSourceKind;
  lotCostVariancePct: number | null;
  reorderSuggested: boolean;
}>;

export type CalculatedSupplyUsage = Readonly<{
  inventoryItemId: string;
  merchantCode: string;
  name: string;
  category: SupplyCostItem["category"];
  baseUnit: CostUnit;
  costTerms: SupplyCostTerms | null;
  dailyBaseUsage: number;
  sevenDayBaseUsage: number;
  sevenDayPackUnitUsage: number | null;
  standardCostPerBaseUnitMinor: number | null;
  effectiveCostPerBaseUnitMinor: number | null;
  bulkUnlocked: boolean;
  activeLotCount: number;
  pricedLotCount: number;
  availableLotBaseQuantity: number;
  onHandBaseQuantity: number | null;
  daysOfSupply: number | null;
  reorderSuggested: boolean;
  fifoLotCostPerBaseUnitMinor: number | null;
  weightedLotCostPerBaseUnitMinor: number | null;
  fifoEquivalentPackPriceMinor: number | null;
  weightedEquivalentPackPriceMinor: number | null;
  lotCostVariancePct: number | null;
  costSource: SupplyCostSourceKind;
  dailySpendMinor: number;
  dailyTierSavingsMinor: number;
  usedInProductCount: number;
  weeklyLotVarianceImpactMinor: number | null;
  tenPctHikeWeeklyImpactMinor: number;
  skuImpacts: readonly CalculatedSupplySkuImpact[];
}>;

type CalculatedRecipeInputLine = Readonly<{
  inventoryItemId: string;
  name: string;
  category: SupplyCostItem["category"];
  quantityPerBatch: number;
  unit: CostUnit;
  costPerBatchMinor: number;
  bulkUnlocked: boolean;
  hasCostTerms: boolean;
  costSource: SupplyCostSourceKind;
}>;

export type CalculatedRecipeCost = Readonly<{
  recipeId: string;
  recipeRevision: number;
  name: string;
  outputKind: "stocked" | "immediate";
  batchYield: number;
  outputUnit: CostUnit;
  dailyTargetUnits: number;
  batchesPerDay: number;
  producedUnits: number;
  unsoldAndRejectedUnits: number;
  ingredientBatchCostMinor: number;
  packagingBatchCostMinor: number;
  totalBatchCostMinor: number;
  rawUnitCostMinor: number;
  missingCostItemIds: readonly string[];
  lines: readonly CalculatedRecipeInputLine[];
}>;

export type CalculatedProductMargin = Readonly<{
  productId: string;
  productTitle: string;
  productType: string;
  imageUrl: string | null;
  variantId: string;
  variantTitle: string;
  offerId: string;
  offerRevision: number;
  currency: string;
  fulfillmentKind: "stocked" | "prepared";
  recipeId: string | null;
  recipeRevision: number | null;
  recipeName: string | null;
  batchYield: number;
  effectiveSpoilagePct: number;
  weekUnits: WeekUnits;
  sevenDayUnits: number;
  sevenDayBatches: number;
  dailyTargetUnits: number;
  batchesPerDay: number;
  producedUnits: number;
  unsoldAndRejectedUnits: number;
  grossPriceMinor: number;
  includedTaxMinor: number;
  netExTaxPriceMinor: number;
  ingredientUnitCostMinor: number;
  packagingUnitCostMinor: number;
  bomUnitCostMinor: number;
  effectiveCogsUnitMinor: number;
  hasCogsOverride: boolean;
  formulaWasteUnitMinor: number;
  wasteAndSurplusUnitMinor: number;
  hasWasteOverride: boolean;
  activeFormulas: Readonly<Record<string, string>>;
  channelFeeMinor: number;
  allInUnitCostMinor: number;
  netContributionUnitMinor: number;
  netMarginPct: number;
  dailyGrossRevenueMinor: number;
  dailyNetExTaxRevenueMinor: number;
  dailyAllInCostMinor: number;
  dailyNetContributionMinor: number;
  sevenDayGrossRevenueMinor: number;
  sevenDayNetContributionMinor: number;
  missingCostItemIds: readonly string[];
  bomLines: readonly CalculatedProductBomLine[];
}>;

type BakeryCostSummary = Readonly<{
  currency: string;
  dailyUnitsSold: number;
  dailyGrossRevenueMinor: number;
  dailyIncludedTaxMinor: number;
  dailyNetExTaxRevenueMinor: number;
  dailyIngredientSpendMinor: number;
  dailyPackagingSpendMinor: number;
  dailyWasteSpendMinor: number;
  dailyChannelFeeMinor: number;
  dailyTierSavingsMinor: number;
  unlockedBulkTierCount: number;
  missingSupplyCostCount: number;
  dailyNetContributionMinor: number;
  netMarginPct: number;
  netMarginExTaxPct: number;
  dailyLaborMinor: number;
  dailyRentMinor: number;
  dailyFixedCostMinor: number;
  dailyOperatingProfitMinor: number;
  operatingMarginPct: number;
  breakEvenUnitsPerDay: number | null;
  monthlyGrossRevenueMinor: number;
  monthlyNetContributionMinor: number;
  monthlyFixedCostMinor: number;
  monthlyOperatingProfitMinor: number;
}>;

/** An item that a recipe makes for other recipes, with its cost. */
type CalculatedPart = Readonly<{
  inventoryItemId: string;
  recipeId: string;
  /** Null when an ingredient of the recipe has no price. */
  costPerBaseUnitMinor: number | null;
}>;

export type BakeryCostCalculation = Readonly<{
  assumptions: CostScenarioAssumptions;
  supplies: readonly CalculatedSupplyUsage[];
  parts: readonly CalculatedPart[];
  recipes: readonly CalculatedRecipeCost[];
  products: readonly CalculatedProductMargin[];
  summary: BakeryCostSummary;
}>;

export function defaultCostAssumptions(
  overview: Pick<CostsOverview, "defaultIncludedTaxBps" | "measuredWaste">,
): CostScenarioAssumptions {
  const shelfWaste =
    overview.measuredWaste.measuredShelfWastePct !== null
      ? clampNumber(
          Math.round(overview.measuredWaste.measuredShelfWastePct * 10) / 10,
          0,
          45,
        )
      : 7;
  const reject =
    overview.measuredWaste.measuredBatchRejectPct !== null
      ? clampNumber(
          Math.round(overview.measuredWaste.measuredBatchRejectPct * 10) / 10,
          0,
          30,
        )
      : 2;
  return {
    bakeShelfWastePct: shelfWaste,
    prepRejectPct: reject,
    channelFeeBps: 320,
    includedTaxBps: clampInteger(overview.defaultIncludedTaxBps, 0, 10_000),
    applyBulkTiers: true,
    lotCostBasis: "standing",
    operatingDaysPerMonth: 26,
  };
}

export function calculateBakeryCostsAndMargins(
  input: Readonly<{
    overview: Pick<
      CostsOverview,
      | "currency"
      | "defaultIncludedTaxBps"
      | "recipes"
      | "items"
      | "products"
      | "measuredWaste"
    > & {
      readonly costPlan?: OrganisationCostPlan;
      readonly lots?: readonly SupplyLotCost[];
    };
    dailyTargets?: Readonly<Record<string, number>>;
    weeklyTargets?: Readonly<Record<string, readonly number[]>>;
    demandMode?: "daily" | "weekly";
    productSpoilagePctOverrides?: Readonly<Record<string, number>>;
    priceOverridesMinor?: Readonly<Record<string, number>>;
    cogsOverridesMinor?: Readonly<Record<string, number | null>>;
    wasteOverridesMinor?: Readonly<Record<string, number | null>>;
    productFormulas?: Readonly<
      Record<string, Readonly<Record<string, string>>>
    >;
    dailyLaborMinor?: number;
    dailyRentMinor?: number;
    assumptions?: Partial<CostScenarioAssumptions>;
  }>,
): BakeryCostCalculation {
  const defaults = defaultCostAssumptions(input.overview);
  const rawBasis = input.assumptions?.lotCostBasis;
  const lotCostBasis: CostValuationBasis =
    rawBasis === "fifo_lot" ||
    rawBasis === "weighted_lot" ||
    rawBasis === "standing"
      ? rawBasis
      : defaults.lotCostBasis;
  const assumptions: CostScenarioAssumptions = {
    bakeShelfWastePct: clampNumber(
      input.assumptions?.bakeShelfWastePct ?? defaults.bakeShelfWastePct,
      0,
      COST_SCENARIO_LIMITS.bakeShelfWastePct,
    ),
    prepRejectPct: clampNumber(
      input.assumptions?.prepRejectPct ?? defaults.prepRejectPct,
      0,
      COST_SCENARIO_LIMITS.prepRejectPct,
    ),
    channelFeeBps: clampInteger(
      input.assumptions?.channelFeeBps ?? defaults.channelFeeBps,
      0,
      COST_SCENARIO_LIMITS.channelFeeBps,
    ),
    includedTaxBps: clampInteger(
      input.assumptions?.includedTaxBps ?? defaults.includedTaxBps,
      0,
      COST_SCENARIO_LIMITS.includedTaxBps,
    ),
    applyBulkTiers:
      input.assumptions?.applyBulkTiers ?? defaults.applyBulkTiers,
    lotCostBasis,
    operatingDaysPerMonth: clampInteger(
      input.assumptions?.operatingDaysPerMonth ??
        defaults.operatingDaysPerMonth,
      1,
      31,
    ),
  };

  const demandMode = input.demandMode ?? "daily";
  const savedProductPlans = new Map(
    (input.overview.costPlan?.products ?? []).map((entry) => [
      entry.productId,
      entry,
    ]),
  );

  const itemsById = new Map(input.overview.items.map((item) => [item.id, item]));
  const activeRecipes = input.overview.recipes.filter(
    (recipe) => recipe.lifecycle.state === "active",
  );
  // A part: an item that a recipe makes and that has no supplier price. A
  // lot from a production batch has no invoice: it does not make a part bought.
  const invoicedItemIds = new Set(
    (input.overview.lots ?? [])
      .filter((lot) => lot.invoiceCost !== null)
      .map((lot) => lot.inventoryItemId),
  );
  const made = madeItems(
    activeRecipes,
    (itemId) =>
      invoicedItemIds.has(itemId) || itemsById.get(itemId)?.costTerms != null,
  );
  const usersByPartRecipe = partUsers(activeRecipes, made);
  const quantityInBase = (
    quantity: Readonly<{ amount: number; scale: number; unit: CostUnit }>,
    inventoryItemId: string,
  ): number | null => {
    const item = itemsById.get(inventoryItemId);
    return item === undefined
      ? null
      : convertCostQuantity(
          scaledQuantityAmount(quantity),
          quantity.unit,
          item.baseUnit,
        );
  };
  const productsByRecipeId = new Map<string, CostProductLink[]>();
  for (const product of input.overview.products) {
    if (product.recipeId === null) {
      continue;
    }
    const list = productsByRecipeId.get(product.recipeId) ?? [];
    list.push(product);
    productsByRecipeId.set(product.recipeId, list);
  }

  const defaultShelfFactor = Math.max(
    0.05,
    1 - assumptions.bakeShelfWastePct / 100,
  );
  const rejectFactor = Math.max(0.05, 1 - assumptions.prepRejectPct / 100);
  const prepMultiplier = 1 / rejectFactor;

  const productTargets = new Map<string, number>();
  const productWeeks = new Map<string, WeekUnits>();
  const productSpoilagePct = new Map<string, number>();

  for (const product of input.overview.products) {
    const savedEntry = savedProductPlans.get(product.productId);
    const explicitDaily =
      input.dailyTargets?.[product.variantId] ??
      input.dailyTargets?.[product.productId] ??
      input.dailyTargets?.[product.offerId] ??
      (product.recipeId !== null
        ? input.dailyTargets?.[product.recipeId]
        : undefined);
    const explicitWeekRaw =
      input.weeklyTargets?.[product.variantId] ??
      input.weeklyTargets?.[product.productId] ??
      input.weeklyTargets?.[product.offerId];

    let weekUnits: WeekUnits;
    if (explicitWeekRaw !== undefined && explicitWeekRaw.length === 7) {
      weekUnits = [
        clampInteger(explicitWeekRaw[0] ?? 0, 0, 100_000),
        clampInteger(explicitWeekRaw[1] ?? 0, 0, 100_000),
        clampInteger(explicitWeekRaw[2] ?? 0, 0, 100_000),
        clampInteger(explicitWeekRaw[3] ?? 0, 0, 100_000),
        clampInteger(explicitWeekRaw[4] ?? 0, 0, 100_000),
        clampInteger(explicitWeekRaw[5] ?? 0, 0, 100_000),
        clampInteger(explicitWeekRaw[6] ?? 0, 0, 100_000),
      ];
    } else if (explicitDaily !== undefined) {
      weekUnits = defaultWeekUnitsForDaily(explicitDaily);
    } else if (savedEntry !== undefined) {
      weekUnits = [
        clampInteger(savedEntry.weekUnits[0], 0, 100_000),
        clampInteger(savedEntry.weekUnits[1], 0, 100_000),
        clampInteger(savedEntry.weekUnits[2], 0, 100_000),
        clampInteger(savedEntry.weekUnits[3], 0, 100_000),
        clampInteger(savedEntry.weekUnits[4], 0, 100_000),
        clampInteger(savedEntry.weekUnits[5], 0, 100_000),
        clampInteger(savedEntry.weekUnits[6], 0, 100_000),
      ];
    } else {
      weekUnits = defaultWeekUnitsForDaily(product.defaultDailyUnits);
    }

    const sevenDaySum =
      weekUnits[0] +
      weekUnits[1] +
      weekUnits[2] +
      weekUnits[3] +
      weekUnits[4] +
      weekUnits[5] +
      weekUnits[6];

    const resolvedDaily =
      explicitDaily !== undefined && explicitWeekRaw === undefined
        ? clampInteger(explicitDaily, 0, 100_000)
        : explicitWeekRaw !== undefined || savedEntry !== undefined
          ? Math.round(sevenDaySum / 7)
          : clampInteger(product.defaultDailyUnits, 0, 100_000);

    productWeeks.set(product.variantId, weekUnits);
    productTargets.set(product.variantId, resolvedDaily);

    const spoilOverride =
      input.productSpoilagePctOverrides?.[product.variantId] ??
      input.productSpoilagePctOverrides?.[product.productId] ??
      input.productSpoilagePctOverrides?.[product.offerId];
    const effectiveSpoil =
      product.fulfillmentKind === "stocked"
        ? clampNumber(
            spoilOverride ??
              (savedEntry?.spoilBps != null
                ? savedEntry.spoilBps / 100
                : assumptions.bakeShelfWastePct),
            0,
            95,
          )
        : 0;
    productSpoilagePct.set(product.variantId, effectiveSpoil);
  }

  const recipeDemand = new Map<
    string,
    Readonly<{
      dailyTargetUnits: number;
      sevenDayTargetUnits: number;
      batchYield: number;
      batchesPerDay: number;
      sevenDayBatches: number;
      producedUnits: number;
      unsoldAndRejectedUnits: number;
    }>
  >();

  for (const recipe of activeRecipes) {
    const linkedProducts = productsByRecipeId.get(recipe.recipeId) ?? [];
    const explicitRecipeTarget = input.dailyTargets?.[recipe.recipeId];
    const batchYield =
      recipe.output.kind === "stocked"
        ? Math.max(0.000_001, scaledQuantityAmount(recipe.output.yieldQuantity))
        : 1;

    if (linkedProducts.length > 0 && explicitRecipeTarget === undefined) {
      let sumDailyUnits = 0;
      let sumDailyRawRequired = 0;
      const dayUnits: [number, number, number, number, number, number, number] =
        [0, 0, 0, 0, 0, 0, 0];
      const dayRawRequired: [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ] = [0, 0, 0, 0, 0, 0, 0];

      for (const product of linkedProducts) {
        const target = productTargets.get(product.variantId) ?? 0;
        const week =
          productWeeks.get(product.variantId) ?? [0, 0, 0, 0, 0, 0, 0];
        const spoilPct =
          productSpoilagePct.get(product.variantId) ??
          assumptions.bakeShelfWastePct;
        const pShelfFactor = Math.max(0.05, 1 - spoilPct / 100);
        sumDailyUnits += target;
        if (target > 0) {
          sumDailyRawRequired += target / pShelfFactor / rejectFactor;
        }
        for (let d = 0; d < 7; d += 1) {
          const u = week[d] ?? 0;
          dayUnits[d] = (dayUnits[d] ?? 0) + u;
          if (u > 0) {
            dayRawRequired[d] =
              (dayRawRequired[d] ?? 0) + u / pShelfFactor / rejectFactor;
          }
        }
      }

      const sevenDayTargetUnits = dayUnits.reduce((acc, u) => acc + u, 0);
      if (recipe.output.kind === "stocked") {
        let sevenDayBatches = 0;
        for (let d = 0; d < 7; d += 1) {
          const rawDay = dayRawRequired[d] ?? 0;
          if ((dayUnits[d] ?? 0) > 0) {
            sevenDayBatches += Math.max(1, Math.ceil(rawDay / batchYield));
          }
        }
        const singleDayBatches =
          sumDailyUnits === 0
            ? 0
            : Math.max(1, Math.ceil(sumDailyRawRequired / batchYield));
        const batchesPerDay =
          demandMode === "weekly"
            ? Math.round((sevenDayBatches / 7) * 100) / 100
            : singleDayBatches;
        const effectiveDailyUnits =
          demandMode === "weekly" ? sevenDayTargetUnits / 7 : sumDailyUnits;
        const producedUnits =
          demandMode === "weekly"
            ? (sevenDayBatches * batchYield) / 7
            : singleDayBatches * batchYield;
        recipeDemand.set(recipe.recipeId, {
          dailyTargetUnits: Math.round(effectiveDailyUnits),
          sevenDayTargetUnits,
          batchYield,
          batchesPerDay,
          sevenDayBatches,
          producedUnits,
          unsoldAndRejectedUnits: Math.max(
            0,
            producedUnits - effectiveDailyUnits,
          ),
        });
      } else {
        const effectiveDailyUnits =
          demandMode === "weekly" ? sevenDayTargetUnits / 7 : sumDailyUnits;
        const producedUnits =
          effectiveDailyUnits === 0
            ? 0
            : Math.round(effectiveDailyUnits * prepMultiplier * 100) / 100;
        recipeDemand.set(recipe.recipeId, {
          dailyTargetUnits: Math.round(effectiveDailyUnits),
          sevenDayTargetUnits,
          batchYield: 1,
          batchesPerDay: effectiveDailyUnits,
          sevenDayBatches: sevenDayTargetUnits,
          producedUnits,
          unsoldAndRejectedUnits: Math.max(
            0,
            producedUnits - effectiveDailyUnits,
          ),
        });
      }
    } else {
      // A part with no product has no demand of its own: the recipes that
      // use it give its demand.
      const partOnly = usersByPartRecipe.has(recipe.recipeId);
      const dailyTargetUnits = clampInteger(
        explicitRecipeTarget ??
          (partOnly
            ? 0
            : recipe.output.kind === "stocked"
              ? Math.round(batchYield)
              : 12),
        0,
        100_000,
      );
      const sevenDayTargetUnits = dailyTargetUnits * 7;
      if (recipe.output.kind === "stocked") {
        const requiredRaw =
          dailyTargetUnits === 0
            ? 0
            : dailyTargetUnits / defaultShelfFactor / rejectFactor;
        const batchesPerDay =
          dailyTargetUnits === 0
            ? 0
            : Math.max(1, Math.ceil(requiredRaw / batchYield));
        const producedUnits = batchesPerDay * batchYield;
        recipeDemand.set(recipe.recipeId, {
          dailyTargetUnits,
          sevenDayTargetUnits,
          batchYield,
          batchesPerDay,
          sevenDayBatches: batchesPerDay * 7,
          producedUnits,
          unsoldAndRejectedUnits: Math.max(
            0,
            producedUnits - dailyTargetUnits,
          ),
        });
      } else {
        const producedUnits =
          dailyTargetUnits === 0
            ? 0
            : Math.round(dailyTargetUnits * prepMultiplier * 100) / 100;
        recipeDemand.set(recipe.recipeId, {
          dailyTargetUnits,
          sevenDayTargetUnits,
          batchYield: 1,
          batchesPerDay: dailyTargetUnits,
          sevenDayBatches: sevenDayTargetUnits,
          producedUnits,
          unsoldAndRejectedUnits: Math.max(
            0,
            producedUnits - dailyTargetUnits,
          ),
        });
      }
    }
  }

  // Accumulate 7-day usage in each supply item's baseUnit across all recipes & products.
  const sevenDayUsageByItem = new Map<string, number>();
  /** The batches of each part recipe that the other recipes need. */
  const partSevenDayBatches = new Map<string, number>();
  const addSevenDayUsage = (
    inventoryItemId: string,
    amountSevenDay: number,
    unit: CostUnit,
    depth = 0,
  ): void => {
    if (amountSevenDay <= 0) {
      return;
    }
    const item = itemsById.get(inventoryItemId);
    if (item === undefined) {
      return;
    }
    const converted = convertCostQuantity(amountSevenDay, unit, item.baseUnit);
    if (converted === null) {
      return;
    }
    sevenDayUsageByItem.set(
      inventoryItemId,
      (sevenDayUsageByItem.get(inventoryItemId) ?? 0) + converted,
    );
    // The use of a part is also the use of the ingredients of its recipe.
    const maker = made.get(inventoryItemId);
    const batches =
      maker === undefined || depth >= PART_DEPTH_LIMIT
        ? null
        : partBatches(maker, converted, quantityInBase);
    if (maker === undefined || batches === null) {
      return;
    }
    partSevenDayBatches.set(
      maker.recipeId,
      (partSevenDayBatches.get(maker.recipeId) ?? 0) + batches,
    );
    for (const line of maker.inputs) {
      addSevenDayUsage(
        line.inventoryItemId,
        scaledQuantityAmount(line.quantity) * batches,
        line.quantity.unit,
        depth + 1,
      );
    }
  };

  for (const recipe of activeRecipes) {
    const demand = recipeDemand.get(recipe.recipeId);
    if (demand === undefined) {
      continue;
    }
    const activeSevenDayUnits =
      demandMode === "weekly"
        ? demand.sevenDayTargetUnits
        : demand.dailyTargetUnits * 7;
    const activeSevenDayBatches =
      demandMode === "weekly"
        ? demand.sevenDayBatches
        : demand.batchesPerDay * 7;
    if (activeSevenDayUnits <= 0 && activeSevenDayBatches <= 0) {
      continue;
    }
    for (const line of recipe.inputs) {
      const item = itemsById.get(line.inventoryItemId);
      const qtyPerBatch = scaledQuantityAmount(line.quantity);
      if (recipe.output.kind === "stocked") {
        const sevenDayMultiplier =
          item?.category === "packaging"
            ? activeSevenDayUnits / demand.batchYield
            : activeSevenDayBatches;
        addSevenDayUsage(
          line.inventoryItemId,
          qtyPerBatch * sevenDayMultiplier,
          line.quantity.unit,
        );
      } else {
        addSevenDayUsage(
          line.inventoryItemId,
          qtyPerBatch * activeSevenDayUnits * prepMultiplier,
          line.quantity.unit,
        );
      }
    }
  }

  for (const product of input.overview.products) {
    const week = productWeeks.get(product.variantId) ?? [0, 0, 0, 0, 0, 0, 0];
    const sevenDayUnits =
      demandMode === "weekly"
        ? week[0] +
          week[1] +
          week[2] +
          week[3] +
          week[4] +
          week[5] +
          week[6]
        : (productTargets.get(product.variantId) ?? 0) * 7;
    if (sevenDayUnits <= 0) {
      continue;
    }
    for (const pack of product.directPackagingInputs) {
      addSevenDayUsage(
        pack.inventoryItemId,
        scaledQuantityAmount(pack.quantity) * sevenDayUnits,
        pack.quantity.unit,
      );
    }
  }

  for (const [recipeId, sevenDayBatches] of partSevenDayBatches) {
    const demand = recipeDemand.get(recipeId);
    if (demand === undefined || demand.sevenDayTargetUnits > 0) {
      continue;
    }
    const dailyUnits = (sevenDayBatches * demand.batchYield) / 7;
    recipeDemand.set(recipeId, {
      dailyTargetUnits: Math.round(dailyUnits),
      sevenDayTargetUnits: sevenDayBatches * demand.batchYield,
      batchYield: demand.batchYield,
      batchesPerDay: Math.round((sevenDayBatches / 7) * 100) / 100,
      sevenDayBatches,
      producedUnits: dailyUnits,
      unsoldAndRejectedUnits: 0,
    });
  }

  const lotsByItemId = new Map<string, SupplyLotCost[]>();
  for (const lot of input.overview.lots ?? []) {
    const bucket = lotsByItemId.get(lot.inventoryItemId) ?? [];
    bucket.push(lot);
    lotsByItemId.set(lot.inventoryItemId, bucket);
  }

  const supplies: CalculatedSupplyUsage[] = [];
  const supplyRates = new Map<string, CalculatedSupplyUsage>();
  let dailyTierSavingsMinor = 0;
  let unlockedBulkTierCount = 0;
  let missingSupplyCostCount = 0;

  for (const item of input.overview.items) {
    if (item.category === "finished_good") {
      continue;
    }
    const sevenDayBaseUsage = sevenDayUsageByItem.get(item.id) ?? 0;
    const dailyBaseUsage = sevenDayBaseUsage / 7;
    const terms = item.costTerms;
    let packInBase: number | null = null;
    let sevenDayPackUnitUsage: number | null = null;
    let standardCostPerBaseUnitMinor: number | null = null;
    let standingOrBulkRateMinor: number | null = null;
    let bulkUnlocked = false;
    let itemSavingsMinor = 0;

    if (terms !== null) {
      packInBase = convertCostQuantity(
        terms.packQuantity,
        terms.packUnit,
        item.baseUnit,
      );
      sevenDayPackUnitUsage = convertCostQuantity(
        sevenDayBaseUsage,
        item.baseUnit,
        terms.packUnit,
      );
      if (packInBase !== null && packInBase > 0) {
        standardCostPerBaseUnitMinor = terms.packPriceMinor / packInBase;
        standingOrBulkRateMinor = standardCostPerBaseUnitMinor;
        if (
          assumptions.applyBulkTiers &&
          terms.bulkTier !== null &&
          sevenDayPackUnitUsage !== null &&
          sevenDayPackUnitUsage >= terms.bulkTier.min7dQuantity
        ) {
          const bulkPackInBase = convertCostQuantity(
            terms.bulkTier.packQuantity,
            terms.packUnit,
            item.baseUnit,
          );
          if (bulkPackInBase !== null && bulkPackInBase > 0) {
            const bulkRate = terms.bulkTier.packPriceMinor / bulkPackInBase;
            bulkUnlocked = true;
            standingOrBulkRateMinor = bulkRate;
            unlockedBulkTierCount += 1;
            itemSavingsMinor = Math.max(
              0,
              dailyBaseUsage * (standardCostPerBaseUnitMinor - bulkRate),
            );
            dailyTierSavingsMinor += itemSavingsMinor;
          }
        }
      }
    }

    const itemLots = lotsByItemId.get(item.id) ?? [];
    let activeLotCount = 0;
    let availableLotBaseQuantity = 0;
    const pricedLots: Array<
      Readonly<{
        lotId: string;
        occurredAtMs: number;
        remainingBase: number;
        unitCostMinorPerBaseUnit: number;
      }>
    > = [];

    for (const lot of itemLots) {
      if (lot.lifecycle !== "active" || lot.remainingQuantity <= 0) {
        continue;
      }
      const remInBase = convertCostQuantity(
        lot.remainingQuantity,
        lot.baseUnit,
        item.baseUnit,
      );
      if (remInBase === null || remInBase <= 0) {
        continue;
      }
      activeLotCount += 1;
      availableLotBaseQuantity += remInBase;
      const lotRate = lotCostPerBaseUnitMinor(lot.invoiceCost, item.baseUnit);
      if (lotRate !== null) {
        const parsedTime = Date.parse(lot.receivedAt);
        pricedLots.push({
          lotId: lot.id,
          occurredAtMs: Number.isFinite(parsedTime) ? parsedTime : 0,
          remainingBase: remInBase,
          unitCostMinorPerBaseUnit: lotRate,
        });
      }
    }

    pricedLots.sort(
      (left, right) =>
        left.occurredAtMs - right.occurredAtMs ||
        left.lotId.localeCompare(right.lotId),
    );
    const pricedLotCount = pricedLots.length;
    let fifoLotCostPerBaseUnitMinor: number | null = null;
    let weightedLotCostPerBaseUnitMinor: number | null = null;

    if (pricedLotCount > 0) {
      let totalPricedRem = 0;
      let totalPricedValMinor = 0;
      for (const lot of pricedLots) {
        totalPricedRem += lot.remainingBase;
        totalPricedValMinor +=
          lot.remainingBase * lot.unitCostMinorPerBaseUnit;
      }
      if (totalPricedRem > 0) {
        weightedLotCostPerBaseUnitMinor = totalPricedValMinor / totalPricedRem;
      }

      if (sevenDayBaseUsage <= 0) {
        fifoLotCostPerBaseUnitMinor =
          pricedLots[0]!.unitCostMinorPerBaseUnit;
      } else {
        let needed = sevenDayBaseUsage;
        let coveredQty = 0;
        let coveredCostMinor = 0;
        for (const lot of pricedLots) {
          if (needed <= 0) break;
          const take = Math.min(needed, lot.remainingBase);
          coveredQty += take;
          coveredCostMinor += take * lot.unitCostMinorPerBaseUnit;
          needed -= take;
        }
        if (needed > 0 && standingOrBulkRateMinor !== null) {
          fifoLotCostPerBaseUnitMinor =
            (coveredCostMinor + needed * standingOrBulkRateMinor) /
            sevenDayBaseUsage;
        } else if (coveredQty > 0) {
          fifoLotCostPerBaseUnitMinor = coveredCostMinor / coveredQty;
        }
      }
    }

    const equivPackScale =
      packInBase !== null && packInBase > 0 ? packInBase : 1;
    const fifoEquivalentPackPriceMinor =
      fifoLotCostPerBaseUnitMinor !== null
        ? Math.round(fifoLotCostPerBaseUnitMinor * equivPackScale)
        : null;
    const weightedEquivalentPackPriceMinor =
      weightedLotCostPerBaseUnitMinor !== null
        ? Math.round(weightedLotCostPerBaseUnitMinor * equivPackScale)
        : null;

    const comparisonLotRate =
      assumptions.lotCostBasis === "weighted_lot"
        ? (weightedLotCostPerBaseUnitMinor ?? fifoLotCostPerBaseUnitMinor)
        : (fifoLotCostPerBaseUnitMinor ?? weightedLotCostPerBaseUnitMinor);
    const lotCostVariancePct =
      comparisonLotRate !== null &&
      standardCostPerBaseUnitMinor !== null &&
      standardCostPerBaseUnitMinor > 0
        ? ((comparisonLotRate - standardCostPerBaseUnitMinor) /
            standardCostPerBaseUnitMinor) *
          100
        : null;

    let effectiveCostPerBaseUnitMinor: number | null = null;
    let costSource: SupplyCostSourceKind = "unpriced";

    if (
      assumptions.lotCostBasis === "fifo_lot" &&
      fifoLotCostPerBaseUnitMinor !== null
    ) {
      effectiveCostPerBaseUnitMinor = fifoLotCostPerBaseUnitMinor;
      costSource = "fifo_lot";
    } else if (
      assumptions.lotCostBasis === "weighted_lot" &&
      weightedLotCostPerBaseUnitMinor !== null
    ) {
      effectiveCostPerBaseUnitMinor = weightedLotCostPerBaseUnitMinor;
      costSource = "weighted_lot";
    } else if (standingOrBulkRateMinor !== null) {
      effectiveCostPerBaseUnitMinor = standingOrBulkRateMinor;
      costSource = bulkUnlocked ? "bulk_tier" : "standing_pack";
    }

    const dailySpendMinor =
      effectiveCostPerBaseUnitMinor !== null
        ? dailyBaseUsage * effectiveCostPerBaseUnitMinor
        : 0;
    if (
      effectiveCostPerBaseUnitMinor === null &&
      item.lifecycle === "active" &&
      !made.has(item.id)
    ) {
      missingSupplyCostCount += 1;
    }

    const onHandBaseQuantity: number | null =
      item.onHandQuantity !== undefined && item.onHandQuantity !== null
        ? Math.max(0, item.onHandQuantity)
        : itemLots.length > 0
          ? availableLotBaseQuantity
          : null;
    const daysOfSupply: number | null =
      onHandBaseQuantity !== null && dailyBaseUsage > 0
        ? onHandBaseQuantity / dailyBaseUsage
        : null;
    const reorderSuggested = daysOfSupply !== null && daysOfSupply < 4;
    const weeklyLotVarianceImpactMinor =
      comparisonLotRate !== null &&
      standardCostPerBaseUnitMinor !== null &&
      sevenDayBaseUsage > 0
        ? -((comparisonLotRate - standardCostPerBaseUnitMinor) * sevenDayBaseUsage)
        : null;
    const tenPctHikeWeeklyImpactMinor = -dailySpendMinor * 7 * 0.1;

    const calculated: CalculatedSupplyUsage = {
      inventoryItemId: item.id,
      merchantCode: item.merchantCode,
      name: item.name,
      category: item.category,
      baseUnit: item.baseUnit,
      costTerms: terms,
      dailyBaseUsage,
      sevenDayBaseUsage,
      sevenDayPackUnitUsage,
      standardCostPerBaseUnitMinor,
      effectiveCostPerBaseUnitMinor,
      bulkUnlocked,
      activeLotCount,
      pricedLotCount,
      availableLotBaseQuantity,
      onHandBaseQuantity,
      daysOfSupply,
      reorderSuggested,
      fifoLotCostPerBaseUnitMinor,
      weightedLotCostPerBaseUnitMinor,
      fifoEquivalentPackPriceMinor,
      weightedEquivalentPackPriceMinor,
      lotCostVariancePct,
      costSource,
      dailySpendMinor,
      dailyTierSavingsMinor: itemSavingsMinor,
      usedInProductCount: 0,
      weeklyLotVarianceImpactMinor,
      tenPctHikeWeeklyImpactMinor,
      skuImpacts: [],
    };
    supplies.push(calculated);
    supplyRates.set(item.id, calculated);
  }

  const partRates = partCostRates({
    made,
    supplierRate: (itemId) =>
      supplyRates.get(itemId)?.effectiveCostPerBaseUnitMinor ?? null,
    inBase: quantityInBase,
  });
  const parts: CalculatedPart[] = [];
  for (const [inventoryItemId, maker] of made) {
    const costPerBaseUnitMinor = partRates.get(inventoryItemId) ?? null;
    parts.push({
      inventoryItemId,
      recipeId: maker.recipeId,
      costPerBaseUnitMinor,
    });
    // The row of a part shows the cost from its recipe. It has no spend of
    // its own: the spend is on the ingredients of its recipe.
    const index = supplies.findIndex(
      (supply) => supply.inventoryItemId === inventoryItemId,
    );
    const supply = supplies[index];
    if (supply === undefined || costPerBaseUnitMinor === null) {
      continue;
    }
    const priced: CalculatedSupplyUsage = {
      ...supply,
      effectiveCostPerBaseUnitMinor: costPerBaseUnitMinor,
      costSource: "recipe",
    };
    supplies[index] = priced;
    supplyRates.set(inventoryItemId, priced);
  }

  const recipes: CalculatedRecipeCost[] = [];
  const recipeCostsById = new Map<string, CalculatedRecipeCost>();

  for (const recipe of activeRecipes) {
    const demand = recipeDemand.get(recipe.recipeId) ?? {
      dailyTargetUnits: 0,
      sevenDayTargetUnits: 0,
      batchYield: 1,
      batchesPerDay: 0,
      sevenDayBatches: 0,
      producedUnits: 0,
      unsoldAndRejectedUnits: 0,
    };
    let ingredientBatchCostMinor = 0;
    let packagingBatchCostMinor = 0;
    const missingCostItemIds: string[] = [];
    const lines: CalculatedRecipeInputLine[] = [];

    for (const line of recipe.inputs) {
      const item = itemsById.get(line.inventoryItemId);
      const supplyRate = supplyRates.get(line.inventoryItemId);
      const qtyPerBatch = scaledQuantityAmount(line.quantity);
      const qtyInBase =
        item === undefined
          ? null
          : convertCostQuantity(qtyPerBatch, line.quantity.unit, item.baseUnit);
      // A finished good has no supply row: as a part, its recipe prices it.
      const lineRate =
        supplyRate?.effectiveCostPerBaseUnitMinor ??
        partRates.get(line.inventoryItemId) ??
        null;
      const hasCostTerms = lineRate !== null && qtyInBase !== null;
      const costPerBatchMinor = hasCostTerms ? qtyInBase * lineRate : 0;
      if (!hasCostTerms) {
        missingCostItemIds.push(line.inventoryItemId);
      }
      const category = item?.category ?? "ingredient";
      if (category === "packaging") {
        packagingBatchCostMinor += costPerBatchMinor;
      } else {
        ingredientBatchCostMinor += costPerBatchMinor;
      }
      lines.push({
        inventoryItemId: line.inventoryItemId,
        name: item?.name ?? line.inventoryItemId,
        category,
        quantityPerBatch: qtyPerBatch,
        unit: line.quantity.unit,
        costPerBatchMinor,
        bulkUnlocked: supplyRate?.bulkUnlocked ?? false,
        hasCostTerms,
        costSource:
          supplyRate?.costSource ??
          (lineRate !== null && made.has(line.inventoryItemId)
            ? "recipe"
            : "unpriced"),
      });
    }

    const totalBatchCostMinor =
      ingredientBatchCostMinor + packagingBatchCostMinor;
    const calculatedRecipe: CalculatedRecipeCost = {
      recipeId: recipe.recipeId,
      recipeRevision: recipe.revision,
      name: recipe.name,
      outputKind: recipe.output.kind,
      batchYield: demand.batchYield,
      outputUnit:
        recipe.output.kind === "stocked"
          ? recipe.output.yieldQuantity.unit
          : "each",
      dailyTargetUnits: demand.dailyTargetUnits,
      batchesPerDay: demand.batchesPerDay,
      producedUnits: demand.producedUnits,
      unsoldAndRejectedUnits: demand.unsoldAndRejectedUnits,
      ingredientBatchCostMinor,
      packagingBatchCostMinor,
      totalBatchCostMinor,
      rawUnitCostMinor: totalBatchCostMinor / demand.batchYield,
      missingCostItemIds,
      lines,
    };
    recipes.push(calculatedRecipe);
    recipeCostsById.set(recipe.recipeId, calculatedRecipe);
  }

  /** One item in one piece of a product, and the items of its recipe if it is a part. */
  const usesThroughParts = (line: ProductItemUse, depth = 0): ProductItemUse[] => {
    const maker = made.get(line.inventoryItemId);
    const lineInBase = convertCostQuantity(
      line.quantityPerUnit,
      line.unit,
      line.baseUnit,
    );
    const batches =
      maker === undefined || lineInBase === null || depth >= PART_DEPTH_LIMIT
        ? null
        : partBatches(maker, lineInBase, quantityInBase);
    if (maker === undefined || batches === null) {
      return [line];
    }
    return [
      line,
      ...maker.inputs.flatMap((input) => {
        const item = itemsById.get(input.inventoryItemId);
        const inBase = quantityInBase(input.quantity, input.inventoryItemId);
        const rate =
          supplyRates.get(input.inventoryItemId)
            ?.effectiveCostPerBaseUnitMinor ??
          partRates.get(input.inventoryItemId) ??
          null;
        return usesThroughParts(
          {
            inventoryItemId: input.inventoryItemId,
            quantityPerUnit: scaledQuantityAmount(input.quantity) * batches,
            unit: input.quantity.unit,
            baseUnit: item?.baseUnit ?? input.quantity.unit,
            category: item?.category ?? "ingredient",
            costPerUnitMinor:
              inBase === null || rate === null ? 0 : inBase * batches * rate,
          },
          depth + 1,
        );
      }),
    ];
  };

  const products: CalculatedProductMargin[] = [];
  const skuImpactsByItemId = new Map<
    string,
    Array<Readonly<{ impact: CalculatedSupplySkuImpact; weight: number }>>
  >();
  let dailyUnitsSold = 0;
  let dailyGrossRevenueMinor = 0;
  let dailyIncludedTaxMinor = 0;
  let dailyNetExTaxRevenueMinor = 0;
  let dailyIngredientSpendMinor = 0;
  let dailyPackagingSpendMinor = 0;
  let dailyWasteSpendMinor = 0;
  let dailyChannelFeeMinor = 0;
  let dailyNetContributionMinor = 0;

  for (let productIdx = 0; productIdx < input.overview.products.length; productIdx += 1) {
    const product = input.overview.products[productIdx]!;
    const savedEntry = savedProductPlans.get(product.productId);
    const mergedFormulas: Record<string, string> = {};
    if (savedEntry?.formulas !== undefined) {
      for (const [colKey, expr] of Object.entries(savedEntry.formulas)) {
        if (isCostFormulaColumn(colKey) && isValidCostFormulaString(expr)) {
          mergedFormulas[colKey] = expr;
        }
      }
    }
    const inputFormulaMap =
      input.productFormulas?.[product.productId] ??
      input.productFormulas?.[product.variantId];
    if (inputFormulaMap !== undefined) {
      for (const [colKey, expr] of Object.entries(inputFormulaMap)) {
        if (!isCostFormulaColumn(colKey)) continue;
        if (expr.length === 0) {
          delete mergedFormulas[colKey];
        } else if (isValidCostFormulaString(expr)) {
          mergedFormulas[colKey] = expr;
        }
      }
    }

    const weekUnits =
      productWeeks.get(product.variantId) ?? [0, 0, 0, 0, 0, 0, 0];
    const sevenDayUnits =
      weekUnits[0] +
      weekUnits[1] +
      weekUnits[2] +
      weekUnits[3] +
      weekUnits[4] +
      weekUnits[5] +
      weekUnits[6];
    const singleDayTargetUnits = productTargets.get(product.variantId) ?? 0;
    let effectiveDailyUnits =
      demandMode === "weekly" ? sevenDayUnits / 7 : singleDayTargetUnits;
    let dailyTargetUnits =
      demandMode === "weekly"
        ? Math.round(sevenDayUnits / 7)
        : singleDayTargetUnits;

    let effectiveSpoilagePct =
      productSpoilagePct.get(product.variantId) ?? 0;
    let productShelfFactor = Math.max(0.05, 1 - effectiveSpoilagePct / 100);

    let grossPriceMinor = clampInteger(
      input.priceOverridesMinor?.[product.variantId] ??
        input.priceOverridesMinor?.[product.productId] ??
        input.priceOverridesMinor?.[product.offerId] ??
        product.priceMinor,
      0,
      100_000_000,
    );

    const recipe =
      product.recipeId === null
        ? undefined
        : recipeCostsById.get(product.recipeId);
    const missingCostSet = new Set<string>(recipe?.missingCostItemIds ?? []);

    let directPackagingUnitCostMinor = 0;
    for (const pack of product.directPackagingInputs) {
      const item = itemsById.get(pack.inventoryItemId);
      const supplyRate = supplyRates.get(pack.inventoryItemId);
      const qty = scaledQuantityAmount(pack.quantity);
      const qtyInBase =
        item === undefined
          ? null
          : convertCostQuantity(qty, pack.quantity.unit, item.baseUnit);
      if (
        qtyInBase !== null &&
        supplyRate?.effectiveCostPerBaseUnitMinor != null
      ) {
        directPackagingUnitCostMinor +=
          qtyInBase * supplyRate.effectiveCostPerBaseUnitMinor;
      } else {
        missingCostSet.add(pack.inventoryItemId);
      }
    }

    const ingredientUnitCostMinor =
      recipe === undefined
        ? 0
        : recipe.ingredientBatchCostMinor / recipe.batchYield;
    const packagingUnitCostMinor =
      (recipe === undefined
        ? 0
        : recipe.packagingBatchCostMinor / recipe.batchYield) +
      directPackagingUnitCostMinor;
    const bomUnitCostMinor = ingredientUnitCostMinor + packagingUnitCostMinor;

    const digits = currencyMinorDigits(product.currency);
    const minorScale = 10 ** digits;
    const taxRateFraction =
      assumptions.includedTaxBps > 0
        ? assumptions.includedTaxBps / (10_000 + assumptions.includedTaxBps)
        : 0;
    const feeRateFraction = assumptions.channelFeeBps / 10_000;

    const buildFormulaCtx = (state: Readonly<{
      units: number;
      spoilPct: number;
      priceMinor: number;
      cogsMinor: number;
      wasteMinor: number;
      taxMinor: number;
      feeMinor: number;
      unitNetMinor: number;
      marginPct: number;
      netDayMinor: number;
      batchesPerDay: number;
    }>) => ({
      rowNumber: productIdx + 1,
      fulfillmentKind: product.fulfillmentKind,
      units: state.units,
      spoilPct: state.spoilPct,
      rejectPct: assumptions.prepRejectPct,
      priceMajor: state.priceMinor / minorScale,
      bomMajor: bomUnitCostMinor / minorScale,
      ingrMajor: ingredientUnitCostMinor / minorScale,
      packMajor: packagingUnitCostMinor / minorScale,
      cogsMajor: state.cogsMinor / minorScale,
      wasteMajor: state.wasteMinor / minorScale,
      taxMajor: state.taxMinor / minorScale,
      feeMajor: state.feeMinor / minorScale,
      taxFeeMajor: (state.taxMinor + state.feeMinor) / minorScale,
      taxPct: assumptions.includedTaxBps / 100,
      feePct: assumptions.channelFeeBps / 100,
      taxRate: taxRateFraction,
      feeRate: feeRateFraction,
      unitNetMajor: state.unitNetMinor / minorScale,
      marginPct: state.marginPct,
      netDayMajor: state.netDayMinor / minorScale,
      batchYield: recipe?.batchYield ?? 1,
      batchesPerDay: state.batchesPerDay,
    });

    if (mergedFormulas.units !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.units,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: bomUnitCostMinor,
          wasteMinor: 0,
          taxMinor: 0,
          feeMinor: 0,
          unitNetMinor: grossPriceMinor - bomUnitCostMinor,
          marginPct: 0,
          netDayMinor: 0,
          batchesPerDay: 1,
        }),
      );
      if (evaluated.ok) {
        dailyTargetUnits = clampInteger(evaluated.value, 0, 100_000);
        effectiveDailyUnits = dailyTargetUnits;
      }
    }

    if (mergedFormulas.spoil !== undefined && product.fulfillmentKind === "stocked") {
      const evaluated = evaluateCostFormula(
        mergedFormulas.spoil,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: bomUnitCostMinor,
          wasteMinor: 0,
          taxMinor: 0,
          feeMinor: 0,
          unitNetMinor: grossPriceMinor - bomUnitCostMinor,
          marginPct: 0,
          netDayMinor: 0,
          batchesPerDay: 1,
        }),
      );
      if (evaluated.ok) {
        effectiveSpoilagePct = clampNumber(evaluated.value, 0, 95);
        productShelfFactor = Math.max(0.05, 1 - effectiveSpoilagePct / 100);
      }
    }

    let formulaWasteUnitMinor = 0;
    let batchesPerDay = 0;
    let sevenDayBatches = 0;
    let producedUnits = 0;
    let unsoldAndRejectedUnits = 0;

    if (recipe !== undefined) {
      if (recipe.outputKind === "stocked") {
        for (let d = 0; d < 7; d += 1) {
          const dayU = weekUnits[d] ?? 0;
          if (dayU > 0) {
            const rawDay = dayU / productShelfFactor / rejectFactor;
            sevenDayBatches += Math.max(1, Math.ceil(rawDay / recipe.batchYield));
          }
        }
        if (demandMode === "weekly" && mergedFormulas.units === undefined) {
          batchesPerDay = Math.round((sevenDayBatches / 7) * 100) / 100;
          producedUnits = (sevenDayBatches * recipe.batchYield) / 7;
          unsoldAndRejectedUnits = Math.max(
            0,
            producedUnits - effectiveDailyUnits,
          );
          if (sevenDayUnits > 0) {
            const totalSevenDayIngredientCost =
              sevenDayBatches * recipe.ingredientBatchCostMinor;
            formulaWasteUnitMinor = Math.max(
              0,
              totalSevenDayIngredientCost / sevenDayUnits -
                ingredientUnitCostMinor,
            );
          } else {
            formulaWasteUnitMinor =
              ingredientUnitCostMinor *
              (1 / (productShelfFactor * rejectFactor) - 1);
          }
        } else if (dailyTargetUnits > 0) {
          const requiredRaw =
            dailyTargetUnits / productShelfFactor / rejectFactor;
          batchesPerDay = Math.max(
            1,
            Math.ceil(requiredRaw / recipe.batchYield),
          );
          producedUnits = batchesPerDay * recipe.batchYield;
          unsoldAndRejectedUnits = Math.max(
            0,
            producedUnits - dailyTargetUnits,
          );
          const totalBatchIngredientCost =
            batchesPerDay * recipe.ingredientBatchCostMinor;
          formulaWasteUnitMinor = Math.max(
            0,
            totalBatchIngredientCost / dailyTargetUnits -
              ingredientUnitCostMinor,
          );
        } else {
          formulaWasteUnitMinor =
            ingredientUnitCostMinor *
            (1 / (productShelfFactor * rejectFactor) - 1);
        }
      } else {
        sevenDayBatches = sevenDayUnits;
        batchesPerDay = effectiveDailyUnits;
        producedUnits =
          effectiveDailyUnits === 0
            ? 0
            : Math.round(effectiveDailyUnits * prepMultiplier * 100) / 100;
        unsoldAndRejectedUnits = Math.max(
          0,
          producedUnits - effectiveDailyUnits,
        );
        formulaWasteUnitMinor =
          (ingredientUnitCostMinor + packagingUnitCostMinor) *
          (prepMultiplier - 1);
      }
    } else {
      sevenDayBatches = sevenDayUnits;
    }

    const explicitCogsOverride =
      input.cogsOverridesMinor !== undefined &&
      product.productId in input.cogsOverridesMinor
        ? input.cogsOverridesMinor[product.productId] ?? null
        : savedEntry?.cogsOverrideMinor ?? null;

    let effectiveCogsUnitMinor =
      explicitCogsOverride !== null
        ? clampInteger(explicitCogsOverride, 0, 100_000_000)
        : bomUnitCostMinor;
    let hasCogsOverride = explicitCogsOverride !== null;

    if (mergedFormulas.cogs !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.cogs,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: effectiveCogsUnitMinor,
          wasteMinor: formulaWasteUnitMinor,
          taxMinor: 0,
          feeMinor: 0,
          unitNetMinor: 0,
          marginPct: 0,
          netDayMinor: 0,
          batchesPerDay,
        }),
      );
      if (evaluated.ok) {
        effectiveCogsUnitMinor = clampInteger(
          evaluated.value * minorScale,
          0,
          100_000_000,
        );
        hasCogsOverride = true;
      }
    }

    const explicitWasteOverride =
      input.wasteOverridesMinor !== undefined &&
      product.productId in input.wasteOverridesMinor
        ? input.wasteOverridesMinor[product.productId] ?? null
        : savedEntry?.wasteOverrideMinor ?? null;

    let wasteAndSurplusUnitMinor =
      explicitWasteOverride !== null
        ? clampInteger(explicitWasteOverride, 0, 100_000_000)
        : formulaWasteUnitMinor;
    let hasWasteOverride = explicitWasteOverride !== null;

    if (mergedFormulas.waste !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.waste,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: effectiveCogsUnitMinor,
          wasteMinor: wasteAndSurplusUnitMinor,
          taxMinor: 0,
          feeMinor: 0,
          unitNetMinor: 0,
          marginPct: 0,
          netDayMinor: 0,
          batchesPerDay,
        }),
      );
      if (evaluated.ok) {
        wasteAndSurplusUnitMinor = clampInteger(
          evaluated.value * minorScale,
          0,
          100_000_000,
        );
        hasWasteOverride = true;
      }
    }

    if (mergedFormulas.price !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.price,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: effectiveCogsUnitMinor,
          wasteMinor: wasteAndSurplusUnitMinor,
          taxMinor: 0,
          feeMinor: 0,
          unitNetMinor: 0,
          marginPct: 0,
          netDayMinor: 0,
          batchesPerDay,
        }),
      );
      if (evaluated.ok) {
        grossPriceMinor = clampInteger(
          evaluated.value * minorScale,
          0,
          100_000_000,
        );
      }
    }

    const includedTaxMinor = includedTaxOfGrossMinor(
      grossPriceMinor,
      assumptions.includedTaxBps,
    );
    const netExTaxPriceMinor = grossPriceMinor - includedTaxMinor;
    const channelFeeMinor = channelFeeOfGrossMinor(
      grossPriceMinor,
      assumptions.channelFeeBps,
    );

    const allInUnitCostMinor =
      effectiveCogsUnitMinor +
      wasteAndSurplusUnitMinor +
      includedTaxMinor +
      channelFeeMinor;
    let netContributionUnitMinor = grossPriceMinor - allInUnitCostMinor;

    if (mergedFormulas.unitNet !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.unitNet,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: effectiveCogsUnitMinor,
          wasteMinor: wasteAndSurplusUnitMinor,
          taxMinor: includedTaxMinor,
          feeMinor: channelFeeMinor,
          unitNetMinor: netContributionUnitMinor,
          marginPct:
            grossPriceMinor > 0
              ? (netContributionUnitMinor / grossPriceMinor) * 100
              : 0,
          netDayMinor: netContributionUnitMinor * effectiveDailyUnits,
          batchesPerDay,
        }),
      );
      if (evaluated.ok) {
        netContributionUnitMinor = Math.round(evaluated.value * minorScale);
      }
    }

    let netMarginPct =
      grossPriceMinor > 0
        ? (netContributionUnitMinor / grossPriceMinor) * 100
        : 0;

    if (mergedFormulas.margin !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.margin,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: effectiveCogsUnitMinor,
          wasteMinor: wasteAndSurplusUnitMinor,
          taxMinor: includedTaxMinor,
          feeMinor: channelFeeMinor,
          unitNetMinor: netContributionUnitMinor,
          marginPct: netMarginPct,
          netDayMinor: netContributionUnitMinor * effectiveDailyUnits,
          batchesPerDay,
        }),
      );
      if (evaluated.ok) {
        netMarginPct = clampNumber(evaluated.value, -500, 100);
      }
    }

    const itemDailyGross = grossPriceMinor * effectiveDailyUnits;
    const itemDailyTax = includedTaxMinor * effectiveDailyUnits;
    const itemDailyExTax = netExTaxPriceMinor * effectiveDailyUnits;
    const cogsScaleRatio =
      bomUnitCostMinor > 0 ? effectiveCogsUnitMinor / bomUnitCostMinor : 1;
    const itemDailyIngredient =
      (bomUnitCostMinor > 0
        ? ingredientUnitCostMinor * cogsScaleRatio
        : effectiveCogsUnitMinor) * effectiveDailyUnits;
    const itemDailyPackaging =
      (bomUnitCostMinor > 0 ? packagingUnitCostMinor * cogsScaleRatio : 0) *
      effectiveDailyUnits;
    const itemDailyWaste = wasteAndSurplusUnitMinor * effectiveDailyUnits;
    const itemDailyFee = channelFeeMinor * effectiveDailyUnits;
    const itemDailyAllIn = allInUnitCostMinor * effectiveDailyUnits;
    let itemDailyNet = netContributionUnitMinor * effectiveDailyUnits;

    if (mergedFormulas.netDay !== undefined) {
      const evaluated = evaluateCostFormula(
        mergedFormulas.netDay,
        buildFormulaCtx({
          units: dailyTargetUnits,
          spoilPct: effectiveSpoilagePct,
          priceMinor: grossPriceMinor,
          cogsMinor: effectiveCogsUnitMinor,
          wasteMinor: wasteAndSurplusUnitMinor,
          taxMinor: includedTaxMinor,
          feeMinor: channelFeeMinor,
          unitNetMinor: netContributionUnitMinor,
          marginPct: netMarginPct,
          netDayMinor: itemDailyNet,
          batchesPerDay,
        }),
      );
      if (evaluated.ok) {
        itemDailyNet = Math.round(evaluated.value * minorScale);
      }
    }

    const sevenDayGrossRevenueMinor = grossPriceMinor * sevenDayUnits;
    const sevenDayNetContributionMinor =
      netContributionUnitMinor * sevenDayUnits;

    dailyUnitsSold += effectiveDailyUnits;
    dailyGrossRevenueMinor += itemDailyGross;
    dailyIncludedTaxMinor += itemDailyTax;
    dailyNetExTaxRevenueMinor += itemDailyExTax;
    dailyIngredientSpendMinor += itemDailyIngredient;
    dailyPackagingSpendMinor += itemDailyPackaging;
    dailyWasteSpendMinor += itemDailyWaste;
    dailyChannelFeeMinor += itemDailyFee;
    dailyNetContributionMinor += itemDailyNet;

    const batchYieldForBom = recipe?.batchYield ?? 1;
    const rawBomLines: Array<
      Omit<CalculatedProductBomLine, "shareOfBomPct">
    > = [];
    if (recipe !== undefined) {
      for (const rLine of recipe.lines) {
        const item = itemsById.get(rLine.inventoryItemId);
        const sRate = supplyRates.get(rLine.inventoryItemId);
        const packInfo = resolveSupplyActivePack(item, sRate);
        const costPerUnitMinor = rLine.costPerBatchMinor / batchYieldForBom;
        rawBomLines.push({
          inventoryItemId: rLine.inventoryItemId,
          merchantCode: item?.merchantCode ?? "",
          name: rLine.name,
          category: rLine.category,
          source: "recipe",
          quantityPerBatch: rLine.quantityPerBatch,
          quantityPerUnit: rLine.quantityPerBatch / batchYieldForBom,
          unit: rLine.unit,
          baseUnit: item?.baseUnit ?? rLine.unit,
          activePackQuantity: packInfo.activePackQuantity,
          activePackUnit: packInfo.activePackUnit,
          activePackPriceMinor: packInfo.activePackPriceMinor,
          effectiveRatePerBaseUnitMinor:
            sRate?.effectiveCostPerBaseUnitMinor ??
            partRates.get(rLine.inventoryItemId) ??
            null,
          costPerBatchMinor: rLine.costPerBatchMinor,
          costPerUnitMinor,
          bulkUnlocked: rLine.bulkUnlocked,
          hasCostTerms: rLine.hasCostTerms,
          costSource: rLine.costSource,
          lotCostVariancePct: sRate?.lotCostVariancePct ?? null,
          reorderSuggested: sRate?.reorderSuggested ?? false,
        });
      }
    }
    for (const pack of product.directPackagingInputs) {
      const item = itemsById.get(pack.inventoryItemId);
      const sRate = supplyRates.get(pack.inventoryItemId);
      const packInfo = resolveSupplyActivePack(item, sRate);
      const qtyPerUnit = scaledQuantityAmount(pack.quantity);
      const qtyInBase =
        item === undefined
          ? null
          : convertCostQuantity(qtyPerUnit, pack.quantity.unit, item.baseUnit);
      const hasCostTerms =
        qtyInBase !== null && sRate?.effectiveCostPerBaseUnitMinor != null;
      const costPerUnitMinor =
        hasCostTerms && sRate?.effectiveCostPerBaseUnitMinor != null
          ? qtyInBase * sRate.effectiveCostPerBaseUnitMinor
          : 0;
      rawBomLines.push({
        inventoryItemId: pack.inventoryItemId,
        merchantCode: item?.merchantCode ?? "",
        name: item?.name ?? pack.inventoryItemId,
        category: item?.category ?? "packaging",
        source: "direct_packaging",
        quantityPerBatch: qtyPerUnit * batchYieldForBom,
        quantityPerUnit: qtyPerUnit,
        unit: pack.quantity.unit,
        baseUnit: item?.baseUnit ?? pack.quantity.unit,
        activePackQuantity: packInfo.activePackQuantity,
        activePackUnit: packInfo.activePackUnit,
        activePackPriceMinor: packInfo.activePackPriceMinor,
        effectiveRatePerBaseUnitMinor:
          sRate?.effectiveCostPerBaseUnitMinor ?? null,
        costPerBatchMinor: costPerUnitMinor * batchYieldForBom,
        costPerUnitMinor,
        bulkUnlocked: sRate?.bulkUnlocked ?? false,
        hasCostTerms,
        costSource: sRate?.costSource ?? "unpriced",
        lotCostVariancePct: sRate?.lotCostVariancePct ?? null,
        reorderSuggested: sRate?.reorderSuggested ?? false,
      });
    }

    const bomLines: CalculatedProductBomLine[] = rawBomLines.map((entry) => ({
      ...entry,
      shareOfBomPct:
        bomUnitCostMinor > 0
          ? (entry.costPerUnitMinor / bomUnitCostMinor) * 100
          : 0,
    }));

    const itemUsageInProduct = new Map<
      string,
      {
        displayQty: number;
        displayUnit: CostUnit;
        unitBomCostMinor: number;
        effectiveSoldBaseQty: number;
      }
    >();
    // A product that uses a part also uses the ingredients of the part.
    for (const bLine of bomLines.flatMap((line) => usesThroughParts(line))) {
      const existing = itemUsageInProduct.get(bLine.inventoryItemId);
      const qtyInBase =
        convertCostQuantity(
          bLine.quantityPerUnit,
          bLine.unit,
          bLine.baseUnit,
        ) ?? 0;
      const wasteMult =
        product.fulfillmentKind === "stocked"
          ? bLine.category === "packaging"
            ? 1
            : 1 / (productShelfFactor * rejectFactor)
          : prepMultiplier;
      const soldBase = qtyInBase * wasteMult;
      if (existing === undefined) {
        itemUsageInProduct.set(bLine.inventoryItemId, {
          displayQty: bLine.quantityPerUnit,
          displayUnit: bLine.unit,
          unitBomCostMinor: bLine.costPerUnitMinor,
          effectiveSoldBaseQty: soldBase,
        });
      } else {
        const convDisplay =
          convertCostQuantity(
            bLine.quantityPerUnit,
            bLine.unit,
            existing.displayUnit,
          ) ?? 0;
        itemUsageInProduct.set(bLine.inventoryItemId, {
          displayQty: existing.displayQty + convDisplay,
          displayUnit: existing.displayUnit,
          unitBomCostMinor: existing.unitBomCostMinor + bLine.costPerUnitMinor,
          effectiveSoldBaseQty: existing.effectiveSoldBaseQty + soldBase,
        });
      }
    }

    for (const [itemId, agg] of itemUsageInProduct) {
      const sRate = supplyRates.get(itemId);
      const compLotRate =
        assumptions.lotCostBasis === "weighted_lot"
          ? (sRate?.weightedLotCostPerBaseUnitMinor ??
            sRate?.fifoLotCostPerBaseUnitMinor ??
            null)
          : (sRate?.fifoLotCostPerBaseUnitMinor ??
            sRate?.weightedLotCostPerBaseUnitMinor ??
            null);
      const lotUnitDeltaMinor =
        compLotRate !== null && sRate?.standardCostPerBaseUnitMinor != null
          ? agg.effectiveSoldBaseQty *
            (compLotRate - sRate.standardCostPerBaseUnitMinor)
          : null;
      const lotMarginDeltaPct =
        lotUnitDeltaMinor !== null && grossPriceMinor > 0
          ? (-lotUnitDeltaMinor / grossPriceMinor) * 100
          : null;
      const allInSupplyUnitMinor =
        sRate?.effectiveCostPerBaseUnitMinor != null
          ? agg.effectiveSoldBaseQty * sRate.effectiveCostPerBaseUnitMinor
          : agg.unitBomCostMinor;
      const tenPctHikeUnitDeltaMinor = allInSupplyUnitMinor * 0.1;
      const tenPctHikeMarginDeltaPct =
        grossPriceMinor > 0
          ? (-tenPctHikeUnitDeltaMinor / grossPriceMinor) * 100
          : 0;
      const impact: CalculatedSupplySkuImpact = {
        productId: product.productId,
        productTitle: product.productTitle,
        quantityPerUnit: agg.displayQty,
        unit: agg.displayUnit,
        unitCostMinor: agg.unitBomCostMinor,
        currentMarginPct: netMarginPct,
        lotUnitDeltaMinor,
        lotMarginDeltaPct,
        tenPctHikeUnitDeltaMinor,
        tenPctHikeMarginDeltaPct,
      };
      const list = skuImpactsByItemId.get(itemId) ?? [];
      list.push({
        impact,
        weight:
          Math.max(1, sevenDayUnits) * Math.max(0.01, allInSupplyUnitMinor),
      });
      skuImpactsByItemId.set(itemId, list);
    }

    products.push({
      productId: product.productId,
      productTitle: product.productTitle,
      productType: product.productType,
      imageUrl: product.imageUrl ?? null,
      variantId: product.variantId,
      variantTitle: product.variantTitle,
      offerId: product.offerId,
      offerRevision: product.offerRevision,
      currency: product.currency,
      fulfillmentKind: product.fulfillmentKind,
      recipeId: product.recipeId,
      recipeRevision: recipe?.recipeRevision ?? null,
      recipeName: recipe?.name ?? null,
      batchYield: recipe?.batchYield ?? 1,
      effectiveSpoilagePct,
      weekUnits,
      sevenDayUnits,
      sevenDayBatches,
      dailyTargetUnits,
      batchesPerDay,
      producedUnits,
      unsoldAndRejectedUnits,
      grossPriceMinor,
      includedTaxMinor,
      netExTaxPriceMinor,
      ingredientUnitCostMinor,
      packagingUnitCostMinor,
      bomUnitCostMinor,
      effectiveCogsUnitMinor,
      hasCogsOverride,
      formulaWasteUnitMinor,
      wasteAndSurplusUnitMinor,
      hasWasteOverride,
      activeFormulas: mergedFormulas,
      channelFeeMinor,
      allInUnitCostMinor,
      netContributionUnitMinor,
      netMarginPct,
      dailyGrossRevenueMinor: itemDailyGross,
      dailyNetExTaxRevenueMinor: itemDailyExTax,
      dailyAllInCostMinor: itemDailyAllIn,
      dailyNetContributionMinor: itemDailyNet,
      sevenDayGrossRevenueMinor,
      sevenDayNetContributionMinor,
      missingCostItemIds: [...missingCostSet],
      bomLines,
    });
  }

  const enrichedSupplies: CalculatedSupplyUsage[] = supplies.map((supply) => {
    const entries = skuImpactsByItemId.get(supply.inventoryItemId) ?? [];
    const sorted = [...entries]
      .sort(
        (left, right) =>
          right.weight - left.weight ||
          left.impact.productTitle.localeCompare(right.impact.productTitle),
      )
      .map((entry) => entry.impact);
    return {
      ...supply,
      usedInProductCount: sorted.length,
      skuImpacts: sorted,
    };
  });

  const netMarginPct =
    dailyGrossRevenueMinor > 0
      ? (dailyNetContributionMinor / dailyGrossRevenueMinor) * 100
      : 0;
  const netMarginExTaxPct =
    dailyNetExTaxRevenueMinor > 0
      ? (dailyNetContributionMinor / dailyNetExTaxRevenueMinor) * 100
      : 0;

  const dailyLaborMinor = clampInteger(
    input.dailyLaborMinor ?? input.overview.costPlan?.dailyLaborMinor ?? 0,
    0,
    1_000_000_000,
  );
  const dailyRentMinor = clampInteger(
    input.dailyRentMinor ?? input.overview.costPlan?.dailyRentMinor ?? 0,
    0,
    1_000_000_000,
  );
  const dailyFixedCostMinor = dailyLaborMinor + dailyRentMinor;
  const dailyOperatingProfitMinor =
    dailyNetContributionMinor - dailyFixedCostMinor;
  const operatingMarginPct =
    dailyGrossRevenueMinor > 0
      ? (dailyOperatingProfitMinor / dailyGrossRevenueMinor) * 100
      : 0;
  const breakEvenUnitsPerDay =
    dailyFixedCostMinor === 0
      ? 0
      : dailyUnitsSold > 0 && dailyNetContributionMinor > 0
        ? Math.ceil(
            dailyFixedCostMinor / (dailyNetContributionMinor / dailyUnitsSold),
          )
        : null;

  return {
    assumptions,
    supplies: enrichedSupplies,
    parts,
    recipes,
    products,
    summary: {
      currency: input.overview.currency,
      dailyUnitsSold: Math.round(dailyUnitsSold * 100) / 100,
      dailyGrossRevenueMinor,
      dailyIncludedTaxMinor,
      dailyNetExTaxRevenueMinor,
      dailyIngredientSpendMinor,
      dailyPackagingSpendMinor,
      dailyWasteSpendMinor,
      dailyChannelFeeMinor,
      dailyTierSavingsMinor,
      unlockedBulkTierCount,
      missingSupplyCostCount,
      dailyNetContributionMinor,
      netMarginPct,
      netMarginExTaxPct,
      dailyLaborMinor,
      dailyRentMinor,
      dailyFixedCostMinor,
      dailyOperatingProfitMinor,
      operatingMarginPct,
      breakEvenUnitsPerDay,
      monthlyGrossRevenueMinor:
        dailyGrossRevenueMinor * assumptions.operatingDaysPerMonth,
      monthlyNetContributionMinor:
        dailyNetContributionMinor * assumptions.operatingDaysPerMonth,
      monthlyFixedCostMinor:
        dailyFixedCostMinor * assumptions.operatingDaysPerMonth,
      monthlyOperatingProfitMinor:
        dailyOperatingProfitMinor * assumptions.operatingDaysPerMonth,
    },
  };
}

/** The depth of parts in parts that the usage follows: a guard for a cycle. */
const PART_DEPTH_LIMIT = 8;

function resolveSupplyActivePack(
  item: SupplyCostItem | undefined,
  supplyRate: CalculatedSupplyUsage | undefined,
): Readonly<{
  activePackQuantity: number | null;
  activePackUnit: CostUnit | null;
  activePackPriceMinor: number | null;
}> {
  if (
    supplyRate === undefined ||
    supplyRate.effectiveCostPerBaseUnitMinor === null
  ) {
    return {
      activePackQuantity: null,
      activePackUnit: null,
      activePackPriceMinor: null,
    };
  }
  const terms = item?.costTerms ?? null;
  if (
    supplyRate.costSource === "fifo_lot" &&
    supplyRate.fifoEquivalentPackPriceMinor !== null
  ) {
    return terms !== null
      ? {
          activePackQuantity: terms.packQuantity,
          activePackUnit: terms.packUnit,
          activePackPriceMinor: supplyRate.fifoEquivalentPackPriceMinor,
        }
      : {
          activePackQuantity: 1,
          activePackUnit: supplyRate.baseUnit,
          activePackPriceMinor: Math.round(
            supplyRate.effectiveCostPerBaseUnitMinor,
          ),
        };
  }
  if (
    supplyRate.costSource === "weighted_lot" &&
    supplyRate.weightedEquivalentPackPriceMinor !== null
  ) {
    return terms !== null
      ? {
          activePackQuantity: terms.packQuantity,
          activePackUnit: terms.packUnit,
          activePackPriceMinor: supplyRate.weightedEquivalentPackPriceMinor,
        }
      : {
          activePackQuantity: 1,
          activePackUnit: supplyRate.baseUnit,
          activePackPriceMinor: Math.round(
            supplyRate.effectiveCostPerBaseUnitMinor,
          ),
        };
  }
  if (supplyRate.costSource === "bulk_tier" && terms?.bulkTier != null) {
    return {
      activePackQuantity: terms.bulkTier.packQuantity,
      activePackUnit: terms.packUnit,
      activePackPriceMinor: terms.bulkTier.packPriceMinor,
    };
  }
  if (terms !== null) {
    return {
      activePackQuantity: terms.packQuantity,
      activePackUnit: terms.packUnit,
      activePackPriceMinor: terms.packPriceMinor,
    };
  }
  return {
    activePackQuantity: null,
    activePackUnit: null,
    activePackPriceMinor: null,
  };
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

export * from "./costs-actuals.ts";
export * from "./costs-forecast.ts";
