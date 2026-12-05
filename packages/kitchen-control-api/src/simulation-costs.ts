import type { CostsOverview } from "./costs.ts";

/**
 * Plan 107 (Phase 2): Pure reverse-loop projection from simulation results and
 * floor layout power ratings into Plan 86 Costs & margins metrics.
 *
 * Every output is explicitly labelled `source: "simulated"` so operators never
 * confuse simulated estimates with actual accounting or realized sales.
 */

export type SimulationProductOutcomeInput = Readonly<{
  workflowId: string;
  productId: string;
  productName: string;
  commerceInventoryItemId: string | null;
  demandedPieces: number;
  producedPieces: number;
  rejectedPieces: number;
  stockoutPieces: number;
  /** Total attended worker seconds spent on this workflow's tasks. */
  handsOnWorkerSeconds: number;
}>;

export type SimulationEquipmentDutyInput = Readonly<{
  equipmentId: string;
  label: string;
  activeSeconds: number;
  ratedKw: number;
}>;

type ProjectSimulationToCostsInput = Readonly<{
  scenarioId: string;
  scenarioTitle: string;
  /** Total simulated shift duration in seconds. */
  completedAtSeconds: number;
  /** Standard planned shift duration in seconds (default 28_800 = 8 hours). */
  standardShiftSeconds?: number;
  /** Total worker busy seconds across all staff in the simulated shift. */
  totalWorkerBusySeconds: number;
  /** Total scheduled worker capacity seconds across all staff. */
  totalWorkerCapacitySeconds: number;
  /** Hourly staff rate in minor currency units (fallback when overview has no hourly rate). */
  hourlyLaborRateMinor: number;
  /** Electricity price in minor currency units per kWh (e.g. 32 JPY/kWh). */
  electricityRateMinorPerKwh: number;
  /** Simulated shelf waste percentage (0..100). */
  shelfWastePct: number;
  products: readonly SimulationProductOutcomeInput[];
  equipmentDuty: readonly SimulationEquipmentDutyInput[];
  /** Live Plan 86 Costs overview supplying currency, prices, and forecast thresholds. */
  costOverview: Pick<
    CostsOverview,
    "currency" | "products" | "costPlan"
  >;
}>;

type SimulatedSkuCostProjection = Readonly<{
  workflowId: string;
  productId: string;
  productName: string;
  commerceInventoryItemId: string | null;
  producedPieces: number;
  handsOnStaffMinutes: number;
  handsOnMinutesPerPiece: number;
  laborCostMinor: number;
  allocatedEnergyKwh: number;
  allocatedEnergyCostMinor: number;
  predictedWastePieces: number;
  predictedWasteCostMinor: number;
  stockoutPieces: number;
  stockoutLostMarginMinor: number;
}>;

type SimulatedEquipmentEnergyLine = Readonly<{
  equipmentId: string;
  label: string;
  activeMinutes: number;
  ratedKw: number;
  energyKwh: number;
  energyCostMinor: number;
}>;

export type SimulationCostProjection = Readonly<{
  source: "simulated";
  scenarioId: string;
  scenarioTitle: string;
  currency: string;
  totalHandsOnStaffMinutes: number;
  workerUtilizationPct: number;
  extraShiftTriggered: boolean;
  extraShiftCostMinor: number;
  totalLaborCostMinor: number;
  totalEnergyKwh: number;
  totalEnergyCostMinor: number;
  totalPredictedWastePieces: number;
  totalPredictedWasteCostMinor: number;
  totalStockoutPieces: number;
  totalStockoutLostMarginMinor: number;
  /** Combined daily simulated cost delta (labor + energy + waste + extra shift + lost margin). */
  totalSimulatedImpactMinor: number;
  equipmentEnergy: readonly SimulatedEquipmentEnergyLine[];
  skuProjections: readonly SimulatedSkuCostProjection[];
}>;

const DEFAULT_STANDARD_SHIFT_SECONDS = 8 * 3_600;
const FALLBACK_UNIT_PRICE_MINOR = 350;
const FALLBACK_UNIT_COGS_MINOR = 140;

/**
 * Pure projection from Tier-1/Tier-2 simulation resource history and floor
 * layout `ratedKw` values into Plan 86 Costs & margins P&L figures.
 */
export function projectSimulationToCosts(
  input: ProjectSimulationToCostsInput,
): SimulationCostProjection {
  const { costOverview } = input;
  const currency = costOverview.currency;
  const standardShiftSeconds = Math.max(
    600,
    input.standardShiftSeconds ?? DEFAULT_STANDARD_SHIFT_SECONDS,
  );
  const hourlyRate = Math.max(0, input.hourlyLaborRateMinor);
  const kwhRate = Math.max(0, input.electricityRateMinorPerKwh);

  // Compute appliance energy from active duty seconds × ratedKw (single source of truth).
  let totalEnergyKwh = 0;
  let totalEnergyCostMinor = 0;
  const equipmentEnergy: SimulatedEquipmentEnergyLine[] = input.equipmentDuty.map(
    (eq) => {
      const activeSeconds = Math.max(0, eq.activeSeconds);
      const energyKwh = Number(((activeSeconds / 3_600) * Math.max(0, eq.ratedKw)).toFixed(4));
      const energyCostMinor = Math.round(energyKwh * kwhRate);
      totalEnergyKwh += energyKwh;
      totalEnergyCostMinor += energyCostMinor;
      return {
        equipmentId: eq.equipmentId,
        label: eq.label,
        activeMinutes: Number((activeSeconds / 60).toFixed(2)),
        ratedKw: eq.ratedKw,
        energyKwh,
        energyCostMinor,
      };
    },
  );
  totalEnergyKwh = Number(totalEnergyKwh.toFixed(4));

  const workerUtilizationPct =
    input.totalWorkerCapacitySeconds > 0
      ? Number(
          Math.min(
            100,
            (input.totalWorkerBusySeconds / input.totalWorkerCapacitySeconds) * 100,
          ).toFixed(1),
        )
      : 0;
  const forecast = costOverview.costPlan.forecast;
  const extraShiftTriggered =
    input.completedAtSeconds > standardShiftSeconds || workerUtilizationPct >= 92;
  const extraShiftCostMinor = extraShiftTriggered
    ? Math.round((forecast?.extraShiftWeeklyMinor ?? 0) / 7)
    : 0;

  // Match Commerce products by finishedGoodItemId, productId, or title for unit price.
  const priceByKey = new Map<string, number>();
  for (const product of costOverview.products) {
    if (product.finishedGoodItemId !== null) {
      priceByKey.set(product.finishedGoodItemId, product.priceMinor);
    }
    priceByKey.set(product.productId, product.priceMinor);
    priceByKey.set(product.productTitle.toLowerCase(), product.priceMinor);
  }

  const totalProduced = Math.max(
    1,
    input.products.reduce((sum, p) => sum + Math.max(0, p.producedPieces), 0),
  );
  const shelfWasteFrac = Math.max(0, Math.min(1, input.shelfWastePct / 100));

  let totalHandsOnStaffMinutes = 0;
  let totalLaborCostMinor = 0;
  let totalPredictedWastePieces = 0;
  let totalPredictedWasteCostMinor = 0;
  let totalStockoutPieces = 0;
  let totalStockoutLostMarginMinor = 0;

  const skuProjections: SimulatedSkuCostProjection[] = input.products.map(
    (sku) => {
      const produced = Math.max(0, sku.producedPieces);
      const handsOnStaffMinutes = Number((sku.handsOnWorkerSeconds / 60).toFixed(2));
      const handsOnMinutesPerPiece =
        produced > 0 ? Number((handsOnStaffMinutes / produced).toFixed(2)) : 0;
      const laborCostMinor = Math.round((handsOnStaffMinutes / 60) * hourlyRate);
      const share = produced / totalProduced;
      const allocatedEnergyKwh = Number((totalEnergyKwh * share).toFixed(4));
      const allocatedEnergyCostMinor = Math.round(totalEnergyCostMinor * share);

      const unitPrice =
        (sku.commerceInventoryItemId !== null
          ? priceByKey.get(sku.commerceInventoryItemId)
          : undefined) ??
        priceByKey.get(sku.productId) ??
        priceByKey.get(sku.productName.toLowerCase()) ??
        FALLBACK_UNIT_PRICE_MINOR;
      const estimatedUnitCogs = Math.min(
        unitPrice,
        Math.max(1, Math.round(unitPrice * 0.4)),
      );
      const unitMargin = Math.max(0, unitPrice - estimatedUnitCogs);
      const unitWasteCost = estimatedUnitCogs || FALLBACK_UNIT_COGS_MINOR;

      const predictedShelfWaste = Math.round(produced * shelfWasteFrac);
      const predictedWastePieces = Math.max(0, sku.rejectedPieces) + predictedShelfWaste;
      const predictedWasteCostMinor = predictedWastePieces * unitWasteCost;
      const stockoutPieces = Math.max(0, sku.stockoutPieces);
      const stockoutLostMarginMinor = stockoutPieces * unitMargin;

      totalHandsOnStaffMinutes += handsOnStaffMinutes;
      totalLaborCostMinor += laborCostMinor;
      totalPredictedWastePieces += predictedWastePieces;
      totalPredictedWasteCostMinor += predictedWasteCostMinor;
      totalStockoutPieces += stockoutPieces;
      totalStockoutLostMarginMinor += stockoutLostMarginMinor;

      return {
        workflowId: sku.workflowId,
        productId: sku.productId,
        productName: sku.productName,
        commerceInventoryItemId: sku.commerceInventoryItemId,
        producedPieces: produced,
        handsOnStaffMinutes,
        handsOnMinutesPerPiece,
        laborCostMinor,
        allocatedEnergyKwh,
        allocatedEnergyCostMinor,
        predictedWastePieces,
        predictedWasteCostMinor,
        stockoutPieces,
        stockoutLostMarginMinor,
      };
    },
  );

  totalHandsOnStaffMinutes = Number(totalHandsOnStaffMinutes.toFixed(2));
  const totalSimulatedImpactMinor =
    totalLaborCostMinor +
    extraShiftCostMinor +
    totalEnergyCostMinor +
    totalPredictedWasteCostMinor +
    totalStockoutLostMarginMinor;

  return {
    source: "simulated",
    scenarioId: input.scenarioId,
    scenarioTitle: input.scenarioTitle,
    currency,
    totalHandsOnStaffMinutes,
    workerUtilizationPct,
    extraShiftTriggered,
    extraShiftCostMinor,
    totalLaborCostMinor,
    totalEnergyKwh,
    totalEnergyCostMinor,
    totalPredictedWastePieces,
    totalPredictedWasteCostMinor,
    totalStockoutPieces,
    totalStockoutLostMarginMinor,
    totalSimulatedImpactMinor,
    equipmentEnergy,
    skuProjections,
  };
}
