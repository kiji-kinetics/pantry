import {
  FORECAST_CAPEX_MINOR_CELL_KEY,
  FORECAST_DEMAND_CURVE_CELL_KEY,
  FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
  FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
  FORECAST_OPENING_CASH_CELL_KEY,
  FORECAST_SUPPLIER_TERMS_CELL_KEY,
  OVERHEAD_LABOR_CELL_KEY,
  OVERHEAD_RENT_CELL_KEY,
  SCENARIO_PRESET_CELL_KEY,
  forecastWeekIndexCellKey,
  lotInvoiceFieldCellKey,
  productCogsCellKey,
  productDailyCellKey,
  productDayCellKey,
  productFormulaCellKey,
  productSensitivityCellKey,
  productSpoilCellKey,
  productWasteCellKey,
  supplyFieldCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";
import { COST_FORMULA_COLUMNS } from "@kiji-kinetics/kitchen-control-api";

export function supplyItemCellKeys(inventoryItemId: string): string[] {
  return [
    supplyFieldCellKey(inventoryItemId, "packQuantity"),
    supplyFieldCellKey(inventoryItemId, "packUnit"),
    supplyFieldCellKey(inventoryItemId, "packPriceMajor"),
    supplyFieldCellKey(inventoryItemId, "bulkMin7dQuantity"),
    supplyFieldCellKey(inventoryItemId, "bulkPackQuantity"),
    supplyFieldCellKey(inventoryItemId, "bulkPackPriceMajor"),
  ];
}

export function lotInvoiceCellKeys(lotId: string): string[] {
  return [
    lotInvoiceFieldCellKey(lotId, "invoiceReference"),
    lotInvoiceFieldCellKey(lotId, "invoiceTotalMajor"),
  ];
}

export function costPlanCellKeys(
  plan: Readonly<{
    dailyLaborMinor: number | null;
    dailyRentMinor: number | null;
    hasForecast: boolean;
    products: readonly Readonly<{
      productId: string;
      priceSensitivity?: unknown;
    }>[];
  }>,
): string[] {
  const keys: string[] = [SCENARIO_PRESET_CELL_KEY];
  if (plan.dailyLaborMinor !== null) {
    keys.push(OVERHEAD_LABOR_CELL_KEY);
  }
  if (plan.dailyRentMinor !== null) {
    keys.push(OVERHEAD_RENT_CELL_KEY);
  }
  if (plan.hasForecast) {
    keys.push(
      FORECAST_OPENING_CASH_CELL_KEY,
      FORECAST_DEMAND_CURVE_CELL_KEY,
      FORECAST_SUPPLIER_TERMS_CELL_KEY,
      FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
      FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
      FORECAST_CAPEX_MINOR_CELL_KEY,
    );
    for (let week = 0; week < 12; week += 1) {
      keys.push(forecastWeekIndexCellKey(week));
    }
  }
  for (const { productId, priceSensitivity } of plan.products) {
    if (priceSensitivity !== undefined) {
      keys.push(productSensitivityCellKey(productId));
    }
    keys.push(
      productDailyCellKey(productId),
      productSpoilCellKey(productId),
      productCogsCellKey(productId),
      productWasteCellKey(productId),
    );
    for (const column of COST_FORMULA_COLUMNS) {
      keys.push(productFormulaCellKey(productId, column));
    }
    for (let day = 0; day < 7; day += 1) {
      keys.push(productDayCellKey(productId, day));
    }
  }
  return keys;
}
