import { dukeStations } from "./duke-scala.ts";
import { fridge, counterPose, benchPose, benchLength } from "./fujii-layout.ts";
import type { BakeryFloorPlanId } from "./bakery-room.ts";

type ApplianceFootprint = Readonly<{
  id: string;
  label: string;
  halfWidth: number;
  halfDepth: number;
  handoffOffset: readonly [number, number];
  /** Rated active electrical power draw in kW (single source of truth for Plan 86 energy). */
  ratedKw: number;
}>;

export type AppliancePose = Readonly<{
  id: ApplianceId;
  x: number;
  z: number;
  rotY: number;
}>;

export const APPLIANCE_FOOTPRINTS = {
  // Rehearsal / Workflow Simulator 5 stations + robot workcell (1.20 × 0.65 m JIS tables)
  stage: {
    id: "stage",
    label: "Batter staging",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 0,
  },
  portion: {
    id: "portion",
    label: "Portioning",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 0,
  },
  bake: {
    id: "bake",
    label: "Baking",
    halfWidth: 0.55,
    halfDepth: 0.425,
    handoffOffset: [0, 0.84],
    ratedKw: 3.1,
  },
  cool: {
    id: "cool",
    label: "Cooling",
    halfWidth: 0.263,
    halfDepth: 0.366,
    handoffOffset: [0, 0.78],
    ratedKw: 0,
  },
  pack: {
    id: "pack",
    label: "Packing",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, -0.76],
    ratedKw: 0,
  },
  "robot-cell": {
    id: "robot-cell",
    label: "Robot cold cell",
    halfWidth: 0.55,
    halfDepth: 0.48,
    handoffOffset: [0, 0.8],
    ratedKw: 0.85,
  },

  // Morning Shift stations & cobot cells
  "station-scale": {
    id: "station-scale",
    label: "Scale · Ohaus",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 0.02,
  },
  "station-mixer": {
    id: "station-mixer",
    label: "Mixer · KPL9000S",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 0.75,
  },
  "station-sesame-prep": {
    id: "station-sesame-prep",
    label: "Grinder & Blender",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 1.2,
  },
  "station-hob": {
    id: "station-hob",
    label: "Induction Hobs",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 3.5,
  },
  "station-oven": {
    id: "station-oven",
    label: "Oven · MBCO-4ME",
    halfWidth: 0.55,
    halfDepth: 0.425,
    handoffOffset: [0, 0.84],
    ratedKw: 3.1,
  },
  "station-chiller": {
    id: "station-chiller",
    label: "Chiller & Rack",
    halfWidth: 0.78,
    halfDepth: 0.36,
    handoffOffset: [0, 0.78],
    ratedKw: 0.45,
  },
  "station-wash": {
    id: "station-wash",
    label: "Wash · UC-L",
    halfWidth: 0.64,
    halfDepth: 0.33,
    handoffOffset: [0, 0.76],
    ratedKw: 3.2,
  },
  "station-beverage-bar": {
    id: "station-beverage-bar",
    label: "Coffee, Tea & Frother",
    halfWidth: 0.78,
    halfDepth: 0.34,
    handoffOffset: [0, -0.76],
    ratedKw: 2.8,
  },
  "espresso-cell": {
    id: "espresso-cell",
    label: "Cobot · espresso-cell",
    halfWidth: 0.26,
    halfDepth: 0.26,
    handoffOffset: [0, 0.58],
    ratedKw: 2.2,
  },
  "pour-over-cell": {
    id: "pour-over-cell",
    label: "Cobot · pour-over-cell",
    halfWidth: 0.54,
    halfDepth: 0.34,
    handoffOffset: [0, -0.72],
    ratedKw: 1.5,
  },
  "tea-pan-cell": {
    id: "tea-pan-cell",
    label: "Cobot · tea-pan-cell",
    halfWidth: 0.55,
    halfDepth: 0.46,
    handoffOffset: [0, 0.78],
    ratedKw: 1.8,
  },
  "cell-1": {
    id: "cell-1",
    label: "Cold cell 1",
    halfWidth: 0.55,
    halfDepth: 0.46,
    handoffOffset: [0, 0.78],
    ratedKw: 0.85,
  },
  "cell-2": {
    id: "cell-2",
    label: "Cold cell 2",
    halfWidth: 0.55,
    halfDepth: 0.46,
    handoffOffset: [0, 0.78],
    ratedKw: 0.85,
  },

  // Financier Factory stations
  "station-preparation": {
    id: "station-preparation",
    label: "Preparation",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 0.1,
  },
  "station-mould-cooling": {
    id: "station-mould-cooling",
    label: "Mould cooling",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, 0.76],
    ratedKw: 0,
  },
  "station-cooling-rack": {
    id: "station-cooling-rack",
    label: "Cooling rack",
    halfWidth: 0.263,
    halfDepth: 0.366,
    handoffOffset: [0, 0.78],
    ratedKw: 0,
  },
  "station-packing": {
    id: "station-packing",
    label: "Packing",
    halfWidth: 0.6,
    halfDepth: 0.325,
    handoffOffset: [0, -0.76],
    ratedKw: 0,
  },

  // Store interior furnishings & decor
  "prep-sink": {
    id: "prep-sink",
    label: "Double prep sink",
    halfWidth: 0.6,
    halfDepth: 0.3,
    handoffOffset: [0, 0.72],
    ratedKw: 0,
  },
  "hand-basin": {
    id: "hand-basin",
    label: "Hand basin",
    halfWidth: 0.25,
    halfDepth: 0.2,
    handoffOffset: [0, 0.62],
    ratedKw: 0,
  },
  "decor-bench": {
    id: "decor-bench",
    label: "Customer Café Bench",
    halfWidth: 0.56,
    halfDepth: 0.21,
    handoffOffset: [0, -0.5],
    ratedKw: 0,
  },
  "decor-vitrine": {
    id: "decor-vitrine",
    label: "Pastry Vitrine Showcase",
    halfWidth: 0.56,
    halfDepth: 0.25,
    handoffOffset: [0, -0.55],
    ratedKw: 0.35,
  },
  "decor-planter": {
    id: "decor-planter",
    label: "Olive Tree Planter",
    halfWidth: 0.2,
    halfDepth: 0.2,
    handoffOffset: [0, -0.35],
    ratedKw: 0,
  },
} as const satisfies Readonly<Record<string, ApplianceFootprint>>;

export type ApplianceId = keyof typeof APPLIANCE_FOOTPRINTS;

export function isApplianceId(value: string): value is ApplianceId {
  return Object.hasOwn(APPLIANCE_FOOTPRINTS, value);
}

const STORE_DECOR_IDS = [
  "decor-bench",
  "decor-vitrine",
  "decor-planter",
] as const;

const HALF_PI = Math.PI / 2;

const kitchenSinks = {
  "prep-sink": { id: "prep-sink", x: -1.8, z: -1.905, rotY: 0 },
  "hand-basin": { id: "hand-basin", x: -0.915, z: -1.965, rotY: 0 },
} as const;
export const DEFAULT_ROOM_APPLIANCE_LAYOUTS: Readonly<
  Record<BakeryFloorPlanId, Readonly<Record<ApplianceId, AppliancePose>>>
> = {
  "nihonbashi-duke-scala": { ...dukeStations, ...kitchenSinks },
  "asakusabashi-t101940": {
    ...kitchenSinks,
    // Rehearsal / Workflow Simulator — perimeter wall stations around a clear central kitchen aisle
    stage: { id: "stage", x: -2.02, z: -0.35, rotY: HALF_PI },
    portion: { id: "portion", x: -2.02, z: 1.08, rotY: HALF_PI },
    bake: { id: "bake", x: 0.68, z: -1.08, rotY: 0 },
    cool: { id: "cool", x: 2.02, z: 0.45, rotY: -HALF_PI },
    pack: { id: "pack", x: 1.15, z: 2.02, rotY: 0 },
    "robot-cell": { id: "robot-cell", x: -0.35, z: 1.55, rotY: 0 },

    // Morning Shift
    "station-wash": { id: "station-wash", x: -1.15, z: -2.35, rotY: 0 },
    "station-scale": { id: "station-scale", x: -2.02, z: -0.42, rotY: HALF_PI },
    "station-mixer": { id: "station-mixer", x: -2.02, z: 0.92, rotY: HALF_PI },
    "station-sesame-prep": {
      id: "station-sesame-prep",
      x: 0.22,
      z: -1.12,
      rotY: 0,
    },
    "station-hob": { id: "station-hob", x: 1.25, z: -1.12, rotY: 0 },
    "station-oven": { id: "station-oven", x: 1.98, z: 0.52, rotY: -HALF_PI },
    "station-chiller": {
      id: "station-chiller",
      x: 2.02,
      z: 1.72,
      rotY: -HALF_PI,
    },
    "station-beverage-bar": {
      id: "station-beverage-bar",
      x: 0.85,
      z: 2.32,
      rotY: 0,
    },
    "espresso-cell": { id: "espresso-cell", x: 0.59, z: 2.36, rotY: 0 },
    "pour-over-cell": {
      id: "pour-over-cell",
      x: -1.92,
      z: 2.18,
      rotY: HALF_PI,
    },
    "tea-pan-cell": { id: "tea-pan-cell", x: 0.0, z: 0.15, rotY: 0 },
    "cell-1": { id: "cell-1", x: -0.75, z: 1.35, rotY: 0 },
    "cell-2": { id: "cell-2", x: 0.75, z: 1.35, rotY: 0 },

    // Financier Factory
    "station-preparation": {
      id: "station-preparation",
      x: -2.02,
      z: -0.35,
      rotY: HALF_PI,
    },
    "station-mould-cooling": {
      id: "station-mould-cooling",
      x: -2.02,
      z: 1.08,
      rotY: HALF_PI,
    },
    "station-cooling-rack": {
      id: "station-cooling-rack",
      x: 2.02,
      z: 0.45,
      rotY: -HALF_PI,
    },
    "station-packing": { id: "station-packing", x: 1.15, z: 2.02, rotY: 0 },

    // Interior furnishings
    "decor-bench": { id: "decor-bench", x: 1.48, z: 2.98, rotY: 0 },
    "decor-vitrine": { id: "decor-vitrine", x: -0.22, z: 2.94, rotY: 0 },
    "decor-planter": { id: "decor-planter", x: -1.68, z: 2.98, rotY: 0 },
  },

  "mukojima-fujii-102": {
    "prep-sink": { id: "prep-sink", x: -2.11, z: -1.58, rotY: HALF_PI },
    "hand-basin": { id: "hand-basin", x: -1.565, z: -2.065, rotY: 0 },

    // Rehearsal / Workflow Simulator — corner 1F shop (5.04 × 7.20 m, 27.84 m²)
    stage: { id: "stage", x: -2.1, z: -0.005, rotY: HALF_PI },
    portion: fridge,
    bake: { id: "bake", x: -1.736, z: 1.96, rotY: Math.PI },
    cool: { id: "cool", x: -0.93, z: -1.87, rotY: 0 },
    pack: counterPose,
    "robot-cell": { id: "robot-cell", x: -0.36, z: -0.64, rotY: 0 },

    // Morning Shift
    "station-wash": { id: "station-wash", x: -0.49, z: -1.89, rotY: 0 },
    "station-scale": { id: "station-scale", x: -2.04, z: -0.76, rotY: HALF_PI },
    "station-mixer": { id: "station-mixer", x: -2.04, z: 0.56, rotY: HALF_PI },
    "station-hob": { id: "station-hob", x: 0.3, z: -1.16, rotY: 0 },
    "station-sesame-prep": {
      id: "station-sesame-prep",
      x: -0.98,
      z: -0.76,
      rotY: 0,
    },
    "station-oven": { id: "station-oven", x: 1.42, z: -0.44, rotY: -HALF_PI },
    "station-chiller": {
      id: "station-chiller",
      x: 1.3,
      z: 0.92,
      rotY: -HALF_PI,
    },
    "station-beverage-bar": {
      id: "station-beverage-bar",
      x: -0.04,
      z: 1.92,
      rotY: 0,
    },
    "espresso-cell": { id: "espresso-cell", x: -0.3, z: 1.96, rotY: 0 },
    "pour-over-cell": {
      id: "pour-over-cell",
      x: -0.42,
      z: 0.56,
      rotY: 0,
    },
    "tea-pan-cell": { id: "tea-pan-cell", x: 0.06, z: -0.1, rotY: 0 },
    "cell-1": { id: "cell-1", x: -0.64, z: -0.52, rotY: 0 },
    "cell-2": { id: "cell-2", x: -0.64, z: 0.64, rotY: 0 },

    // Financier Factory
    "station-preparation": {
      id: "station-preparation",
      x: -2.04,
      z: -0.76,
      rotY: HALF_PI,
    },
    "station-mould-cooling": {
      id: "station-mould-cooling",
      x: -2.04,
      z: 0.56,
      rotY: HALF_PI,
    },
    "station-cooling-rack": {
      id: "station-cooling-rack",
      x: 1.42,
      z: 0.54,
      rotY: -HALF_PI,
    },
    "station-packing": { id: "station-packing", x: -0.08, z: 1.92, rotY: 0 },

    "decor-bench": benchPose,
    "decor-vitrine": {
      id: "decor-vitrine",
      x: 0.266,
      z: -0.38,
      rotY: Math.PI,
    },
    "decor-planter": { id: "decor-planter", x: -2.1, z: 1.87, rotY: 0 },
  },

  "suitengumae-duke-scala": {
    ...kitchenSinks,
    // Rehearsal / Workflow Simulator — 1F Kakigaracho streetfront (5.12 × 6.55 m, 33.53 m²)
    stage: { id: "stage", x: -2.06, z: -1.96, rotY: HALF_PI },
    portion: { id: "portion", x: -2.06, z: -0.62, rotY: HALF_PI },
    bake: { id: "bake", x: 1.96, z: -0.82, rotY: -HALF_PI },
    cool: { id: "cool", x: 2.02, z: 0.26, rotY: -HALF_PI },
    pack: { id: "pack", x: -0.35, z: 1.65, rotY: 0 },
    "robot-cell": { id: "robot-cell", x: -0.45, z: -0.78, rotY: 0 },

    // Morning Shift
    "station-wash": { id: "station-wash", x: -1.05, z: -2.26, rotY: 0 },
    "station-scale": { id: "station-scale", x: -2.06, z: -1.96, rotY: HALF_PI },
    "station-mixer": { id: "station-mixer", x: -2.06, z: -0.62, rotY: HALF_PI },
    "station-hob": { id: "station-hob", x: -0.68, z: -1.48, rotY: 0 },
    "station-sesame-prep": {
      id: "station-sesame-prep",
      x: 0.65,
      z: -1.08,
      rotY: 0,
    },
    "station-oven": { id: "station-oven", x: 1.96, z: -0.82, rotY: -HALF_PI },
    "station-chiller": {
      id: "station-chiller",
      x: 1.96,
      z: 0.42,
      rotY: -HALF_PI,
    },
    "station-beverage-bar": {
      id: "station-beverage-bar",
      x: -0.35,
      z: 1.65,
      rotY: 0,
    },
    "espresso-cell": { id: "espresso-cell", x: -0.61, z: 1.69, rotY: 0 },
    "pour-over-cell": {
      id: "pour-over-cell",
      x: -1.48,
      z: 1.65,
      rotY: 0,
    },
    "tea-pan-cell": { id: "tea-pan-cell", x: 0.05, z: -0.1, rotY: 0 },
    "cell-1": { id: "cell-1", x: -0.58, z: -0.42, rotY: 0 },
    "cell-2": { id: "cell-2", x: -0.58, z: 0.68, rotY: 0 },

    // Financier Factory
    "station-preparation": {
      id: "station-preparation",
      x: -2.06,
      z: -1.96,
      rotY: HALF_PI,
    },
    "station-mould-cooling": {
      id: "station-mould-cooling",
      x: -2.06,
      z: -0.62,
      rotY: HALF_PI,
    },
    "station-cooling-rack": {
      id: "station-cooling-rack",
      x: 2.02,
      z: 0.26,
      rotY: -HALF_PI,
    },
    "station-packing": { id: "station-packing", x: -0.35, z: 1.65, rotY: 0 },

    // Interior furnishings behind the mahogany French-door storefront & east seating wall
    "decor-vitrine": { id: "decor-vitrine", x: -0.2, z: 2.74, rotY: 0 },
    "decor-bench": { id: "decor-bench", x: 2.16, z: 1.88, rotY: -HALF_PI },
    "decor-planter": { id: "decor-planter", x: -1.96, z: 2.74, rotY: 0 },
  },
};

const DINING_FURNITURE = ["decor-bench"] as const;
export const FUJII_SINKS = ["prep-sink", "hand-basin"] as const;
const FUJII_FURNISHINGS = ["decor-bench", ...FUJII_SINKS] as const;
export function storeDecorIds(
  planId: BakeryFloorPlanId,
  showFurnishings = true,
) {
  if (!showFurnishings)
    return planId === "mukojima-fujii-102" ? FUJII_SINKS : ([] as const);
  if (planId === "mukojima-fujii-102") return FUJII_FURNISHINGS;
  return planId !== "asakusabashi-t101940" ? DINING_FURNITURE : STORE_DECOR_IDS;
}

const SHIFT_STATIONS = ["stage", "portion", "bake", "cool", "pack"] as const;
const REHEARSAL_APPLIANCE_IDS: readonly ApplianceId[] = [
  ...SHIFT_STATIONS,
  "robot-cell",
  ...STORE_DECOR_IDS,
];

const FUJII_STATIONS: readonly ApplianceId[] = [
  ...SHIFT_STATIONS,
  ...FUJII_FURNISHINGS,
];
const COUNTER_STATIONS: readonly ApplianceId[] = [
  ...SHIFT_STATIONS,
  ...DINING_FURNITURE,
];
export function shiftApplianceIds(
  planId: BakeryFloorPlanId,
): readonly ApplianceId[] {
  if (planId === "mukojima-fujii-102") return FUJII_STATIONS;
  return planId !== "asakusabashi-t101940"
    ? COUNTER_STATIONS
    : REHEARSAL_APPLIANCE_IDS;
}

export { seatOffsets as FUJII_SEATS } from "./fujii-layout.ts";
export const FUJII_SEAT_Z = -0.196;

const FUJII_FOOTPRINTS: Partial<Record<ApplianceId, ApplianceFootprint>> = {
  "hand-basin": {
    id: "hand-basin",
    label: "Wall-mounted hand basin",
    halfWidth: 0.175,
    halfDepth: 0.15,
    handoffOffset: [0, 0.57],
    ratedKw: 0,
  },

  stage: {
    ...APPLIANCE_FOOTPRINTS.stage,
    halfWidth: 0.965,
    halfDepth: 0.333,
    handoffOffset: [0.35, 0.72],
    label: "Dough fridge and appliance bench",
  },
  portion: {
    ...APPLIANCE_FOOTPRINTS.portion,
    halfWidth: 0.605,
    halfDepth: 0.333,
    label: "Hoshizaki drinks fridge",
  },
  bake: {
    ...APPLIANCE_FOOTPRINTS.bake,
    halfWidth: 0.605,
    halfDepth: 0.405,
    label: "Oven and Hoshizaki fridge",
  },
  cool: {
    ...APPLIANCE_FOOTPRINTS.cool,
    halfWidth: 0.225,
    halfDepth: 0.32,
    label: "Compact cooling rack",
  },
  pack: {
    ...APPLIANCE_FOOTPRINTS.pack,
    halfWidth: 1.195,
    halfDepth: 0.34,
    handoffOffset: [0.18, 0.76],
    label: "Coffee, checkout and pastry counter",
  },
  "decor-bench": {
    ...APPLIANCE_FOOTPRINTS["decor-bench"],
    halfWidth: benchLength / 2,
    halfDepth: 0.482,
    handoffOffset: [0, 0.78],
    label: "Window banquette with three tables",
  },
};

export function applianceFootprint(
  planId: BakeryFloorPlanId,
  id: ApplianceId,
): ApplianceFootprint {
  if (planId === "nihonbashi-duke-scala" && id === "decor-bench") {
    return {
      id,
      label: "Dining tables and chairs",
      halfWidth: 1.73,
      halfDepth: 0.5,
      handoffOffset: [0, 0.8],
      ratedKw: 0,
    };
  }
  if (planId === "mukojima-fujii-102")
    return FUJII_FOOTPRINTS[id] ?? APPLIANCE_FOOTPRINTS[id];
  return APPLIANCE_FOOTPRINTS[id];
}
