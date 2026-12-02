/** Assumed bakery context, centered on the scene origin in the X/Z floor plane. */
export const bakeryRoom = {
  width: 11,
  depth: 7,
  rearWallHeight: 1.1,
  rearWallThickness: 0.12,
} as const;

/** Shared metre spacing, aligned to the world origin in every spatial view. */
export const bakeryGrid = { primary: 1, secondary: 0.5 } as const;

export type BakeryFloorPlanId =
  | "kinshicho-6992842011"
  | "yokogawa-215128041"
  | "asakusabashi-t101940"
  | "machiya-sun-reve";

export type FloorZoneKind = "main" | "wet" | "toilet" | "corridor" | "closet";

export type FloorPlanZone = Readonly<{
  id: string;
  label: string;
  kind: FloorZoneKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}>;

export type FloorPlanWall = Readonly<{
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  thickness: number;
  height: number;
  exterior: boolean;
}>;

export type FloorPlanColumn = Readonly<{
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

export type FloorPlanFixture = Readonly<{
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

export type FloorPlanStaircase = Readonly<{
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

export type FloorPlanExteriorFacade = Readonly<{
  buildingStories: number;
  claddingColor: number;
  claddingStyle:
    | "rc-stucco"
    | "terracotta-tile"
    | "steel-siding"
    | "brick"
    | "grey-mosaic-tile";
  lintelTopY: number;
  shutterBox: boolean;
  shutterColor: number;
  awning?: Readonly<{
    color: number;
    trimColor: number;
    projection: number;
    topY: number;
    frontDropY: number;
    valanceHeight: number;
    signText: string;
  }>;
  streetStyle: "asphalt-white-line" | "granite-sidewalk";
  upperFacadeStyle?:
    | "balcony-and-windows"
    | "banded-windows"
    | "tiled-balcony-and-stairs"
    | "none";
  neighborContext?:
    | "hata-kinshi-2-10-7"
    | "la-bertie-yokogawa-3-2-10"
    | "none";
  jewelBoxFrame?: boolean;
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
  zones: readonly FloorPlanZone[];
  voids?: readonly Readonly<{ x0: number; z0: number; x1: number; z1: number }>[];
  walls: readonly FloorPlanWall[];
  columns: readonly FloorPlanColumn[];
  doors: readonly FloorPlanDoor[];
  windows: readonly FloorPlanWindow[];
  fixtures: readonly FloorPlanFixture[];
  stairs?: readonly FloorPlanStaircase[];
  exteriorFacade?: FloorPlanExteriorFacade;
}>;

export const BAKERY_FLOOR_PLANS: Readonly<
  Record<BakeryFloorPlanId, BakeryFloorPlanSpec>
> = {
  "kinshicho-6992842011": {
    id: "kinshicho-6992842011",
    label: "Kinshicho 6992842011 · Hata Bldg 102 1F (25.00 m²)",
    shortLabel: "Kinshicho 6992842011 (25.0 m²)",
    location: "Sumida-ku Kinshi 2-10-7 · 5 min from Kinshicho Sta.",
    sourceUrl: "https://www.inshokuten.com/bukken/bukkens/407308",
    areaSqm: 25.0,
    areaTsubo: 7.56,
    width: 5.46,
    depth: 4.58,
    ceilingHeight: 2.65,
    cutawayWallHeight: 1.15,
    clearMainSpan: { width: 5.46, depth: 3.54, areaSqm: 19.33 },
    exteriorFacade: {
      buildingStories: 4,
      claddingColor: 0xddd4c2,
      claddingStyle: "rc-stucco",
      lintelTopY: 2.86,
      shutterBox: true,
      shutterColor: 0x3b3530,
      awning: {
        color: 0x4b3b31,
        trimColor: 0xf4ecdc,
        projection: 0.84,
        topY: 2.58,
        frontDropY: 2.24,
        valanceHeight: 0.22,
        signText: "PURIN",
      },
      streetStyle: "asphalt-white-line",
      upperFacadeStyle: "balcony-and-windows",
      neighborContext: "hata-kinshi-2-10-7",
    },
    zones: [
      {
        id: "toilet-room",
        label: "Enclosed restroom (トイレ)",
        kind: "toilet",
        x0: -2.73,
        z0: -2.29,
        x1: -1.39,
        z1: -1.25,
      },
      {
        id: "toilet-vestibule",
        label: "Restroom baffle vestibule",
        kind: "corridor",
        x0: -1.39,
        z0: -2.29,
        x1: -0.63,
        z1: -1.25,
      },
      {
        id: "wet-kitchen",
        label: "Rear sink, grease-trap & wash bay",
        kind: "wet",
        x0: -0.63,
        z0: -2.29,
        x1: 2.32,
        z1: -1.25,
      },
      {
        id: "main-floor",
        label: "Main bakery & café floor (店舗)",
        kind: "main",
        x0: -2.73,
        z0: -1.25,
        x1: 2.73,
        z1: 2.29,
      },
    ],
    walls: [
      // North rear RC exterior wall
      {
        id: "wall-north",
        x0: -2.73,
        z0: -2.29,
        x1: 2.73,
        z1: -2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // West & east party/exterior RC walls
      {
        id: "wall-west",
        x0: -2.73,
        z0: -2.29,
        x1: -2.73,
        z1: 2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-east",
        x0: 2.73,
        z0: -2.29,
        x1: 2.73,
        z1: 2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Northwest restroom south partition & 0.76 m privacy baffle wall
      {
        id: "wall-toilet-south-baffle",
        x0: -2.73,
        z0: -1.25,
        x1: -0.63,
        z1: -1.25,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // Restroom east hinge jamb above door opening (door z=-1.97..-1.29)
      {
        id: "wall-toilet-east-jamb",
        x0: -1.39,
        z0: -2.29,
        x1: -1.39,
        z1: -1.97,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // South streetfront double-shutter bays (west entry + glazing, central mullion, east glazing)
      {
        id: "wall-south-west-pier",
        x0: -2.73,
        z0: 2.29,
        x1: -2.53,
        z1: 2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-south-west-sill",
        x0: -1.63,
        z0: 2.29,
        x1: -0.08,
        z1: 2.29,
        thickness: 0.14,
        height: 0.14,
        exterior: true,
      },
      {
        id: "wall-south-center-post",
        x0: -0.08,
        z0: 2.29,
        x1: 0.08,
        z1: 2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-south-east-sill",
        x0: 0.08,
        z0: 2.29,
        x1: 2.53,
        z1: 2.29,
        thickness: 0.14,
        height: 0.14,
        exterior: true,
      },
      {
        id: "wall-south-east-pier",
        x0: 2.53,
        z0: 2.29,
        x1: 2.73,
        z1: 2.29,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
    ],
    columns: [
      {
        id: "column-ne-rc",
        label: "Northeast RC structural column",
        x0: 2.32,
        z0: -2.29,
        x1: 2.73,
        z1: -1.88,
        height: 1.15,
      },
    ],
    doors: [
      {
        id: "door-front-entry",
        label: "Streetfront glass entrance",
        hingeX: -2.53,
        hingeZ: 2.29,
        leafX: -2.53,
        leafZ: 3.19,
        width: 0.9,
        height: 2.15,
        swingRad: -1.5708,
      },
      {
        id: "door-toilet",
        label: "Toilet door",
        hingeX: -1.39,
        hingeZ: -1.97,
        leafX: -0.71,
        leafZ: -1.97,
        width: 0.68,
        height: 2.0,
        swingRad: 1.5708,
      },
    ],
    windows: [
      {
        id: "window-south-west-storefront",
        label: "West shutter bay storefront glazing",
        x0: -1.63,
        z0: 2.29,
        x1: -0.08,
        z1: 2.29,
        sillHeight: 0.14,
        headHeight: 2.15,
        panels: 2,
        storefront: true,
      },
      {
        id: "window-south-east-storefront",
        label: "East shutter bay storefront glazing",
        x0: 0.08,
        z0: 2.29,
        x1: 2.53,
        z1: 2.29,
        sillHeight: 0.14,
        headHeight: 2.15,
        panels: 2,
        storefront: true,
      },
    ],
    fixtures: [
      {
        id: "fixture-rear-sink",
        label: "Utility prep sink & grease-trap hookup",
        kind: "sink-counter",
        x0: -0.62,
        z0: -2.18,
        x1: -0.02,
        z1: -1.66,
        height: 0.85,
        facing: "south",
      },
      {
        id: "fixture-toilet",
        label: "Existing toilet (トイレ)",
        kind: "toilet",
        x0: -2.65,
        z0: -1.86,
        x1: -2.03,
        z1: -1.36,
        height: 0.78,
        facing: "east",
      },
    ],
  },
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

  "machiya-sun-reve": {
    id: "machiya-sun-reve",
    label: "Machiya Sun Reve · Sun Reve 1F (25.74 m²)",
    shortLabel: "Machiya Sun Reve (25.7 m²)",
    location: "Arakawa-ku Machiya 2-17-7 · 6 min from Machiya Sta.",
    sourceUrl: "",
    areaSqm: 25.74,
    areaTsubo: 7.79,
    width: 4.06,
    depth: 7.9,
    ceilingHeight: 2.6,
    cutawayWallHeight: 1.15,
    clearMainSpan: { width: 3.14, depth: 5.94, areaSqm: 18.65 },
    zones: [
      {
        id: "wet-kitchen",
        label: "Rear wet kitchen alcove",
        kind: "wet",
        x0: -2.03,
        z0: -3.15,
        x1: -0.94,
        z1: -1.99,
      },
      {
        id: "toilet-room",
        label: "Independent washroom & toilet (洗面所独立)",
        kind: "toilet",
        x0: -0.94,
        z0: -3.95,
        x1: 0.2,
        z1: -2.53,
      },
      {
        id: "storage-warehouse",
        label: "Rear storage warehouse (倉庫)",
        kind: "closet",
        x0: 0.2,
        z0: -3.95,
        x1: 2.03,
        z1: -1.99,
      },
      {
        id: "rear-vestibule",
        label: "Washroom & storage vestibule",
        kind: "main",
        x0: -0.94,
        z0: -2.53,
        x1: 0.2,
        z1: -1.99,
      },
      {
        id: "main-floor",
        label: "Main production kitchen (店舗)",
        kind: "main",
        x0: -2.03,
        z0: -1.99,
        x1: 1.11,
        z1: 1.6,
      },
      {
        id: "front-counter-hall",
        label: "Customer counter & takeaway room (カウンター)",
        kind: "main",
        x0: -2.03,
        z0: 1.6,
        x1: 1.11,
        z1: 3.95,
      },
    ],
    voids: [
      // Northwest exterior shared passage (共有スペース)
      { x0: -2.03, z0: -3.95, x1: -0.94, z1: -3.15 },
      // Southeast non-rented building setback south of storage warehouse
      { x0: 1.11, z0: -1.99, x1: 2.03, z1: 3.95 },
    ],
    walls: [
      // North rear exterior wall of toilet & warehouse
      {
        id: "wall-north-rear",
        x0: -0.94,
        z0: -3.95,
        x1: 2.03,
        z1: -3.95,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      // Rear-left wet alcove north wall bordering shared passage
      {
        id: "wall-alcove-north",
        x0: -2.03,
        z0: -3.15,
        x1: -0.94,
        z1: -3.15,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      // West wall north & south of shared-passage service door (z=-2.35..-1.57)
      {
        id: "wall-west-north",
        x0: -2.03,
        z0: -3.15,
        x1: -2.03,
        z1: -2.35,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-west-south",
        x0: -2.03,
        z0: -1.57,
        x1: -2.03,
        z1: 3.95,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      // Storage warehouse east & south exterior walls
      {
        id: "wall-warehouse-east",
        x0: 2.03,
        z0: -3.95,
        x1: 2.03,
        z1: -1.99,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-warehouse-south",
        x0: 1.11,
        z0: -1.99,
        x1: 2.03,
        z1: -1.99,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      // Main shop & front counter east exterior wall
      {
        id: "wall-east-main",
        x0: 1.11,
        z0: -1.99,
        x1: 1.11,
        z1: 3.95,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Washroom & toilet enclosure walls
      {
        id: "wall-toilet-west",
        x0: -0.94,
        z0: -3.95,
        x1: -0.94,
        z1: -2.53,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      {
        id: "wall-toilet-east",
        x0: 0.2,
        z0: -3.95,
        x1: 0.2,
        z1: -2.53,
        thickness: 0.12,
        height: 1.15,
        exterior: false,
      },
      {
        id: "wall-toilet-inner",
        x0: -0.94,
        z0: -3.15,
        x1: -0.38,
        z1: -3.15,
        thickness: 0.09,
        height: 1.15,
        exterior: false,
      },
      {
        id: "wall-washroom-south",
        x0: -0.94,
        z0: -2.53,
        x1: -0.48,
        z1: -2.53,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // Angled jamb walls framing the chamfered storage warehouse doorway
      {
        id: "wall-warehouse-diag-nw",
        x0: 0.2,
        z0: -2.53,
        x1: 0.312,
        z1: -2.464,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      {
        id: "wall-warehouse-diag-se",
        x0: 0.974,
        z0: -2.071,
        x1: 1.11,
        z1: -1.99,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // Partition wall with pass-through window separating kitchen & counter room
      {
        id: "wall-counter-partition",
        x0: -2.03,
        z0: 1.6,
        x1: 0.02,
        z1: 1.6,
        thickness: 0.12,
        height: 1.15,
        exterior: false,
      },
      // South streetfront piers & glazing sill (2.22 m storefront opening x=-1.57..0.65)
      {
        id: "wall-south-west-pier",
        x0: -2.03,
        z0: 3.95,
        x1: -1.57,
        z1: 3.95,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-south-sill",
        x0: -0.67,
        z0: 3.95,
        x1: 0.65,
        z1: 3.95,
        thickness: 0.14,
        height: 0.12,
        exterior: true,
      },
      {
        id: "wall-south-east-pier",
        x0: 0.65,
        z0: 3.95,
        x1: 1.11,
        z1: 3.95,
        thickness: 0.15,
        height: 1.15,
        exterior: true,
      },
    ],
    columns: [
      {
        id: "pilaster-east-chase",
        label: "East kitchen plumbing & exhaust chase",
        x0: 0.97,
        z0: -1.55,
        x1: 1.11,
        z1: 1.52,
        height: 1.15,
      },
    ],
    doors: [
      {
        id: "door-front-entry",
        label: "Streetfront glass entrance",
        hingeX: -1.57,
        hingeZ: 3.95,
        leafX: -1.57,
        leafZ: 4.85,
        width: 0.9,
        height: 2.15,
        swingRad: -1.5708,
      },
      {
        id: "door-west-shared",
        label: "Shared passage service door",
        hingeX: -2.03,
        hingeZ: -2.35,
        leafX: -2.81,
        leafZ: -2.35,
        width: 0.78,
        height: 2.0,
        swingRad: -1.5708,
      },
      {
        id: "door-toilet",
        label: "Washroom & toilet door",
        hingeX: 0.16,
        hingeZ: -2.53,
        leafX: 0.16,
        leafZ: -1.89,
        width: 0.64,
        height: 2.0,
        swingRad: 1.5708,
      },
      {
        id: "door-warehouse",
        label: "Storage warehouse door (倉庫)",
        hingeX: 0.312,
        hingeZ: -2.464,
        leafX: -0.08,
        leafZ: -1.802,
        width: 0.77,
        height: 2.0,
        swingRad: -1.5708,
      },
    ],
    windows: [
      {
        id: "window-south-storefront",
        label: "2.22 m aluminum-framed streetfront glazing",
        x0: -0.67,
        z0: 3.95,
        x1: 0.65,
        z1: 3.95,
        sillHeight: 0.12,
        headHeight: 2.15,
        panels: 2,
        storefront: true,
      },
      {
        id: "window-counter-pass",
        label: "Kitchen-to-counter pass-through window",
        x0: -0.72,
        z0: 1.6,
        x1: -0.26,
        z1: 1.6,
        sillHeight: 1.05,
        headHeight: 1.65,
        panels: 1,
        storefront: false,
      },
      {
        id: "window-north-toilet",
        label: "North toilet louver window",
        x0: -0.76,
        z0: -3.95,
        x1: -0.34,
        z1: -3.95,
        sillHeight: 1.35,
        headHeight: 1.85,
        panels: 1,
        storefront: false,
      },
    ],
    fixtures: [
      {
        id: "fixture-kitchen-sink",
        label: "Existing kitchen sink & utility hookup",
        kind: "sink-counter",
        x0: -1.94,
        z0: -3.07,
        x1: -1.1,
        z1: -2.52,
        height: 0.85,
        facing: "south",
      },
      {
        id: "fixture-washroom-basin",
        label: "Independent washroom basin (洗面所独立)",
        kind: "sink-counter",
        x0: -0.88,
        z0: -3.08,
        x1: -0.4,
        z1: -2.58,
        height: 0.82,
        facing: "east",
      },
      {
        id: "fixture-toilet",
        label: "Dedicated toilet (専用トイレ)",
        kind: "toilet",
        x0: -0.84,
        z0: -3.78,
        x1: -0.22,
        z1: -3.28,
        height: 0.78,
        facing: "east",
      },
    ],
  },

  "yokogawa-215128041": {
    id: "yokogawa-215128041",
    label: "Yokogawa 215128041 · La Bertie Kinshi Koen 1F (52.92 m²)",
    shortLabel: "Yokogawa 215128041 (52.9 m²)",
    location: "Sumida-ku Yokogawa 3-2-10 · 9 min from Kinshicho Sta.",
    sourceUrl: "https://www.ielove.co.jp/chintai_tempo/c2-215128041/",
    areaSqm: 52.92,
    areaTsubo: 16.01,
    width: 4.5,
    depth: 13.52,
    ceilingHeight: 2.68,
    cutawayWallHeight: 1.15,
    clearMainSpan: { width: 4.5, depth: 7.44, areaSqm: 45.81 },
    exteriorFacade: {
      buildingStories: 5,
      claddingColor: 0x9fa6ae,
      claddingStyle: "grey-mosaic-tile",
      lintelTopY: 2.86,
      shutterBox: true,
      shutterColor: 0x2f3339,
      awning: {
        color: 0x3b2c23,
        trimColor: 0xf4ecdc,
        projection: 0.76,
        topY: 2.66,
        frontDropY: 2.42,
        valanceHeight: 0.2,
        signText: "PURIN",
      },
      streetStyle: "asphalt-white-line",
      upperFacadeStyle: "tiled-balcony-and-stairs",
      neighborContext: "la-bertie-yokogawa-3-2-10",
      jewelBoxFrame: true,
    },
    zones: [
      {
        id: "toilet-room",
        label: "Back-left restroom & handwash alcove (トイレ・手洗)",
        kind: "toilet",
        x0: -2.25,
        z0: -6.76,
        x1: -0.83,
        z1: -5.18,
      },
      {
        id: "wet-kitchen",
        label: "Rear kitchenette & wash utility room",
        kind: "wet",
        x0: -0.83,
        z0: -6.76,
        x1: 2.25,
        z1: -5.18,
      },
      {
        id: "main-floor",
        label: "Wide rear production & café hall (店舗)",
        kind: "main",
        x0: -2.25,
        z0: -5.18,
        x1: 2.25,
        z1: 2.26,
      },
      {
        id: "front-counter-hall",
        label: "Streetfront showcase & entry bay",
        kind: "main",
        x0: -2.25,
        z0: 2.26,
        x1: 0.49,
        z1: 6.76,
      },
    ],
    voids: [
      // Southeast exterior staircase to 2F–5F residential floors
      { x0: 0.49, z0: 2.26, x1: 2.25, z1: 6.76 },
    ],
    walls: [
      // North rear exterior wall
      {
        id: "wall-north",
        x0: -2.25,
        z0: -6.76,
        x1: 2.25,
        z1: -6.76,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Full-length west exterior/party wall
      {
        id: "wall-west",
        x0: -2.25,
        z0: -6.76,
        x1: -2.25,
        z1: 6.76,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // East exterior wall along wide rear hall
      {
        id: "wall-east-rear",
        x0: 2.25,
        z0: -6.76,
        x1: 2.25,
        z1: 2.26,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Interior step-in exterior wall behind southeast outdoor 2F staircase
      {
        id: "wall-step-south",
        x0: 0.49,
        z0: 2.26,
        x1: 2.25,
        z1: 2.26,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // East exterior wall of narrow front storefront bay bordering outdoor staircase
      {
        id: "wall-east-front",
        x0: 0.49,
        z0: 2.26,
        x1: 0.49,
        z1: 6.76,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      // Interior divider between back-left WC and rear kitchenette
      {
        id: "wall-wc-east",
        x0: -0.83,
        z0: -6.76,
        x1: -0.83,
        z1: -5.18,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // South partition of WC room west of door (door opening x=-1.68..-1.00)
      {
        id: "wall-wc-south-west",
        x0: -2.25,
        z0: -5.18,
        x1: -1.68,
        z1: -5.18,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // Narrow jamb between WC door and kitchenette door (x=-1.00..-0.73)
      {
        id: "wall-rear-center-jamb",
        x0: -1.0,
        z0: -5.18,
        x1: -0.73,
        z1: -5.18,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // South partition of rear kitchenette east of door (door opening x=-0.73..0.01)
      {
        id: "wall-wet-south-east",
        x0: 0.01,
        z0: -5.18,
        x1: 2.25,
        z1: -5.18,
        thickness: 0.1,
        height: 1.15,
        exterior: false,
      },
      // South streetfront single-bay piers & display window sill (x=-2.25..0.49)
      {
        id: "wall-south-west-pier",
        x0: -2.25,
        z0: 6.76,
        x1: -2.01,
        z1: 6.76,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
      {
        id: "wall-south-sill",
        x0: -1.11,
        z0: 6.76,
        x1: 0.25,
        z1: 6.76,
        thickness: 0.14,
        height: 0.14,
        exterior: true,
      },
      {
        id: "wall-south-east-pier",
        x0: 0.25,
        z0: 6.76,
        x1: 0.49,
        z1: 6.76,
        thickness: 0.16,
        height: 1.15,
        exterior: true,
      },
    ],
    columns: [],
    doors: [
      {
        id: "door-front-entry",
        label: "Streetfront glass entrance",
        hingeX: -2.01,
        hingeZ: 6.76,
        leafX: -2.01,
        leafZ: 7.66,
        width: 0.9,
        height: 2.38,
        swingRad: -1.5708,
      },
      {
        id: "door-toilet",
        label: "Restroom door",
        hingeX: -1.68,
        hingeZ: -5.18,
        leafX: -1.68,
        leafZ: -4.5,
        width: 0.68,
        height: 2.0,
        swingRad: -1.5708,
      },
      {
        id: "door-wet-kitchen",
        label: "Rear kitchenette door",
        hingeX: -0.73,
        hingeZ: -5.18,
        leafX: -0.73,
        leafZ: -4.44,
        width: 0.74,
        height: 2.05,
        swingRad: -1.5708,
      },
    ],
    windows: [
      {
        id: "window-south-storefront",
        label: "Full-height clear streetfront pie display glass",
        x0: -1.11,
        z0: 6.76,
        x1: 0.25,
        z1: 6.76,
        sillHeight: 0.04,
        headHeight: 2.38,
        panels: 1,
        storefront: true,
      },
    ],
    fixtures: [
      {
        id: "fixture-toilet",
        label: "Existing western toilet (洋式トイレ)",
        kind: "toilet",
        x0: -2.18,
        z0: -6.68,
        x1: -1.56,
        z1: -6.12,
        height: 0.78,
        facing: "east",
      },
      {
        id: "fixture-toilet-basin",
        label: "Restroom handwash sink (手洗器)",
        kind: "sink-counter",
        x0: -2.18,
        z0: -5.94,
        x1: -1.8,
        z1: -5.36,
        height: 0.8,
        facing: "east",
      },
      {
        id: "fixture-rear-sink",
        label: "Rear kitchenette sink & prep hookup",
        kind: "sink-counter",
        x0: -0.74,
        z0: -6.66,
        x1: -0.14,
        z1: -6.1,
        height: 0.85,
        facing: "south",
      },
    ],
  },
};

export const BAKERY_FLOOR_PLAN_ORDER: readonly BakeryFloorPlanId[] = [
  "asakusabashi-t101940",
  "kinshicho-6992842011",
  "yokogawa-215128041",
  "machiya-sun-reve",
];
