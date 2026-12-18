import {
  BAKERY_FLOOR_PLAN_ORDER,
  type BakeryFloorPlanId,
} from "@kiji-kinetics/bakery-model/bakery-surface";

export { BAKERY_FLOOR_PLAN_ORDER, type BakeryFloorPlanId };

/** Assumed bakery context, centered on the scene origin in the X/Z floor plane. */
export const bakeryRoom = {
  width: 11,
  depth: 7,
  rearWallHeight: 1.1,
  rearWallThickness: 0.12,
} as const;

/** Shared metre spacing, aligned to the world origin in every spatial view. */
export const bakeryGrid = { primary: 1, secondary: 0.5 } as const;

export type FloorZoneKind = "main" | "wet" | "toilet" | "corridor" | "closet";

type FloorPlanPoint = readonly [number, number];

type FloorPlanZone = Readonly<{
  id: string;
  label: string;
  kind: FloorZoneKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  polygon?: readonly FloorPlanPoint[];
}>;

type FloorPlanWall = Readonly<{
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  thickness: number;
  height: number;
  exterior: boolean;
}>;

type FloorPlanColumn = Readonly<{
  id: string;
  label: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
}>;

export type FloorPlanDoor = Readonly<{
  id: string;
  label: string;
  hingeX: number;
  hingeZ: number;
  leafX: number;
  leafZ: number;
  width: number;
  height: number;
  swingRad: number;
}>;

export type FloorPlanWindow = Readonly<{
  id: string;
  label: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  sillHeight: number;
  headHeight: number;
  panels: number;
  storefront: boolean;
}>;

type FloorPlanFixture = Readonly<{
  id: string;
  label: string;
  kind: "sink-counter" | "toilet" | "pipe-shaft";
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
  facing: "north" | "south" | "east" | "west";
}>;

type FloorPlanStaircase = Readonly<{
  id: string;
  label: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  turnSplitX: number;
  lowerTopZ: number;
  riseHeight: number;
}>;

export type BakeryFloorPlanSpec = Readonly<{
  id: BakeryFloorPlanId;
  label: string;
  shortLabel: string;
  location: string;
  sourceUrl: string;
  areaSqm: number;
  areaTsubo: number;
  width: number;
  depth: number;
  ceilingHeight: number;
  cutawayWallHeight: number;
  clearMainSpan: Readonly<{ width: number; depth: number; areaSqm: number }>;
  polygon?: readonly FloorPlanPoint[];
  zones: readonly FloorPlanZone[];
  voids?: readonly Readonly<{
    x0: number;
    z0: number;
    x1: number;
    z1: number;
  }>[];
  walls: readonly FloorPlanWall[];
  columns: readonly FloorPlanColumn[];
  doors: readonly FloorPlanDoor[];
  windows: readonly FloorPlanWindow[];
  fixtures: readonly FloorPlanFixture[];
  stairs?: readonly FloorPlanStaircase[];
}>;

export const BAKERY_FLOOR_PLANS: Readonly<
  Record<BakeryFloorPlanId, BakeryFloorPlanSpec>
> = {
  "asakusabashi-t101940": {
    id: "asakusabashi-t101940",
    label: "Asakusabashi t101940 · Higashi-Kanda Naito Bldg 1F (34.71 m²)",
    shortLabel: "Asakusabashi t101940 (34.7 m²)",
    location: "Chiyoda-ku Higashi-Kanda 3-4-11 · 4 min from Asakusabashi Sta.",
    sourceUrl: "https://www.i-tenpo.com/t101940",
    areaSqm: 34.71,
    areaTsubo: 10.5,
    width: 5.11,
    depth: 6.8,
    ceilingHeight: 2.7,
    cutawayWallHeight: 1.15,
    clearMainSpan: { width: 5.11, depth: 5.3, areaSqm: 27.08 },
    zones: [
      {
        id: "wet-kitchen",
        label: "Rear pantry & sink room",
        kind: "wet",
        x0: -2.555,
        z0: -3.4,
        x1: 1.245,
        z1: -1.68,
      },
      {
        id: "toilet-room",
        label: "Rear toilet room",
        kind: "toilet",
        x0: 1.245,
        z0: -3.4,
        x1: 2.555,
        z1: -1.68,
      },
      {
        id: "main-floor",
        label: "Main café & production hall",
        kind: "main",
        x0: -2.555,
        z0: -1.68,
        x1: 2.555,
        z1: 3.4,
      },
    ],
    walls: [
      // North (rear) exterior wall
      {
        id: "wall-north",
        x0: -2.555,
        z0: -3.4,
        x1: 2.555,
        z1: -3.4,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // West (left) exterior wall
      {
        id: "wall-west",
        x0: -2.555,
        z0: -3.4,
        x1: -2.555,
        z1: 3.4,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // East (right) exterior wall above & below side entrance door (z=-1.11..-0.12)
      {
        id: "wall-east-north",
        x0: 2.555,
        z0: -3.4,
        x1: 2.555,
        z1: -1.11,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-east-south",
        x0: 2.555,
        z0: -0.12,
        x1: 2.555,
        z1: 3.4,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Interior partition separating rear pantry/toilet from main hall (x=-0.42..2.555 at z=-1.68)
      {
        id: "wall-pantry-partition",
        x0: -0.42,
        z0: -1.68,
        x1: 2.555,
        z1: -1.68,
        thickness: 0.15,
        height: 1.15,
        exterior: false,
      },
      // Toilet divider wall (x=1.245, with door gap z=-2.35..-1.70)
      {
        id: "wall-toilet-divider",
        x0: 1.245,
        z0: -3.4,
        x1: 1.245,
        z1: -2.35,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // South (front) storefront mullion base
      {
        id: "wall-south-sill",
        x0: -2.08,
        z0: 3.4,
        x1: 2.555,
        z1: 3.4,
        thickness: 0.14,
        height: 0.12,
        exterior: true,
      },
    ],
    columns: [
      {
        id: "column-west-mid",
        label: "West structural column",
        x0: -2.555,
        z0: -1.68,
        x1: -1.84,
        z1: -1.16,
        height: 1.15,
      },
      {
        id: "column-east-mid",
        label: "East structural column",
        x0: 1.86,
        z0: -1.68,
        x1: 2.555,
        z1: -1.16,
        height: 1.15,
      },
      {
        id: "column-southwest-front",
        label: "Southwest storefront pier",
        x0: -2.555,
        z0: 3.1,
        x1: -2.08,
        z1: 3.55,
        height: 1.15,
      },
    ],
    doors: [
      {
        id: "door-east-side",
        label: "Side service / lobby door",
        hingeX: 2.555,
        hingeZ: -1.11,
        leafX: 3.54,
        leafZ: -1.11,
        width: 0.99,
        height: 2.1,
        swingRad: 1.5708,
      },
      {
        id: "door-toilet",
        label: "Toilet door",
        hingeX: 1.245,
        hingeZ: -2.35,
        leafX: 1.88,
        leafZ: -2.35,
        width: 0.65,
        height: 2.0,
        swingRad: 1.5708,
      },
      {
        id: "door-storefront-double",
        label: "Glass storefront entrance",
        hingeX: -2.02,
        hingeZ: 3.4,
        leafX: -2.02,
        leafZ: 4.3,
        width: 0.9,
        height: 2.15,
        swingRad: -1.5708,
      },
    ],
    windows: [
      {
        id: "window-south-storefront",
        label: "4-bay full-height glass storefront",
        x0: -2.08,
        z0: 3.4,
        x1: 2.38,
        z1: 3.4,
        sillHeight: 0.12,
        headHeight: 2.35,
        panels: 4,
        storefront: true,
      },
      {
        id: "window-north-pantry",
        label: "Rear pantry window",
        x0: -2.04,
        z0: -3.4,
        x1: -0.88,
        z1: -3.4,
        sillHeight: 1.0,
        headHeight: 1.9,
        panels: 2,
        storefront: false,
      },
    ],
    fixtures: [
      {
        id: "fixture-pantry-sink",
        label: "Existing rear pantry sink counter",
        kind: "sink-counter",
        x0: 0.38,
        z0: -3.32,
        x1: 1.18,
        z1: -2.72,
        height: 0.85,
        facing: "south",
      },
      {
        id: "fixture-toilet",
        label: "Existing rear toilet",
        kind: "toilet",
        x0: 1.75,
        z0: -2.85,
        x1: 2.45,
        z1: -2.35,
        height: 0.78,
        facing: "west",
      },
    ],
  },

  "mukojima-fujii-102": {
    id: "mukojima-fujii-102",
    label: "Mukojima Fujii Bldg · 102 1F Corner (27.84 m²)",
    shortLabel: "Mukojima Fujii 102 (27.8 m²)",
    location:
      "Sumida-ku Mukojima 1-11-11 · 5 min from Oshiage / Tokyo Skytree Sta.",
    sourceUrl: "https://www.inshokuten.com/bukken/bukkens/407010",
    areaSqm: 27.84,
    areaTsubo: 8.42,
    width: 5.04,
    depth: 7.2,
    ceilingHeight: 2.65,
    cutawayWallHeight: 1.15,
    clearMainSpan: { width: 4.02, depth: 5.12, areaSqm: 24.08 },
    polygon: [
      [-2.52, -3.6],
      [1.16, -3.37],
      [1.16, -1.64],
      [2.52, -1.18],
      [1.4, 3.6],
      [0.56, 3.33],
      [0.56, 3.16],
      [-1.05, 3.16],
      [-1.05, 2.47],
      [-2.52, 2.47],
    ],
    zones: [
      {
        id: "toilet-room",
        label: "Northwest restroom & handwash basin (トイレ)",
        kind: "toilet",
        x0: -2.52,
        z0: -3.6,
        x1: -0.66,
        z1: -2.28,
        polygon: [
          [-2.52, -3.6],
          [-0.66, -3.484],
          [-0.66, -2.28],
          [-2.52, -2.28],
        ],
      },
      {
        id: "wet-kitchen",
        label: "Rear wet prep & wash alcove",
        kind: "wet",
        x0: -2.52,
        z0: -2.28,
        x1: -0.66,
        z1: -1.52,
        polygon: [
          [-2.52, -2.28],
          [-0.66, -2.28],
          [-0.66, -1.52],
          [-2.52, -1.52],
        ],
      },
      {
        id: "main-floor",
        label: "Main corner bakery & café floor (店舗)",
        kind: "main",
        x0: -2.52,
        z0: -3.484,
        x1: 2.52,
        z1: 3.6,
        polygon: [
          [-0.66, -3.484],
          [1.16, -3.37],
          [1.16, -1.64],
          [2.52, -1.18],
          [1.4, 3.6],
          [0.56, 3.33],
          [0.56, 3.16],
          [-1.05, 3.16],
          [-1.05, 2.47],
          [-2.52, 2.47],
          [-2.52, -1.52],
          [-0.66, -1.52],
        ],
      },
    ],
    voids: [
      // Northeast exterior entry setback north of the angled corner facade
      { x0: 1.16, z0: -3.6, x1: 2.52, z1: -1.64 },
      // Southwest non-rented building setback notch
      { x0: -2.52, z0: 2.47, x1: -1.05, z1: 3.6 },
      // Stepped exterior road envelopes outside the slanted east & south glass facades (公道6m 角地)
      { x0: 2.34, z0: -0.4, x1: 2.52, z1: 3.6 },
      { x0: 2.1, z0: 0.6, x1: 2.52, z1: 3.6 },
      { x0: 1.86, z0: 1.6, x1: 2.52, z1: 3.6 },
      { x0: 1.62, z0: 2.6, x1: 2.52, z1: 3.6 },
      { x0: -1.05, z0: 3.36, x1: 0.18, z1: 3.6 },
    ],
    walls: [
      // North rear RC exterior wall (slight 3.6° site angle)
      {
        id: "wall-north",
        x0: -2.52,
        z0: -3.6,
        x1: 1.16,
        z1: -3.37,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // West party/exterior RC wall
      {
        id: "wall-west",
        x0: -2.52,
        z0: -3.6,
        x1: -2.52,
        z1: 2.4,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // The recessed entrance opens out to the street beside the tiled pier.
      {
        id: "wall-sw-notch-h",
        x0: -2.52,
        z0: 2.47,
        x1: -1.05,
        z1: 2.47,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-sw-notch-v",
        x0: -1.05,
        z0: 2.47,
        x1: -1.05,
        z1: 3.16,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Northeast recessed entry wall above & below door (door z=-2.62..-1.70)
      {
        id: "wall-ne-door-top",
        x0: 1.16,
        z0: -3.37,
        x1: 1.16,
        z1: -2.62,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-ne-door-bot",
        x0: 1.16,
        z0: -1.7,
        x1: 1.16,
        z1: -1.64,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Upper-east angled exterior wall from entry recess to easternmost glass corner
      {
        id: "wall-east-upper",
        x0: 1.16,
        z0: -1.64,
        x1: 2.52,
        z1: -1.18,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Northeast solid RC wall beside right-hand exterior staircase
      {
        id: "wall-east-ne-solid",
        x0: 2.52,
        z0: -1.18,
        x1: 2.14,
        z1: 0.45,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // East corner RC spandrel wall under high-sill corner picture window (公道6m east frontage)
      {
        id: "wall-east-storefront",
        x0: 2.14,
        z0: 0.45,
        x1: 1.4,
        z1: 3.6,
        thickness: 0.16,
        height: 0.92,
        exterior: true,
      },
      // South corner RC spandrel wall under high-sill return picture window (公道6m south frontage)
      {
        id: "wall-south-storefront",
        x0: 0.56,
        z0: 3.33,
        x1: 1.4,
        z1: 3.6,
        thickness: 0.16,
        height: 0.92,
        exterior: true,
      },
      // Northwest restroom south & east partition walls (door gap z=-2.96..-2.30)
      {
        id: "wall-toilet-south",
        x0: -2.52,
        z0: -2.28,
        x1: -0.66,
        z1: -2.28,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      {
        id: "wall-toilet-east-north",
        x0: -0.66,
        z0: -3.484,
        x1: -0.66,
        z1: -2.96,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // Wet alcove south privacy partition stub projecting from west wall
      {
        id: "wall-alcove-south",
        x0: -2.52,
        z0: -1.52,
        x1: -1.16,
        z1: -1.52,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
    ],
    columns: [
      {
        id: "column-ne-rc",
        label: "Northeast RC structural column",
        x0: 0.6,
        z0: -3.37,
        x1: 1.16,
        z1: -2.85,
        height: 1.15,
      },
      {
        id: "column-sw-pier",
        label: "Southwest white-tiled entry pier",
        x0: -0.16,
        z0: 3.16,
        x1: 0.56,
        z1: 3.72,
        height: 1.15,
      },
    ],
    doors: [
      {
        id: "door-front-entry",
        label: "Southwest recessed tiled-alcove entrance door",
        hingeX: -0.16,
        hingeZ: 3.16,
        leafX: -0.16,
        leafZ: 3.98,
        width: 0.82,
        height: 2.15,
        swingRad: Math.PI / 2,
      },
      {
        id: "door-ne-service",
        label: "Northeast recessed side door",
        hingeX: 1.16,
        hingeZ: -1.7,
        leafX: 0.24,
        leafZ: -1.7,
        width: 0.92,
        height: 2.15,
        swingRad: Math.PI / 2,
      },
      {
        id: "door-toilet",
        label: "Toilet door",
        hingeX: -0.66,
        hingeZ: -2.96,
        leafX: 0.0,
        leafZ: -2.96,
        width: 0.66,
        height: 2.0,
        swingRad: 1.5708,
      },
    ],
    windows: [
      {
        id: "window-east-storefront",
        label: "East high-sill corner picture window (0.92 m RC spandrel)",
        x0: 2.12,
        z0: 0.54,
        x1: 1.4,
        z1: 3.6,
        sillHeight: 0.92,
        headHeight: 2.18,
        panels: 2,
        storefront: true,
      },
      {
        id: "window-south-storefront",
        label:
          "South high-sill corner return window (right of white-tiled wall)",
        x0: 0.56,
        z0: 3.33,
        x1: 1.4,
        z1: 3.6,
        sillHeight: 0.92,
        headHeight: 2.18,
        panels: 1,
        storefront: true,
      },
    ],
    fixtures: [
      {
        id: "fixture-rear-sink",
        label: "Wet alcove prep sink & plumbing hookup",
        kind: "sink-counter",
        x0: -2.4,
        z0: -2.2,
        x1: -1.48,
        z1: -1.72,
        height: 0.85,
        facing: "south",
      },
      {
        id: "fixture-toilet-basin",
        label: "Restroom handwash basin",
        kind: "sink-counter",
        x0: -1.32,
        z0: -3.44,
        x1: -0.76,
        z1: -3.02,
        height: 0.82,
        facing: "south",
      },
      {
        id: "fixture-toilet",
        label: "Existing northwest toilet (トイレ)",
        kind: "toilet",
        x0: -2.42,
        z0: -3.46,
        x1: -1.88,
        z1: -2.86,
        height: 0.78,
        facing: "south",
      },
    ],
  },

  "suitengumae-duke-scala": {
    id: "suitengumae-duke-scala",
    label: "Suitengumae Duke Scala · Kakigaracho 1F (33.53 m²)",
    shortLabel: "Suitengumae Duke Scala (33.5 m²)",
    location:
      "Chuo-ku Nihonbashi-Kakigaracho 1-22-1 · 3 min from Suitengumae Sta.",
    sourceUrl: "https://www.inuki-honpo.jp/rent/11513135020/",
    areaSqm: 33.53,
    areaTsubo: 10.14,
    width: 5.12,
    depth: 6.55,
    ceilingHeight: 2.65,
    cutawayWallHeight: 1.15,
    clearMainSpan: { width: 5.12, depth: 4.84, areaSqm: 24.78 },
    zones: [
      {
        id: "wet-kitchen",
        label: "West turnkey kitchen zone (キッチン)",
        kind: "wet",
        x0: -2.56,
        z0: -3.275,
        x1: -0.57,
        z1: 1.64,
      },
      {
        id: "toilet-room",
        label: "Northeast restroom (トイレ)",
        kind: "toilet",
        x0: 0.99,
        z0: -3.275,
        x1: 2.56,
        z1: -1.56,
      },
      {
        id: "north-wash-alcove",
        label: "North washbasin vestibule",
        kind: "main",
        x0: -0.57,
        z0: -3.275,
        x1: 0.99,
        z1: -1.56,
      },
      {
        id: "main-floor",
        label: "Main bakery & café hall (店舗)",
        kind: "main",
        x0: -0.57,
        z0: -1.56,
        x1: 2.56,
        z1: 1.64,
      },
      {
        id: "south-entry-hall",
        label: "South storefront entry & showcase bay",
        kind: "main",
        x0: -2.56,
        z0: 1.64,
        x1: 2.56,
        z1: 3.275,
      },
    ],
    walls: [
      // North rear structural SRC wall
      {
        id: "wall-north",
        x0: -2.56,
        z0: -3.275,
        x1: 2.56,
        z1: -3.275,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // West wall bordering covered piloti passage above & below side service door (z=0.84..1.68)
      {
        id: "wall-west-north",
        x0: -2.56,
        z0: -3.275,
        x1: -2.56,
        z1: 0.84,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-west-south",
        x0: -2.56,
        z0: 1.68,
        x1: -2.56,
        z1: 3.275,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // East party/exterior SRC wall
      {
        id: "wall-east",
        x0: 2.56,
        z0: -3.275,
        x1: 2.56,
        z1: 3.275,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // South storefront low sill under central 2-bay timber glazing (between left French doors and right entrance)
      {
        id: "wall-south-sill",
        x0: -0.76,
        z0: 3.275,
        x1: 0.57,
        z1: 3.275,
        thickness: 0.14,
        height: 0.12,
        exterior: true,
      },
      // Northeast restroom partition walls (door opening z=-2.40..-1.66 along x=0.99)
      {
        id: "wall-toilet-west-north",
        x0: 0.99,
        z0: -3.275,
        x1: 0.99,
        z1: -2.4,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      {
        id: "wall-toilet-south",
        x0: 0.99,
        z0: -1.56,
        x1: 2.56,
        z1: -1.56,
        thickness: 0.12,
        height: 1.15,
        exterior: false,
      },
    ],
    columns: [
      {
        id: "column-north-shaft",
        label: "North kitchen utility & exhaust chase",
        x0: -0.57,
        z0: -3.275,
        x1: 0.04,
        z1: -2.44,
        height: 1.15,
      },
      {
        id: "column-southeast-pier",
        label: "Southeast stone storefront pier",
        x0: 1.45,
        z0: 3.12,
        x1: 2.56,
        z1: 3.44,
        height: 1.15,
      },
    ],
    doors: [
      {
        id: "door-front-entry",
        label: "Southeast timber-framed glass entrance",
        hingeX: 1.41,
        hingeZ: 3.275,
        leafX: 1.41,
        leafZ: 4.115,
        width: 0.84,
        height: 2.15,
        swingRad: 1.5708,
      },
      {
        id: "door-front-west",
        label: "Southwest storefront French door (left)",
        hingeX: -2.48,
        hingeZ: 3.275,
        leafX: -2.48,
        leafZ: 4.115,
        width: 0.84,
        height: 2.15,
        swingRad: -1.5708,
      },
      {
        id: "door-front-center",
        label: "Southwest storefront French door (center)",
        hingeX: -1.6,
        hingeZ: 3.275,
        leafX: -1.6,
        leafZ: 4.115,
        width: 0.84,
        height: 2.15,
        swingRad: -1.5708,
      },
      {
        id: "door-west-service",
        label: "West piloti passage service door",
        hingeX: -2.56,
        hingeZ: 0.84,
        leafX: -3.4,
        leafZ: 0.84,
        width: 0.84,
        height: 2.1,
        swingRad: -1.5708,
      },
      {
        id: "door-toilet",
        label: "Toilet door",
        hingeX: 0.99,
        hingeZ: -2.4,
        leafX: 1.73,
        leafZ: -2.4,
        width: 0.74,
        height: 2.0,
        swingRad: 1.5708,
      },
    ],
    windows: [
      {
        id: "window-south-storefront",
        label: "2-bay timber-framed full-height glass storefront",
        x0: -0.76,
        z0: 3.275,
        x1: 0.57,
        z1: 3.275,
        sillHeight: 0.12,
        headHeight: 2.25,
        panels: 2,
        storefront: true,
      },
    ],
    fixtures: [
      {
        id: "fixture-kitchen-sink",
        label: "Existing north kitchen prep sink & range line",
        kind: "sink-counter",
        x0: -1.48,
        z0: -3.2,
        x1: -0.62,
        z1: -2.62,
        height: 0.85,
        facing: "south",
      },
      {
        id: "fixture-west-handwash",
        label: "West kitchen handwash basin",
        kind: "sink-counter",
        x0: -2.48,
        z0: 0.22,
        x1: -2.04,
        z1: 0.78,
        height: 0.82,
        facing: "east",
      },
      {
        id: "fixture-wash-basin",
        label: "North restroom handwash basin",
        kind: "sink-counter",
        x0: 0.1,
        z0: -3.2,
        x1: 0.92,
        z1: -2.76,
        height: 0.82,
        facing: "south",
      },
      {
        id: "fixture-toilet",
        label: "Existing northeast toilet (トイレ)",
        kind: "toilet",
        x0: 1.58,
        z0: -3.18,
        x1: 2.2,
        z1: -2.54,
        height: 0.78,
        facing: "south",
      },
    ],
  },
};
