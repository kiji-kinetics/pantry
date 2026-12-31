import { assertNever } from "@kiji-kinetics/std";
import type { GrinderModel } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { TravelRoute } from "../../scenario.ts";
import type { CarryoverMiseEnPlaceLot } from "./mise-en-place.ts";

export type BakeryShiftInput = Readonly<{
  financierLoads: number;
  milkTeaBatches: number;
  customTravel?: readonly TravelRoute[];
}>;

export type BakeryShiftOptions = Readonly<{
  financierLoads: number;
  piesPerType: 0 | 3 | 6;
  financierWaves: 1 | 2 | 3;
  waveIntervalMinutes: number;
  reorderThresholdUnits?: number;
  carryoverMiseEnPlace?: readonly CarryoverMiseEnPlaceLot[];
  mouldCount: 2 | 3;
  coolingGridSlots: 2 | 3 | 4;
  demandPreset: "steady" | "rush" | "gift-box-surge";
  shiftBreakPolicy: "staggered-relief" | "fixed-window" | "continuous-no-break";
  walkSpeedPreset: "standard" | "brisk" | "congested-aisle";
  customTravel?: readonly TravelRoute[];
  sesameBatches: number;
  sesameRoast: "skip" | "refresh";
  sesameCoolingSeconds: number;
  sesamePreparation: "baseline" | "early";
  milkTeaBatches: number;
  espressoOrders: number;
  espressoAppliance: "linea" | "eagle-one";
  pourOverOrders: number;
  coffeeGrinder: GrinderModel;
  workers: 1 | 2;
  hobZones: 1 | 2;
  panCount: 2 | 3 | 4;
  nativeColdHandling: boolean;
  miseEnPlace: "day-before" | "same-morning";
  stationRoles: boolean;
  baristaHelpsProduction: boolean;
  orderPriority: boolean;
  milkJugs: 1 | 2 | 3;
  strainers: 1 | 2;
  barScale: boolean;
  cupWarming: "espresso-tap" | "pan";
}>;

export type BakeryServiceShiftInput = BakeryShiftOptions &
  (Readonly<{ kind: "morning-shift" }> | Readonly<{ kind: "six-hour-shift" }>);

export const SIX_HOUR_SHIFT_SECONDS = 21_600;
export const MORNING_SHIFT_SECONDS = 28_800;

export function shiftHorizonSeconds(input: BakeryServiceShiftInput): number {
  switch (input.kind) {
    case "morning-shift":
      return MORNING_SHIFT_SECONDS;
    case "six-hour-shift":
      return SIX_HOUR_SHIFT_SECONDS;
    default:
      return assertNever(input);
  }
}

export function morningShiftRecipeInput(
  overrides: Partial<BakeryShiftOptions> = {},
): BakeryServiceShiftInput {
  return {
    financierLoads: 1,
    piesPerType: 6,
    financierWaves: 1,
    waveIntervalMinutes: 45,
    mouldCount: 2,
    coolingGridSlots: 4,
    demandPreset: "rush",
    shiftBreakPolicy: "staggered-relief",
    walkSpeedPreset: "standard",
    sesameBatches: 2,
    sesameRoast: "refresh",
    sesameCoolingSeconds: 1_500,
    sesamePreparation: "baseline",
    milkTeaBatches: 2,
    espressoOrders: 2,
    espressoAppliance: "linea",
    pourOverOrders: 2,
    coffeeGrinder: "option-o-lagom-casa",
    workers: 2,
    hobZones: 1,
    panCount: 4,
    nativeColdHandling: true,
    miseEnPlace: "day-before",
    stationRoles: true,
    orderPriority: true,
    milkJugs: 3,
    strainers: 2,
    barScale: true,
    cupWarming: "espresso-tap",
    baristaHelpsProduction: false,
    ...overrides,
    kind: "morning-shift",
  };
}

export function sixHourShiftRecipeInput(
  overrides: Partial<BakeryShiftOptions> = {},
): BakeryServiceShiftInput {
  return {
    financierLoads: 1,
    piesPerType: 6,
    financierWaves: 2,
    waveIntervalMinutes: 75,
    mouldCount: 2,
    coolingGridSlots: 4,
    demandPreset: "steady",
    shiftBreakPolicy: "staggered-relief",
    walkSpeedPreset: "standard",
    sesameBatches: 2,
    sesameRoast: "refresh",
    sesameCoolingSeconds: 1_500,
    sesamePreparation: "baseline",
    milkTeaBatches: 3,
    espressoOrders: 4,
    espressoAppliance: "linea",
    pourOverOrders: 2,
    coffeeGrinder: "option-o-lagom-casa",
    workers: 2,
    hobZones: 2,
    panCount: 4,
    nativeColdHandling: true,
    miseEnPlace: "day-before",
    stationRoles: true,
    baristaHelpsProduction: false,
    orderPriority: true,
    milkJugs: 3,
    strainers: 2,
    barScale: true,
    cupWarming: "espresso-tap",
    ...overrides,
    kind: "six-hour-shift",
  };
}
