import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import type {
  CafeBeverageSpec,
  VitrineOrderChannel,
  VitrineOrderOverride,
  VitrineOrderTemplate,
  VitrineRefillWave,
  VitrineRushPresetId,
  VitrineRushPresetSpec,
} from "./vitrine-types.ts";

export const VITRINE_ORDER_CHANNELS: readonly Readonly<{
  id: VitrineOrderChannel;
  label: string;
}>[] = [
  { id: "counter", label: "Counter POS" },
  { id: "qr-order", label: "Table QR" },
  { id: "walk-in", label: "Walk-in" },
  { id: "click-collect", label: "Click & Collect" },
  { id: "boutique", label: "Boutique" },
];

export const VITRINE_REFILL_YIELD = {
  openingLoosePieces: 12,
  openingBallotinBoxes: 3,
  looseCapacity: 24,
  ballotinCapacity: 8,
  lowStockThresholdLoose: 5,
  piecesPerBallotinBox: 5,
  loosePiecesPerBatchWave: 5,
  ballotinBoxesPerBatchWave: 2,
  totalPiecesPerBatchWave: 15,
} as const;

export const CAFE_BEVERAGE_ROTATION: readonly CafeBeverageSpec[] = [
  {
    recipe: "espresso",
    shortName: "Double Espresso (61E)",
    label: (c) => `${c}× Double Espresso (${c * 36} g · 61E)`,
    equipment: "Linea Classic S · Group 1",
    brewSecondsPerCup: 55,
  },
  {
    recipe: "black-sesame-milk",
    shortName: "Black Sesame Milk (61B)",
    label: (c) => `${c}× Black Sesame Milk (${c * 220} mL · 61B)`,
    equipment: "Heated Milk Mixer & Bar Jug",
    brewSecondsPerCup: 90,
  },
  {
    recipe: "ginger-black-tea",
    shortName: "Ginger Black Tea (61C)",
    label: (c) => `${c}× Ginger Black Tea (${c * 250} mL · 61C)`,
    equipment: "Bar Induction Hob & Strainer",
    brewSecondsPerCup: 95,
  },
  {
    recipe: "ginger-milk-tea",
    shortName: "Ginger Milk Tea (61D)",
    label: (c) => `${c}× Ginger Milk Tea (${c * 250} mL · 61D)`,
    equipment: "Bar Induction Hob & Pre-warmed Cup",
    brewSecondsPerCup: 110,
  },
  {
    recipe: "siphon-coffee",
    shortName: "Hario Siphon Coffee (61E)",
    label: (c) => `${c}× Hario Siphon Coffee (${c * 240} mL · 61E)`,
    equipment: "Hario ECA-3-B Vacuum Siphon",
    brewSecondsPerCup: 105,
  },
];

export const VITRINE_ORDER_TEMPLATES_BY_PRESET: Readonly<
  Record<VitrineRushPresetId, readonly VitrineOrderTemplate[]>
> = {
  quiet: [
    {
      id: "ORD-101",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Morning Espresso & 2 Warm Financiers",
      orderedAt: 10 * 60,
      loosePieces: 2,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-102",
      channel: "qr-order",
      channelLabel: "Table QR",
      label: "1 Gold-Ribbon Ballotin + 1 Loose Financier",
      orderedAt: 22 * 60,
      loosePieces: 1,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-103",
      channel: "walk-in",
      channelLabel: "Walk-in",
      label: "Morning Pastry Pair (2 Loose Financiers)",
      orderedAt: 36 * 60,
      loosePieces: 2,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-104",
      channel: "boutique",
      channelLabel: "Boutique",
      label: "1 Ballotin Gift Box + 2 Loose Financiers",
      orderedAt: 52 * 60,
      loosePieces: 2,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-105",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Late-Morning Café Duo (2 Loose Financiers)",
      orderedAt: 68 * 60,
      loosePieces: 2,
      ballotinBoxes: 0,
    },
  ],
  normal: [
    {
      id: "ORD-101",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Morning Espresso & 3 Warm Financiers",
      orderedAt: 8 * 60,
      loosePieces: 3,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-102",
      channel: "qr-order",
      channelLabel: "Table QR",
      label: "1 Gold-Ribbon Ballotin + 2 Loose Financiers",
      orderedAt: 16 * 60,
      loosePieces: 2,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-103",
      channel: "walk-in",
      channelLabel: "Walk-in",
      label: "Patisserie Tasting Flight (4 Loose Financiers)",
      orderedAt: 25 * 60,
      loosePieces: 4,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-104",
      channel: "click-collect",
      channelLabel: "Click & Collect",
      label: "2 Ballotin Gift Boxes + 2 Loose Financiers",
      orderedAt: 34 * 60,
      loosePieces: 2,
      ballotinBoxes: 2,
    },
    {
      id: "ORD-105",
      channel: "boutique",
      channelLabel: "Boutique",
      label: "1 Ballotin Gift Box + 3 Loose Financiers",
      orderedAt: 42 * 60,
      loosePieces: 3,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-106",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Café Gourmand Set (1 Ballotin + 3 Loose)",
      orderedAt: 53 * 60,
      loosePieces: 3,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-107",
      channel: "qr-order",
      channelLabel: "Table QR",
      label: "Office Gift Order (2 Ballotins + 2 Loose)",
      orderedAt: 64 * 60,
      loosePieces: 2,
      ballotinBoxes: 2,
    },
    {
      id: "ORD-108",
      channel: "walk-in",
      channelLabel: "Walk-in",
      label: "Late-Morning Showcase Box (1 Ballotin + 4 Loose)",
      orderedAt: 75 * 60,
      loosePieces: 4,
      ballotinBoxes: 1,
    },
  ],
  "weekend-rush": [
    {
      id: "ORD-101",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Early Rush Espresso & 4 Warm Financiers",
      orderedAt: 5 * 60,
      loosePieces: 4,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-102",
      channel: "qr-order",
      channelLabel: "Table QR",
      label: "Weekend Brunch Table (1 Ballotin + 3 Loose)",
      orderedAt: 11 * 60,
      loosePieces: 3,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-103",
      channel: "click-collect",
      channelLabel: "Click & Collect",
      label: "VIP Gift Pre-Order (2 Ballotins + 2 Loose)",
      orderedAt: 17 * 60,
      loosePieces: 2,
      ballotinBoxes: 2,
    },
    {
      id: "ORD-104",
      channel: "walk-in",
      channelLabel: "Walk-in",
      label: "Family Tasting Flight (4 Loose Financiers)",
      orderedAt: 23 * 60,
      loosePieces: 4,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-105",
      channel: "boutique",
      channelLabel: "Boutique",
      label: "Hostess Gift Box (1 Ballotin + 3 Loose)",
      orderedAt: 29 * 60,
      loosePieces: 3,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-106",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Café Counter Flight (3 Loose Financiers)",
      orderedAt: 35 * 60,
      loosePieces: 3,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-107",
      channel: "click-collect",
      channelLabel: "Click & Collect",
      label: "Weekend Celebration Box (2 Ballotins + 2 Loose)",
      orderedAt: 41 * 60,
      loosePieces: 2,
      ballotinBoxes: 2,
    },
    {
      id: "ORD-108",
      channel: "qr-order",
      channelLabel: "Table QR",
      label: "Patio Brunch Table (1 Ballotin + 3 Loose)",
      orderedAt: 48 * 60,
      loosePieces: 3,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-109",
      channel: "walk-in",
      channelLabel: "Walk-in",
      label: "Boutique Showcase Trio (3 Loose Financiers)",
      orderedAt: 55 * 60,
      loosePieces: 3,
      ballotinBoxes: 0,
    },
    {
      id: "ORD-110",
      channel: "boutique",
      channelLabel: "Boutique",
      label: "Gold-Ribbon Gift Pair (2 Ballotins + 2 Loose)",
      orderedAt: 62 * 60,
      loosePieces: 2,
      ballotinBoxes: 2,
    },
    {
      id: "ORD-111",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "Mid-Morning Gourmand Set (1 Ballotin + 3 Loose)",
      orderedAt: 69 * 60,
      loosePieces: 3,
      ballotinBoxes: 1,
    },
    {
      id: "ORD-112",
      channel: "walk-in",
      channelLabel: "Walk-in",
      label: "Late Rush Assortment (1 Ballotin + 4 Loose)",
      orderedAt: 76 * 60,
      loosePieces: 4,
      ballotinBoxes: 1,
    },
  ],
};

export const VITRINE_RUSH_PRESETS: readonly VitrineRushPresetSpec[] = [
  {
    id: "quiet",
    label: "Quiet morning (5 orders · 19 pcs)",
    shortLabel: "Quiet morning",
    description:
      "Light café traffic — opening stock covers early demand (auto-scales to 2 batches · 2 workers · 4 oven trays).",
    orderCount: 5,
    totalRequestedPieces: 19,
    recommendedBatchCount: 2,
    recommendedWorkerCount: 2,
    recommendedOvenTrays: 4,
    recommendedHorizonMinutes: 120,
  },
  {
    id: "normal",
    label: "Normal morning (8 orders · 48 pcs)",
    shortLabel: "Normal morning",
    description:
      "Standard boutique traffic — ORD-105 waits for Wave 1 refill (auto-scales to 3 batches · 2 workers · 4 oven trays).",
    orderCount: 8,
    totalRequestedPieces: 48,
    recommendedBatchCount: 3,
    recommendedWorkerCount: 2,
    recommendedOvenTrays: 4,
    recommendedHorizonMinutes: 120,
  },
  {
    id: "weekend-rush",
    label: "Weekend rush (12 orders · 91 pcs)",
    shortLabel: "Weekend rush",
    description:
      "Heavy Saturday traffic — early stockout queues orders across Waves 1–5 (auto-scales to 5 batches · 3 workers · 6 oven trays).",
    orderCount: 12,
    totalRequestedPieces: 91,
    recommendedBatchCount: 5,
    recommendedWorkerCount: 3,
    recommendedOvenTrays: 6,
    recommendedHorizonMinutes: 150,
  },
] as const;

/**
 * The customer demand that a vitrine query reads: a rush preset with the
 * edits of a person. The caller owns it; this package keeps no demand.
 */
export type VitrineDemand = Readonly<{
  preset: VitrineRushPresetId;
  autoScaleBatches: boolean;
  /** The edits of the orders, by order id. */
  overrides: ReadonlyMap<string, VitrineOrderOverride>;
  /** The orders that a person added to the preset. */
  added: readonly VitrineOrderTemplate[];
}>;

/** The demand of a rush preset with no edits. */
export function presetVitrineDemand(
  preset: VitrineRushPresetId,
): VitrineDemand {
  return { preset, autoScaleBatches: true, overrides: new Map(), added: [] };
}

export function snapOrderMinutesToNearestWave(
  rawMinutes: number,
  waves: readonly VitrineRefillWave[],
  maxMinutes: number,
): Readonly<{ minutes: number; snappedWave: VitrineRefillWave | null }> {
  if (waves.length === 0) {
    return {
      minutes: Math.max(1, Math.min(maxMinutes, rawMinutes)),
      snappedWave: null,
    };
  }
  let nearestWave: VitrineRefillWave = waves[0]!;
  let nearestDistance = Math.abs(
    Math.round(nearestWave.completedAt / 60) - rawMinutes,
  );
  for (const wave of waves) {
    const waveMin = Math.round(wave.completedAt / 60);
    const dist = Math.abs(waveMin - rawMinutes);
    if (dist < nearestDistance) {
      nearestDistance = dist;
      nearestWave = wave;
    }
  }
  return {
    minutes: Math.max(
      1,
      Math.min(maxMinutes, Math.round(nearestWave.completedAt / 60)),
    ),
    snappedWave: nearestWave,
  };
}

/** The shop capacity that a customer rush asks for. */
export type RushCapacity = Readonly<{
  batchCount: number;
  workerCount: number;
  ovenTrays: number;
  horizonMinutes: number;
}>;

export function recommendedCapacityForRushPreset(
  demand: VitrineDemand,
): RushCapacity {
  const { preset, added, overrides } = demand;
  const spec =
    VITRINE_RUSH_PRESETS.find((p) => p.id === preset) ??
    VITRINE_RUSH_PRESETS[1]!;
  const hasItemOverrides = Array.from(overrides.values()).some(
    (ov) => ov.loosePieces !== undefined || ov.ballotinBoxes !== undefined,
  );
  if (added.length === 0 && !hasItemOverrides) {
    return {
      batchCount: spec.recommendedBatchCount,
      workerCount: spec.recommendedWorkerCount,
      ovenTrays: spec.recommendedOvenTrays,
      horizonMinutes: spec.recommendedHorizonMinutes,
    };
  }
  const allTemplates = [...VITRINE_ORDER_TEMPLATES_BY_PRESET[preset], ...added];
  const totalLoose = allTemplates.reduce(
    (sum, o) => sum + (overrides.get(o.id)?.loosePieces ?? o.loosePieces),
    0,
  );
  const totalBallotins = allTemplates.reduce(
    (sum, o) => sum + (overrides.get(o.id)?.ballotinBoxes ?? o.ballotinBoxes),
    0,
  );
  const batchesForLoose = Math.ceil(
    Math.max(0, totalLoose - VITRINE_REFILL_YIELD.openingLoosePieces) /
      VITRINE_REFILL_YIELD.loosePiecesPerBatchWave,
  );
  const batchesForBallotins = Math.ceil(
    Math.max(0, totalBallotins - VITRINE_REFILL_YIELD.openingBallotinBoxes) /
      VITRINE_REFILL_YIELD.ballotinBoxesPerBatchWave,
  );
  const batchCount = Math.min(
    6,
    Math.max(spec.recommendedBatchCount, batchesForLoose, batchesForBallotins),
  );
  const workerCount = Math.max(
    spec.recommendedWorkerCount,
    batchCount >= 5 ? 3 : 2,
  );
  const ovenTrays = Math.max(
    spec.recommendedOvenTrays,
    batchCount >= 5 ? 6 : 4,
  );
  const horizonMinutes = Math.max(
    spec.recommendedHorizonMinutes,
    batchCount >= 5 ? 150 : 120,
  );
  return {
    batchCount,
    workerCount,
    ovenTrays,
    horizonMinutes,
  };
}

/**
 * The settings of a shift at the capacity of a customer rush; null if
 * `current` has that capacity. A recipe fixes its oven (`recipeOven`).
 */
export function rushScaledSettings(
  current: Settings,
  rush: RushCapacity,
  recipeOven: boolean,
): Settings | null {
  const ovenTrays = recipeOven
    ? current.ovenTrays
    : Math.max(rush.ovenTrays, current.traysPerBatch);
  const horizonMinutes = Math.max(rush.horizonMinutes, current.outageEnd);
  if (
    current.batchCount === rush.batchCount &&
    current.workerCount === rush.workerCount &&
    current.ovenTrays === ovenTrays &&
    current.horizonMinutes === horizonMinutes
  )
    return null;
  return {
    ...current,
    batchCount: rush.batchCount,
    workerCount: rush.workerCount,
    ovenTrays,
    horizonMinutes,
  };
}
