import {
  RecipePlayback,
  arcVec3,
  clamp,
  cobotSample,
  lerp,
  lerpVec3,
  recipeStages,
  smoothstep,
  stageAt,
  stageSpan,
} from "../recipe-playback";

export type FinancierBakeMode = "convection" | "conventional";
export type FinancierMouldCount = 1 | 2 | 3;
/**
 * A shelf of the Maruzen MBCO-4ME that takes a mould tray. Shelf 4 sits 65 mm
 * under the chamber roof, and the FR10 clamp does not fit there (KIT-02).
 */
export type FinancierOvenShelf = 1 | 2 | 3;
export type FinancierBakeCheck =
  | "none"
  | "carrier-handoff-recovery"
  | "cell-2-restage-recovery"
  | "under-preheated"
  | "over-baked";

export type FinancierHandoffRecoveryPreset =
  "nominal-handoff" | "carrier-slip-recovery" | "cell-2-restage-recovery";

export type FinancierHandoffRecovery = Readonly<{
  preset: FinancierHandoffRecoveryPreset;
  slipLateralMm: number;
  reSeatSeconds: number;
  holdReleaseSeconds: number;
  coolingBufferMin: number;
  cellRoute:
    "cold-cell-1-direct" | "cold-cell-1-reseat" | "cold-cell-1-to-2-failover";
  summary: string;
}>;

export function buildFinancierHandoffRecovery(
  preset: FinancierHandoffRecoveryPreset,
): FinancierHandoffRecovery {
  switch (preset) {
    case "carrier-slip-recovery":
      return {
        preset: "carrier-slip-recovery",
        slipLateralMm: 14,
        reSeatSeconds: 45,
        holdReleaseSeconds: 120,
        coolingBufferMin: 4,
        cellRoute: "cold-cell-1-reseat",
        summary:
          "14 mm tray clamp slip re-seated by FR10 (+45 s datum check · 120 s hold release · Batch B cell handoff gated on Batch A clearance)",
      };
    case "cell-2-restage-recovery":
      return {
        preset: "cell-2-restage-recovery",
        slipLateralMm: 18,
        reSeatSeconds: 60,
        holdReleaseSeconds: 120,
        coolingBufferMin: 4,
        cellRoute: "cold-cell-1-to-2-failover",
        summary:
          "18 mm tray clamp hold recovered via Cell 1 → Cell 2 restage failover (+60 s re-registration · 120 s hold release · secondary baker handoff)",
      };
    case "nominal-handoff":
      return {
        preset: "nominal-handoff",
        slipLateralMm: 0,
        reSeatSeconds: 0,
        holdReleaseSeconds: 0,
        coolingBufferMin: 3,
        cellRoute: "cold-cell-1-direct",
        summary:
          "Nominal 0 mm tray alignment · direct Robot cell 1 cold transfer (3 min in-mould cooling)",
      };
  }
}

export function handoffPresetForBakeCheck(
  check: FinancierBakeCheck,
): FinancierHandoffRecoveryPreset {
  if (check === "carrier-handoff-recovery") return "carrier-slip-recovery";
  if (check === "cell-2-restage-recovery") return "cell-2-restage-recovery";
  return "nominal-handoff";
}

export type FinancierBakePhase =
  | "deposit-moulds"
  | "load-oven"
  | "convection-bake"
  | "unload-cool"
  | "completed"
  | "failed";

export type FinancierBakeRecipeConfig = Readonly<{
  mode: FinancierBakeMode;
  mouldCount: FinancierMouldCount;
  targetOvenTempC: number;
  portionG: number;
  check: FinancierBakeCheck;
}>;

/** The café's batch: 3 moulds, 24 financiers, 600 g of batter. */
export const DEFAULT_FINANCIER_BAKE_RECIPE: FinancierBakeRecipeConfig = {
  mode: "convection",
  mouldCount: 3,
  targetOvenTempC: 170,
  portionG: 25,
  check: "none",
};

export type FinancierBakeOutcome =
  | Readonly<{
      kind: "completed";
      mouldCount: FinancierMouldCount;
      cavitiesFilled: number;
      depositedBatterG: number;
      retainedBatterG: number;
      evaporatedWaterG: number;
      bakedFinanciersG: number;
      pieceMassG: number;
      acceptedPieces: number;
      shelves: readonly FinancierOvenShelf[];
      peakOvenTempC: number;
      finalCoreTempC: number;
      handoffRecovery: FinancierHandoffRecovery;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
    }>;

type Vec3 = readonly [number, number, number];

/** One 400 × 300 mm oven tray with its one Matsunaga mould. */
export type FinancierTraySample = Readonly<{
  shelf: FinancierOvenShelf;
  trayPosZUp: Vec3;
  trayYawRad: number;
  mouldPosZUp: Vec3;
  /** The yaw of the mould: its 300 mm side lies across the 400 mm of the tray. */
  mouldYawRad: number;
  cavityFillFractions: readonly number[];
}>;

export type FinancierBakeSample = Readonly<{
  step: number;
  timeS: number;
  phase: FinancierBakePhase;
  stage: string;
  scale: Readonly<{
    displayedG: number;
    panDeflectionM: number;
    tared: boolean;
    mouldOnScale: boolean;
  }>;
  depositor: Readonly<{
    nozzlePosZUp: Vec3;
    funnelBatterG: number;
    activeMouldIndex: number;
    activeCavityIndex: number;
    pouringRateGS: number;
  }>;
  mouldTray: Readonly<{
    trays: readonly FinancierTraySample[];
    mouldCount: FinancierMouldCount;
    cavitiesFilled: number;
    depositedG: number;
    currentMassG: number;
    evaporatedG: number;
    bosseRise: number;
    crustBrowning: number;
    coreTempC: number;
  }>;
  oven: Readonly<{
    mode: FinancierBakeMode;
    shelves: readonly FinancierOvenShelf[];
    state: "idle" | "running" | "ready" | "fault";
    chamberTempC: number;
    targetTempC: number;
    /** 0 before the bake, 1 after it. */
    bakeProgress: number;
    doorAngleRad: number;
    handleAngleRad: number;
    fanRpm: number;
    lampActive: boolean;
    steamLossG: number;
  }>;
  cobot: Readonly<{
    toolZUp: Vec3;
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding: "depositor" | "mould" | "oven-tray" | "oven-handle" | "none";
  }>;
  outcome: FinancierBakeOutcome | null;
}>;

/**
 * Rail heights of the Maruzen MBCO-4ME above the bench, by shelf
 * (`mbco4_rail<n>_site` of its MJCF). The tray rack has a tier at each height.
 */
export const MBCO4_SHELF_HEIGHT_M: Readonly<
  Record<FinancierOvenShelf, number>
> = {
  1: 0.185,
  2: 0.265,
  3: 0.345,
};

/**
 * One 400 × 300 mm tray for each mould. One tray bakes on the middle shelf, two
 * keep a free shelf between them for the air, and three take shelves 1 to 3.
 */
export function financierTrayShelves(
  mouldCount: FinancierMouldCount,
): readonly FinancierOvenShelf[] {
  switch (mouldCount) {
    case 1:
      return [2];
    case 2:
      return [1, 3];
    case 3:
      return [1, 2, 3];
  }
}

/**
 * Shared Z-up workcell geometry calibrated to Ohaus Ranger 3000, Matsunaga 8P
 * moulds, piston depositor, tray rack, Maruzen MBCO-4ME oven, and FAIRINO FR10.
 */
export const FINANCIER_BAKE_GEOMETRY = {
  robotBaseZUp: [-0.36, 0.48, 0.0] as Vec3,
  /** The empty moulds nest on the Ohaus pan; the lowest sits here. */
  scaleMouldZUp: [-0.58, -0.142, 0.117] as Vec3,
  /** The height of one nested Matsunaga mould above the one below. */
  mouldNestM: 0.012,
  depositorRestZUp: [-0.58, 0.14, 0.048] as Vec3,
  depositorHandleOffsetZUp: [0, 0.064, 0.085] as Vec3,
  /** The tray rack on the bench; its tiers are at the oven's rail heights. */
  trayRackZUp: [-0.16, -0.18, 0] as Vec3,
  /** A tray in the rack has its front lip to the scale (zero wrist wrap). */
  trayRackYawRad: Math.PI / 2,
  ovenRootYup: [0.56, 0, 0.08] as Vec3,
  /** Oven angled 75 deg inward toward the cobot & tray rack for singularity- and collision-free loading. */
  ovenYawRad: (75 * Math.PI) / 180,
} as const;

/** Half the 300 mm depth of an MBCO-4ME tray: the front lip is this far ahead. */
const TRAY_HALF_DEPTH_M = 0.15;
/** A mould stands on the tray deck this far above the tray origin. */
const TRAY_DECK_M = 0.003;
/** Half the 220 mm side of a mould, which lies along the depth of its tray. */
const MOULD_HALF_DEPTH_M = 0.11;
/** Oven-local depth of the rail sites, and of a tray just clear of the door. */
const OVEN_SHELF_DEPTH_M = 0.14;
const OVEN_ENTRY_DEPTH_M = 0.5;
/** A tray that leaves the rack stops with its back clear of the rack front. */
const RACK_ENTRY_M = 0.34;
/** A mould stops in front of its tier with its back clear of the rack front. */
const MOULD_ENTRY_M = 0.3;
/** The open door costs the chamber about 1.5 °C each second. */
const DOOR_LOSS_C_PER_S = 1.5;
const DOSE_SECONDS_PER_CAVITY = 0.9;
const BAKE_SECONDS = 20;
const INITIAL_BATTER_POOL_G = 726.0;

/** 8 cavity offsets from the centre of a 220 × 300 mm mould at yaw 0 (2 columns along X, 4 rows along Y). */
const CAVITY_OFFSETS: readonly (readonly [number, number])[] = [
  [-0.048, -0.096],
  [0.048, -0.096],
  [-0.048, -0.032],
  [0.048, -0.032],
  [-0.048, 0.032],
  [0.048, 0.032],
  [-0.048, 0.096],
  [0.048, 0.096],
];

/** Maps oven-local Y-up `(lx, ly, lz)` into world Z-up for the angled Maruzen MBCO-4ME. */
function ovenLocalToWorldZUp(lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(FINANCIER_BAKE_GEOMETRY.ovenYawRad);
  const s = Math.sin(FINANCIER_BAKE_GEOMETRY.ovenYawRad);
  const wx = FINANCIER_BAKE_GEOMETRY.ovenRootYup[0] + lx * c - lz * s;
  const wzYup = FINANCIER_BAKE_GEOMETRY.ovenRootYup[2] + lx * s + lz * c;
  return [wx, -wzYup, ly];
}

/** World Z-up position of the angled Maruzen MBCO-4ME door handle drop grip at `doorAngleRad`. */
function ovenDoorHandleZUp(doorAngleRad: number): Vec3 {
  // Hinge in oven local Y-up: (-0.340, 0.316, 0.338); drop grip center: (0.146, 0.245, 0.380)
  // Door rotates by -doorAngleRad around +Y.
  const dx = 0.146 - -0.34;
  const dz = 0.38 - 0.338;
  const c = Math.cos(doorAngleRad);
  const s = Math.sin(doorAngleRad);
  const xLocal = -0.34 + dx * c - dz * s;
  const zLocal = 0.338 + dx * s + dz * c;
  return ovenLocalToWorldZUp(xLocal, 0.245, zLocal);
}

/** The horizontal direction in which the front lip of a tray at `yawRad` points. */
function frontOf(yawRad: number): readonly [number, number] {
  return [-Math.sin(yawRad), -Math.cos(yawRad)];
}

function ahead(pos: Vec3, yawRad: number, metres: number, up = 0): Vec3 {
  const [fx, fy] = frontOf(yawRad);
  return [pos[0] + fx * metres, pos[1] + fy * metres, pos[2] + up];
}

const RACK_YAW = FINANCIER_BAKE_GEOMETRY.trayRackYawRad;
const OVEN_YAW = FINANCIER_BAKE_GEOMETRY.ovenYawRad;

function rackTrayZUp(shelf: FinancierOvenShelf): Vec3 {
  const [x, y] = FINANCIER_BAKE_GEOMETRY.trayRackZUp;
  return [x, y, MBCO4_SHELF_HEIGHT_M[shelf]];
}

function rackEntryZUp(shelf: FinancierOvenShelf): Vec3 {
  return ahead(rackTrayZUp(shelf), RACK_YAW, RACK_ENTRY_M);
}

function ovenTrayZUp(shelf: FinancierOvenShelf): Vec3 {
  return ovenLocalToWorldZUp(
    -0.09,
    MBCO4_SHELF_HEIGHT_M[shelf],
    OVEN_SHELF_DEPTH_M,
  );
}

function ovenEntryZUp(shelf: FinancierOvenShelf): Vec3 {
  return ovenLocalToWorldZUp(
    -0.09,
    MBCO4_SHELF_HEIGHT_M[shelf],
    OVEN_ENTRY_DEPTH_M,
  );
}

/** The front lip of a tray, where the FR10 clamp holds it. */
function trayLipTcp(tray: Vec3, yawRad: number): Vec3 {
  return ahead(tray, yawRad, TRAY_HALF_DEPTH_M, 0.012);
}

function mouldOnTray(tray: Vec3): Vec3 {
  return [tray[0], tray[1], tray[2] + TRAY_DECK_M];
}

/** The mould edge that faces the rack front, where the FR10 clamp holds it. */
function mouldEdgeTcp(mould: Vec3): Vec3 {
  return ahead(mould, RACK_YAW, MOULD_HALF_DEPTH_M, 0.006);
}

/** The wrist yaw that holds the front lip of a tray at `trayYawRad`. */
function lipWristYaw(trayYawRad: number): number {
  return Math.PI / 2 - trayYawRad;
}

function depositorTcp(nozzle: Vec3): Vec3 {
  const offset = FINANCIER_BAKE_GEOMETRY.depositorHandleOffsetZUp;
  return [nozzle[0] + offset[0], nozzle[1] + offset[1], nozzle[2] + offset[2]];
}

type LegKind =
  | "grab-depositor"
  | "to-first-cavity"
  | "dose"
  | "park-depositor"
  | "reach-mould"
  | "lift-mould"
  | "seat-mould"
  | "open-door"
  | "reach-tray"
  | "draw-tray"
  | "carry-tray"
  | "seat-tray"
  | "close-door";

/** One move of the arm; `index` is the mould or the tray that it serves. */
type Leg = Readonly<{ kind: LegKind; seconds: number; index: number }>;

const DEPOSIT_LEGS: readonly (readonly [LegKind, number])[] = [
  ["grab-depositor", 1.0],
  ["to-first-cavity", 1.2],
  ["dose", 8 * DOSE_SECONDS_PER_CAVITY],
  ["park-depositor", 1.2],
  ["reach-mould", 0.9],
  ["lift-mould", 1.2],
  ["seat-mould", 0.9],
];

function trayLegs(
  count: number,
  open: number,
  perTray: readonly (readonly [LegKind, number])[],
  close: number,
): readonly Leg[] {
  const legs: Leg[] = [{ kind: "open-door", seconds: open, index: 0 }];
  for (let index = 0; index < count; index++) {
    if (index > 0) legs.push({ kind: "reach-tray", seconds: 1.2, index });
    for (const [kind, seconds] of perTray) legs.push({ kind, seconds, index });
  }
  legs.push({ kind: "close-door", seconds: close, index: count - 1 });
  return legs;
}

/** The moves of each stage: the run grows by one dosing and one transfer for each mould. */
function financierBakeLegs(count: FinancierMouldCount) {
  const deposit: Leg[] = [];
  for (let index = 0; index < count; index++) {
    for (const [kind, seconds] of DEPOSIT_LEGS)
      deposit.push({ kind, seconds, index });
  }
  return {
    deposit,
    load: trayLegs(
      count,
      3.6,
      [
        ["draw-tray", 0.9],
        ["carry-tray", 1.6],
        ["seat-tray", 1.4],
      ],
      2.8,
    ),
    unload: trayLegs(
      count,
      3.0,
      [
        ["draw-tray", 1.4],
        ["carry-tray", 1.6],
        ["seat-tray", 0.9],
      ],
      3.6,
    ),
  };
}

const sumSeconds = (legs: readonly Leg[]) =>
  legs.reduce((total, leg) => total + leg.seconds, 0);

/** The stages of the playback (Refactor 18, step 16B), for a batch of `mouldCount` moulds. */
function financierBakeStages(mouldCount: FinancierMouldCount) {
  const legs = financierBakeLegs(mouldCount);
  return recipeStages([
    ["deposit-moulds", sumSeconds(legs.deposit)],
    ["load-oven", sumSeconds(legs.load)],
    ["convection-bake", BAKE_SECONDS],
    ["unload-cool", sumSeconds(legs.unload)],
  ]);
}

/** The leg at `elapsedS` into a stage, with its progress `u` in `[0, 1]`. */
function legAt(
  legs: readonly Leg[],
  elapsedS: number,
): Readonly<{ leg: Leg; u: number; startS: number }> {
  let startS = 0;
  for (const leg of legs) {
    if (elapsedS < startS + leg.seconds)
      return { leg, u: clamp((elapsedS - startS) / leg.seconds, 0, 1), startS };
    startS += leg.seconds;
  }
  const last = legs[legs.length - 1]!;
  return { leg: last, u: 1, startS: startS - last.seconds };
}

export type FinancierBakeTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function financierBakeTimelineStages(
  mouldCount: FinancierMouldCount,
): readonly FinancierBakeTimelineStage[] {
  const stages = financierBakeStages(mouldCount);
  return [
    {
      id: "deposit-moulds",
      label: "1 · Ohaus Tare & Matsunaga 8P Cavity Dosing",
      ...stageSpan(stages, "deposit-moulds", "deposit-moulds"),
    },
    {
      id: "load-oven",
      label: "2 · Tray Transfer & Maruzen MBCO-4ME Shelf Load",
      ...stageSpan(stages, "load-oven", "load-oven"),
    },
    {
      id: "convection-bake",
      label: "3 · MBCO-4ME Bake · Bosse Rise & Maillard Crust",
      ...stageSpan(stages, "convection-bake", "convection-bake"),
    },
    {
      id: "unload-cool",
      label: "4 · Inspection, Unload & In-Mould Rack Cool",
      ...stageSpan(stages, "unload-cool", "unload-cool"),
    },
  ];
}

type Arm = {
  toolZUp: Vec3;
  wristYawRad: number;
  wristPitchRad: number;
  fingerOpeningM: number;
  holding: FinancierBakeSample["cobot"]["holding"];
};

type TrayState = {
  shelf: FinancierOvenShelf;
  pos: Vec3;
  yaw: number;
  mouldPos: Vec3;
  fills: number[];
};

const HOME_PARK_ZUP: Vec3 = [-0.36, 0.06, 0.4];
const DOOR_GRIP_MAX_RAD = 1.15;
const DOOR_OPEN_FULL_RAD = (95 * Math.PI) / 180;
/** Straight into the angled oven mouth (+0.2618 rad). */
const OVEN_INTO_YAW = lipWristYaw(OVEN_YAW);
const RACK_INTO_YAW = lipWristYaw(RACK_YAW);

/** The arm that grips the door handle, swings the door open, and leaves for `toTcp`. */
function openDoorArm(
  u: number,
  from: Readonly<{ tcp: Vec3; pitch: number; yaw: number }>,
  toTcp: Vec3,
  toArcHeight: number,
  toYaw: number,
): Readonly<{ arm: Arm; doorAngleRad: number; handleAngleRad: number }> {
  if (u < 0.32) {
    const s = u / 0.32;
    return {
      arm: {
        toolZUp: arcVec3(from.tcp, ovenDoorHandleZUp(0), s, 0.1),
        wristYawRad: lerp(from.yaw, OVEN_INTO_YAW, smoothstep(s)),
        wristPitchRad: lerp(from.pitch, 0.2, smoothstep(s)),
        fingerOpeningM: lerp(0.026, 0.008, smoothstep(s)),
        holding: s > 0.85 ? "oven-handle" : "none",
      },
      doorAngleRad: 0,
      handleAngleRad: 0,
    };
  }
  if (u < 0.8) {
    const s = smoothstep((u - 0.32) / 0.48);
    const doorAngleRad = lerp(0, DOOR_GRIP_MAX_RAD, s);
    return {
      arm: {
        toolZUp: ovenDoorHandleZUp(doorAngleRad),
        wristYawRad: lerp(OVEN_INTO_YAW, OVEN_INTO_YAW - 0.35, s),
        wristPitchRad: 0.2,
        fingerOpeningM: 0.008,
        holding: "oven-handle",
      },
      doorAngleRad,
      handleAngleRad: Math.sin(s * Math.PI) * 0.36,
    };
  }
  const s = (u - 0.8) / 0.2;
  return {
    arm: {
      toolZUp: arcVec3(
        ovenDoorHandleZUp(DOOR_GRIP_MAX_RAD),
        toTcp,
        s,
        toArcHeight,
      ),
      wristYawRad: lerp(OVEN_INTO_YAW - 0.35, toYaw, smoothstep(s)),
      wristPitchRad: 0.2,
      fingerOpeningM: lerp(0.024, 0.006, smoothstep(s)),
      holding: s > 0.85 ? "oven-tray" : "none",
    },
    doorAngleRad: lerp(DOOR_GRIP_MAX_RAD, DOOR_OPEN_FULL_RAD, smoothstep(s)),
    handleAngleRad: 0,
  };
}

/**
 * The arm that leaves `fromTcp` for the door handle and swings the door shut.
 * In `[0, gripEnd)` it reaches the handle, in `[gripEnd, swingEnd)` it swings,
 * and after `swingEnd` it parks.
 */
function closeDoorArm(
  u: number,
  fromTcp: Vec3,
  fromYaw: number,
  gripEnd: number,
  swingEnd: number,
): Readonly<{ arm: Arm; doorAngleRad: number; handleAngleRad: number }> {
  if (u < gripEnd) {
    const s = u / gripEnd;
    return {
      arm: {
        toolZUp: arcVec3(
          fromTcp,
          ovenDoorHandleZUp(DOOR_GRIP_MAX_RAD),
          s,
          0.06,
        ),
        wristYawRad: lerp(fromYaw, OVEN_INTO_YAW - 0.35, smoothstep(s)),
        wristPitchRad: 0.2,
        fingerOpeningM: lerp(0.024, 0.008, smoothstep(s)),
        holding: s > 0.85 ? "oven-handle" : "none",
      },
      doorAngleRad: lerp(DOOR_OPEN_FULL_RAD, DOOR_GRIP_MAX_RAD, smoothstep(s)),
      handleAngleRad: 0,
    };
  }
  if (u < swingEnd) {
    const s = smoothstep((u - gripEnd) / (swingEnd - gripEnd));
    const doorAngleRad = lerp(DOOR_GRIP_MAX_RAD, 0, s);
    const release = swingEnd >= 1 && s > 0.9;
    return {
      arm: {
        toolZUp: ovenDoorHandleZUp(doorAngleRad),
        wristYawRad: lerp(OVEN_INTO_YAW - 0.35, OVEN_INTO_YAW, s),
        wristPitchRad: 0.2,
        fingerOpeningM: release ? lerp(0.008, 0.026, (s - 0.9) / 0.1) : 0.008,
        holding: release ? "none" : "oven-handle",
      },
      doorAngleRad,
      handleAngleRad: Math.sin(s * Math.PI) * 0.3,
    };
  }
  const s = (u - swingEnd) / (1 - swingEnd);
  return {
    arm: {
      toolZUp: arcVec3(ovenDoorHandleZUp(0), HOME_PARK_ZUP, s, 0.1),
      wristYawRad: lerp(OVEN_INTO_YAW, -Math.PI / 2, smoothstep(s)),
      wristPitchRad: lerp(0.2, 0.42, smoothstep(s)),
      fingerOpeningM: lerp(0.008, 0.026, smoothstep(s)),
      holding: "none",
    },
    doorAngleRad: 0,
    handleAngleRad: 0,
  };
}

/** The arm that holds the front lip of a tray at `pos`. */
function trayArm(pos: Vec3, yaw: number, release: number): Arm {
  return {
    toolZUp: trayLipTcp(pos, yaw),
    wristYawRad: lipWristYaw(yaw),
    wristPitchRad: 0.2,
    fingerOpeningM: release > 0 ? lerp(0.006, 0.024, release) : 0.006,
    holding: release > 0.5 ? "none" : "oven-tray",
  };
}

/**
 * Deterministic thermodynamic, mass-balance, and kinematic simulation engine
 * for Tier 2 · Financier Bake · Mould Depositing & Maruzen MBCO-4ME Oven. Each
 * mould has its own 400 × 300 mm tray and its own shelf.
 */
export class FinancierBakeSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<FinancierBakeSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;
  private peakOvenTempC = 170;
  private readonly shelves: readonly FinancierOvenShelf[];
  private readonly stages: ReturnType<typeof financierBakeStages>;
  private readonly legs: ReturnType<typeof financierBakeLegs>;

  constructor(private readonly recipe: FinancierBakeRecipeConfig) {
    this.peakOvenTempC = recipe.targetOvenTempC;
    this.shelves = financierTrayShelves(recipe.mouldCount);
    this.stages = financierBakeStages(recipe.mouldCount);
    this.legs = financierBakeLegs(recipe.mouldCount);
  }

  initialSample(): FinancierBakeSample {
    return this.computeSample(0);
  }

  stepBatch(steps: number): readonly FinancierBakeSample[] {
    return this.playback.stepBatch(steps);
  }

  private sampleAt(step: number): FinancierBakeSample {
    this.stepCount = step;
    return this.computeSample(step * this.dt);
  }

  /** Where mould `index` waits on the Ohaus pan: the first to dose is on top. */
  private stackedMouldZUp(index: number): Vec3 {
    const [x, y, z] = FINANCIER_BAKE_GEOMETRY.scaleMouldZUp;
    const below = this.recipe.mouldCount - 1 - index;
    return [x, y, z + below * FINANCIER_BAKE_GEOMETRY.mouldNestM];
  }

  private cavityNozzleZUp(mould: Vec3, cavity: number): Vec3 {
    const offset = CAVITY_OFFSETS[cavity]!;
    return [mould[0] + offset[0], mould[1] + offset[1], mould[2] + 0.115];
  }

  private shelfOf(index: number): FinancierOvenShelf {
    return this.shelves[index]!;
  }

  private computeSample(t: number): FinancierBakeSample {
    const G = FINANCIER_BAKE_GEOMETRY;
    const count = this.recipe.mouldCount;
    const totalCavities = count * 8;
    const portionG = this.recipe.portionG;
    const mouldG = 8 * portionG;
    const targetDepositedG = Number((totalCavities * portionG).toFixed(1));
    const targetEvapG = Number((targetDepositedG * 0.06).toFixed(1));
    const depositorRestTcp = depositorTcp(G.depositorRestZUp);
    const check = this.recipe.check;
    const handoffPreset = handoffPresetForBakeCheck(check);

    // Each tray starts empty in its rack tier; each mould starts on the pan.
    const trays: TrayState[] = this.shelves.map((shelf, index) => ({
      shelf,
      pos: rackTrayZUp(shelf),
      yaw: RACK_YAW,
      mouldPos: this.stackedMouldZUp(index),
      fills: [0, 0, 0, 0, 0, 0, 0, 0],
    }));
    const seatMould = (tray: TrayState) => {
      tray.mouldPos = mouldOnTray(tray.pos);
      tray.fills = [1, 1, 1, 1, 1, 1, 1, 1];
    };
    const placeTray = (tray: TrayState, pos: Vec3, yaw: number) => {
      tray.pos = pos;
      tray.yaw = yaw;
      tray.mouldPos = mouldOnTray(pos);
    };

    let phase: FinancierBakePhase = "deposit-moulds";
    let stage = `Prepared ${count} nested Matsunaga 8P moulds on the Ohaus scale & preheated Maruzen MBCO-4ME`;

    let displayedG = 0;
    let panDeflectionM = 0;
    let mouldOnScale = false;
    let depositedG = targetDepositedG;
    let nozzlePosZUp: Vec3 = G.depositorRestZUp;
    let activeMouldIndex = -1;
    let activeCavityIndex = -1;
    let pouringRateGS = 0;
    let evaporatedG = 0;
    let bosseRise = 0;
    let crustBrowning = 0;
    let coreTempC = 28.0;

    const baseTargetTempC =
      check === "under-preheated"
        ? 132.0
        : check === "over-baked"
          ? 204.0
          : this.recipe.targetOvenTempC;
    let ovenState: "idle" | "running" | "ready" | "fault" = "running";
    let chamberTempC = baseTargetTempC;
    let bakeProgress = 0;
    let doorAngleRad = 0;
    let handleAngleRad = 0;
    let fanRpm = this.recipe.mode === "convection" ? 1450 : 0;
    let lampActive = true;

    let arm: Arm = {
      toolZUp: HOME_PARK_ZUP,
      wristYawRad: -Math.PI / 2,
      wristPitchRad: 0.42,
      fingerOpeningM: 0.026,
      holding: "none",
    };
    let outcome: FinancierBakeOutcome | null = null;

    const at = stageAt(this.stages, t);
    if (t <= 0.0001) {
      this.peakOvenTempC = baseTargetTempC;
      depositedG = 0;
      mouldOnScale = true;
      panDeflectionM = 0.0004 + count * 0.0002;
    } else if (at.id === "deposit-moulds") {
      // STAGE 1: for each mould, tare, dose 8 cavities, and slide the mould onto its tray in the rack.
      phase = "deposit-moulds";
      const { leg, u } = legAt(this.legs.deposit, at.elapsedS);
      const i = leg.index;
      const tray = trays[i]!;
      const panMould = this.stackedMouldZUp(i);
      const mouldInRack = mouldOnTray(tray.pos);
      const mouldEntry = ahead(mouldInRack, RACK_YAW, MOULD_ENTRY_M);
      for (let k = 0; k < i; k++) seatMould(trays[k]!);
      activeMouldIndex = i;
      const doneBefore = i * mouldG;
      const label = `mould ${i + 1} / ${count}`;
      switch (leg.kind) {
        case "grab-depositor": {
          const from =
            i === 0
              ? { tcp: HOME_PARK_ZUP, yaw: -Math.PI / 2, pitch: 0.42 }
              : {
                  tcp: mouldEdgeTcp(mouldOnTray(trays[i - 1]!.pos)),
                  yaw: RACK_INTO_YAW,
                  pitch: 0.2,
                };
          arm = {
            toolZUp: arcVec3(from.tcp, depositorRestTcp, u, 0.06),
            wristYawRad: lerp(from.yaw, -Math.PI / 2, smoothstep(u)),
            wristPitchRad: lerp(from.pitch, 0.25, smoothstep(u)),
            fingerOpeningM: lerp(0.026, 0.004, smoothstep(u)),
            holding: u > 0.85 ? "depositor" : "none",
          };
          stage = `FR10 grasping confectionery piston funnel handle · Ohaus tared under ${label}`;
          break;
        }
        case "to-first-cavity": {
          nozzlePosZUp = arcVec3(
            G.depositorRestZUp,
            this.cavityNozzleZUp(panMould, 0),
            u,
            0.09,
          );
          arm = {
            toolZUp: depositorTcp(nozzlePosZUp),
            wristYawRad: -Math.PI / 2,
            wristPitchRad: 0.25,
            fingerOpeningM: 0.004,
            holding: "depositor",
          };
          stage = `FR10 positioning piston confectionery funnel over cavity 1 of ${label} · Ohaus tared (0.0 g)`;
          break;
        }
        case "dose": {
          const rawIdx = (u * leg.seconds) / DOSE_SECONDS_PER_CAVITY;
          const cIdx = Math.min(7, Math.floor(rawIdx));
          const withinCavity = rawIdx - cIdx;
          activeCavityIndex = cIdx;
          for (let c = 0; c < 8; c++) {
            tray.fills[c] =
              c < cIdx ? 1 : c === cIdx ? clamp(withinCavity / 0.78, 0, 1) : 0;
          }
          const curr = this.cavityNozzleZUp(panMould, cIdx);
          const next = this.cavityNozzleZUp(panMould, Math.min(7, cIdx + 1));
          const moveFrac =
            withinCavity > 0.78 ? smoothstep((withinCavity - 0.78) / 0.22) : 0;
          nozzlePosZUp = lerpVec3(curr, next, moveFrac);
          arm = {
            toolZUp: depositorTcp(nozzlePosZUp),
            wristYawRad: -Math.PI / 2,
            wristPitchRad: 0.25,
            fingerOpeningM: 0.004,
            holding: "depositor",
          };
          const inMouldG = (mouldG * tray.fills.reduce((a, v) => a + v, 0)) / 8;
          displayedG = inMouldG;
          pouringRateGS =
            withinCavity <= 0.78
              ? portionG / (DOSE_SECONDS_PER_CAVITY * 0.78)
              : 0;
          stage = `Dosing ${portionG.toFixed(0)} g golden financier batter into cavity ${cIdx + 1} / 8 of ${label} (78% depth · ${(doneBefore + inMouldG).toFixed(1)} g / ${targetDepositedG.toFixed(0)} g)`;
          break;
        }
        case "park-depositor": {
          tray.fills = [1, 1, 1, 1, 1, 1, 1, 1];
          nozzlePosZUp = arcVec3(
            this.cavityNozzleZUp(panMould, 7),
            G.depositorRestZUp,
            u,
            0.08,
          );
          arm = {
            toolZUp: depositorTcp(nozzlePosZUp),
            wristYawRad: -Math.PI / 2,
            wristPitchRad: 0.25,
            fingerOpeningM:
              u > 0.88 ? lerp(0.004, 0.024, (u - 0.88) / 0.12) : 0.004,
            holding: u < 0.9 ? "depositor" : "none",
          };
          displayedG = mouldG;
          stage = `All 8 cavities of ${label} filled (${mouldG.toFixed(1)} g) · parking piston funnel`;
          break;
        }
        case "reach-mould": {
          tray.fills = [1, 1, 1, 1, 1, 1, 1, 1];
          arm = {
            toolZUp: arcVec3(depositorRestTcp, mouldEdgeTcp(panMould), u, 0.08),
            wristYawRad: lerp(-Math.PI / 2, RACK_INTO_YAW, smoothstep(u)),
            wristPitchRad: lerp(0.25, 0.2, smoothstep(u)),
            fingerOpeningM: lerp(0.024, 0.006, smoothstep(u)),
            holding: u > 0.85 ? "mould" : "none",
          };
          displayedG = mouldG;
          stage = `FR10 gripping the front edge of filled ${label} on the Ohaus scale`;
          break;
        }
        case "lift-mould":
        case "seat-mould": {
          tray.fills = [1, 1, 1, 1, 1, 1, 1, 1];
          const lifting = leg.kind === "lift-mould";
          tray.mouldPos = lifting
            ? arcVec3(panMould, mouldEntry, u, 0.06)
            : lerpVec3(mouldEntry, mouldInRack, smoothstep(u));
          const release = lifting ? 0 : clamp((u - 0.9) / 0.1, 0, 1);
          arm = {
            toolZUp: mouldEdgeTcp(tray.mouldPos),
            wristYawRad: RACK_INTO_YAW,
            wristPitchRad: 0.2,
            fingerOpeningM: release > 0 ? lerp(0.006, 0.026, release) : 0.006,
            holding: release > 0.5 ? "none" : "mould",
          };
          stage = lifting
            ? `FR10 lifting filled ${label} to tray rack tier ${tray.shelf} (Z = ${(MBCO4_SHELF_HEIGHT_M[tray.shelf] * 1000).toFixed(0)} mm)`
            : `Sliding ${label} onto its 400 × 300 mm Maruzen tray in rack tier ${tray.shelf}`;
          break;
        }
        default:
          break;
      }
      depositedG =
        doneBefore + (mouldG * tray.fills.reduce((a, v) => a + v, 0)) / 8;
      const onPan =
        leg.kind === "lift-mould" || leg.kind === "seat-mould"
          ? count - i - 1
          : count - i;
      mouldOnScale = onPan > 0;
      panDeflectionM = 0.0004 + onPan * 0.0002 + (displayedG / 600) * 0.0014;
    } else if (at.id === "load-oven") {
      // STAGE 2: open the MBCO-4ME door, carry each tray from its rack tier onto its shelf, close the door.
      phase = "load-oven";
      for (const tray of trays) seatMould(tray);
      const { leg, u } = legAt(this.legs.load, at.elapsedS);
      const j = leg.index;
      const tray = trays[j]!;
      const shelf = tray.shelf;
      for (let k = 0; k < j; k++)
        placeTray(trays[k]!, ovenTrayZUp(trays[k]!.shelf), OVEN_YAW);
      const closeStartS = sumSeconds(this.legs.load) - 2.8;
      const openSeconds = Math.min(at.elapsedS, closeStartS);
      const dropC = Math.min(30, DOOR_LOSS_C_PER_S * openSeconds);
      chamberTempC = baseTargetTempC - dropC;
      doorAngleRad = DOOR_OPEN_FULL_RAD;
      const trayLabel = `tray ${j + 1} / ${count}`;
      switch (leg.kind) {
        case "open-door": {
          const lastMould = mouldOnTray(trays[count - 1]!.pos);
          const open = openDoorArm(
            u,
            { tcp: mouldEdgeTcp(lastMould), pitch: 0.2, yaw: RACK_INTO_YAW },
            trayLipTcp(rackTrayZUp(this.shelfOf(0)), RACK_YAW),
            0.08,
            RACK_INTO_YAW,
          );
          arm = open.arm;
          doorAngleRad = open.doorAngleRad;
          handleAngleRad = open.handleAngleRad;
          if (check === "under-preheated" && at.elapsedS >= 2.6) {
            phase = "failed";
            ovenState = "fault";
            const reason = `Maruzen MBCO-4ME chamber at ${chamberTempC.toFixed(1)} °C (< 155 °C readiness gate) — tray load refused until preheat completes.`;
            stage = reason;
            outcome = { kind: "failed", reason };
          } else {
            stage = `FR10 releasing mbco4_handle & opening Maruzen MBCO-4ME door (${Math.round((doorAngleRad * 180) / Math.PI)}°)`;
          }
          break;
        }
        case "reach-tray": {
          const from = trayLipTcp(ovenTrayZUp(this.shelfOf(j - 1)), OVEN_YAW);
          arm = {
            toolZUp: arcVec3(from, trayLipTcp(tray.pos, RACK_YAW), u, 0.06),
            wristYawRad: lerp(OVEN_INTO_YAW, RACK_INTO_YAW, smoothstep(u)),
            wristPitchRad: 0.2,
            fingerOpeningM: lerp(0.024, 0.006, smoothstep(u)),
            holding: u > 0.85 ? "oven-tray" : "none",
          };
          stage = `FR10 reaching the front lip of ${trayLabel} in rack tier ${shelf}`;
          break;
        }
        case "draw-tray":
          placeTray(
            tray,
            lerpVec3(rackTrayZUp(shelf), rackEntryZUp(shelf), smoothstep(u)),
            RACK_YAW,
          );
          arm = trayArm(tray.pos, tray.yaw, 0);
          stage = `Drawing ${trayLabel} out of rack tier ${shelf}`;
          break;
        case "carry-tray":
          placeTray(
            tray,
            arcVec3(rackEntryZUp(shelf), ovenEntryZUp(shelf), u, 0.05),
            lerp(RACK_YAW, OVEN_YAW, smoothstep(u)),
          );
          arm = trayArm(tray.pos, tray.yaw, 0);
          stage = `Aligning 400 × 300 mm ${trayLabel} with Maruzen MBCO-4ME shelf ${shelf} rails (Z = ${(MBCO4_SHELF_HEIGHT_M[shelf] * 1000).toFixed(0)} mm)`;
          break;
        case "seat-tray":
          placeTray(
            tray,
            lerpVec3(ovenEntryZUp(shelf), ovenTrayZUp(shelf), smoothstep(u)),
            OVEN_YAW,
          );
          arm = trayArm(tray.pos, OVEN_YAW, clamp((u - 0.9) / 0.1, 0, 1));
          stage = `Sliding ${trayLabel} onto Maruzen MBCO-4ME shelf ${shelf} (80 mm rail pitch · one mould per tray)`;
          break;
        case "close-door": {
          for (const t2 of trays)
            placeTray(t2, ovenTrayZUp(t2.shelf), OVEN_YAW);
          const close = closeDoorArm(
            u,
            trayLipTcp(ovenTrayZUp(this.shelfOf(count - 1)), OVEN_YAW),
            OVEN_INTO_YAW,
            0.35,
            1,
          );
          arm = close.arm;
          doorAngleRad = close.doorAngleRad;
          handleAngleRad = close.handleAngleRad;
          chamberTempC = baseTargetTempC - lerp(dropC, dropC - 4, u);
          stage = `Closing Maruzen MBCO-4ME double-glazed door on ${count} ${count === 1 ? "tray" : "trays"} · starting 12–15 min bake program`;
          break;
        }
        default:
          break;
      }
    } else if (at.id === "convection-bake") {
      // STAGE 3: Convection Bake · Central Bosse Rise & Hazelnut-Gold Maillard Crust
      phase = "convection-bake";
      for (const tray of trays) {
        seatMould(tray);
        placeTray(tray, ovenTrayZUp(tray.shelf), OVEN_YAW);
      }
      const bakeU = clamp(at.progress, 0, 1);
      bakeProgress = bakeU;
      const parkFrac = clamp(at.elapsedS / 3.0, 0, 1);
      arm = {
        toolZUp: arcVec3(ovenDoorHandleZUp(0), HOME_PARK_ZUP, parkFrac, 0.1),
        wristYawRad: lerp(OVEN_INTO_YAW, -Math.PI / 2, smoothstep(parkFrac)),
        wristPitchRad: lerp(0.2, 0.42, smoothstep(parkFrac)),
        fingerOpeningM: 0.026,
        holding: "none",
      };

      const loadDoorS = sumSeconds(this.legs.load) - 2.8;
      const recoverFromC = Math.min(30, DOOR_LOSS_C_PER_S * loadDoorS) - 4;
      const recoveryU = smoothstep(clamp(bakeU / 0.35, 0, 1));
      chamberTempC = lerp(
        baseTargetTempC - recoverFromC,
        baseTargetTempC,
        recoveryU,
      );
      this.peakOvenTempC = Math.max(this.peakOvenTempC, chamberTempC);

      bosseRise = smoothstep(clamp((bakeU - 0.08) / 0.65, 0, 1));
      crustBrowning =
        check === "over-baked"
          ? clamp(smoothstep((bakeU - 0.12) / 0.72) * 1.35, 0, 1.35)
          : smoothstep(clamp((bakeU - 0.18) / 0.82, 0, 1));
      evaporatedG = targetEvapG * smoothstep(bakeU);
      coreTempC = lerp(
        28.0,
        check === "over-baked" ? 106.0 : 96.4,
        smoothstep(bakeU),
      );

      if (check === "over-baked" && bakeU >= 0.96) {
        phase = "failed";
        ovenState = "fault";
        const reason = `First inspection window rejected load at ${chamberTempC.toFixed(0)} °C — scorched financier rims and bitter Maillard crust (${(targetDepositedG - evaporatedG).toFixed(1)} g sent to reject lot).`;
        stage = reason;
        outcome = { kind: "failed", reason };
      } else if (bakeU < 0.5) {
        stage = `Maruzen MBCO-4ME ${this.recipe.mode} bake (${chamberTempC.toFixed(1)} °C) · edge setting & central bosse hump rising (${Math.round(bosseRise * 100)}%)`;
      } else {
        stage = `Maillard crust browning (${Math.round(Math.min(1, crustBrowning) * 100)}%) · ${evaporatedG.toFixed(1)} g moisture evaporated (core ${coreTempC.toFixed(1)} °C)`;
      }
    } else {
      // STAGE 4: inspection window, each tray back to its rack tier for in-mould cooling.
      bakeProgress = 1;
      evaporatedG = targetEvapG;
      bosseRise = 1.0;
      crustBrowning = 1.0;
      fanRpm = 0;
      ovenState = "ready";
      for (const tray of trays) {
        seatMould(tray);
        placeTray(tray, ovenTrayZUp(tray.shelf), OVEN_YAW);
      }
      const unloadS = sumSeconds(this.legs.unload);
      const endT = clamp(at.elapsedS, 0, unloadS);
      const { leg, u } = legAt(this.legs.unload, endT);
      const j = leg.index;
      const tray = trays[j]!;
      const shelf = tray.shelf;
      for (let k = 0; k < j; k++)
        placeTray(trays[k]!, rackTrayZUp(trays[k]!.shelf), RACK_YAW);
      const closeStartS = unloadS - 3.6;
      const trayProgress = clamp(endT / closeStartS, 0, 1);
      const isRecovery = handoffPreset !== "nominal-handoff";
      const slipMeters =
        handoffPreset === "cell-2-restage-recovery" ? 0.018 : 0.014;
      const bakedG = (targetDepositedG - targetEvapG).toFixed(1);
      phase = "unload-cool";
      doorAngleRad = DOOR_OPEN_FULL_RAD;
      coreTempC = lerp(96.4, 88.0, trayProgress);
      chamberTempC =
        baseTargetTempC -
        Math.min(30, 9 + DOOR_LOSS_C_PER_S * Math.max(0, endT - 3.0));
      const trayLabel = `tray ${j + 1} / ${count}`;
      switch (leg.kind) {
        case "open-door": {
          const open = openDoorArm(
            u,
            { tcp: HOME_PARK_ZUP, pitch: 0.42, yaw: -Math.PI / 2 },
            trayLipTcp(ovenTrayZUp(this.shelfOf(0)), OVEN_YAW),
            0.05,
            OVEN_INTO_YAW,
          );
          arm = open.arm;
          doorAngleRad = open.doorAngleRad;
          handleAngleRad = open.handleAngleRad;
          coreTempC = 96.4;
          chamberTempC = lerp(baseTargetTempC, baseTargetTempC - 9.0, u);
          stage =
            "12–15 min inspection window passed · FR10 opening Maruzen MBCO-4ME door for tray unload";
          break;
        }
        case "reach-tray": {
          const from = trayLipTcp(rackTrayZUp(this.shelfOf(j - 1)), RACK_YAW);
          arm = {
            toolZUp: arcVec3(from, trayLipTcp(tray.pos, OVEN_YAW), u, 0.06),
            wristYawRad: lerp(RACK_INTO_YAW, OVEN_INTO_YAW, smoothstep(u)),
            wristPitchRad: 0.2,
            fingerOpeningM: lerp(0.024, 0.006, smoothstep(u)),
            holding: u > 0.85 ? "oven-tray" : "none",
          };
          stage = `FR10 reaching the front lip of ${trayLabel} on Maruzen MBCO-4ME shelf ${shelf}`;
          break;
        }
        case "draw-tray":
          placeTray(
            tray,
            lerpVec3(ovenTrayZUp(shelf), ovenEntryZUp(shelf), smoothstep(u)),
            OVEN_YAW,
          );
          arm = trayArm(tray.pos, OVEN_YAW, 0);
          stage = `Extracting ${trayLabel} (${(mouldG * 0.94).toFixed(1)} g · 8 pieces) from Maruzen MBCO-4ME shelf ${shelf} · ${bakedG} g in all`;
          break;
        case "carry-tray": {
          const base = arcVec3(
            ovenEntryZUp(shelf),
            rackEntryZUp(shelf),
            u,
            0.05,
          );
          const slipping = isRecovery && j === 0;
          const slip = slipping ? slipMeters * smoothstep(u) : 0;
          placeTray(
            tray,
            [
              base[0],
              base[1] + slip,
              base[2] + (slipping ? Math.sin(u * Math.PI) * 0.018 : 0),
            ],
            lerp(OVEN_YAW, RACK_YAW, smoothstep(u)),
          );
          arm = trayArm(tray.pos, tray.yaw, 0);
          stage = slipping
            ? `Tray clamp slip detected (+${Math.round(slip * 1000)} mm lateral offset at handoff datum) · FR10 engaging closed-loop clamp recovery`
            : `Carrying ${trayLabel} to tray rack tier ${shelf}`;
          break;
        }
        case "seat-tray": {
          const residual =
            isRecovery && j === 0 ? slipMeters * (1 - smoothstep(u)) : 0;
          const p = lerpVec3(
            rackEntryZUp(shelf),
            rackTrayZUp(shelf),
            smoothstep(u),
          );
          placeTray(tray, [p[0], p[1] + residual, p[2]], RACK_YAW);
          arm = trayArm(tray.pos, RACK_YAW, clamp((u - 0.9) / 0.1, 0, 1));
          stage =
            isRecovery && j === 0
              ? handoffPreset === "cell-2-restage-recovery"
                ? "FR10 re-registering tray datum (0.0 mm) · preparing Cell 1 → Cell 2 restage failover (+60 s re-registration · 120 s hold release)"
                : "FR10 re-seating tray in its rack tier (0.0 mm residual offset · +45 s Tier 3 cell handoff buffer)"
              : `Sliding ${trayLabel} into rack tier ${shelf} for in-mould cooling`;
          break;
        }
        case "close-door": {
          for (const t2 of trays)
            placeTray(t2, rackTrayZUp(t2.shelf), RACK_YAW);
          const close = closeDoorArm(
            u,
            trayLipTcp(rackTrayZUp(this.shelfOf(count - 1)), RACK_YAW),
            RACK_INTO_YAW,
            0.28,
            0.68,
          );
          arm = close.arm;
          doorAngleRad = close.doorAngleRad;
          handleAngleRad = close.handleAngleRad;
          const dropC = Math.min(
            30,
            9 + DOOR_LOSS_C_PER_S * (closeStartS - 3.0),
          );
          coreTempC = lerp(88.0, 82.4, smoothstep(u));
          chamberTempC =
            baseTargetTempC - lerp(dropC, dropC - 6, smoothstep(u));
          ovenState = u >= 0.95 ? "idle" : "ready";
          lampActive = u < 0.95;
          const bakedFinanciersG = Number(bakedG);
          const pieceMassG = Number(
            (bakedFinanciersG / totalCavities).toFixed(1),
          );
          const handoffRecovery = buildFinancierHandoffRecovery(handoffPreset);
          if (t >= this.stages.endS - 1e-6) {
            phase = "completed";
            stage =
              handoffRecovery.preset === "nominal-handoff"
                ? `Bake & unload complete · ${bakedFinanciersG} g across ${totalCavities} golden financiers (${pieceMassG} g/pc · ${targetEvapG} g steam loss) cooling in mould`
                : `Bake & fault-recovery handoff calibrated · ${bakedFinanciersG} g (${totalCavities} pcs @ ${pieceMassG} g) · ${handoffRecovery.summary}`;
            outcome = {
              kind: "completed",
              mouldCount: count,
              cavitiesFilled: totalCavities,
              depositedBatterG: targetDepositedG,
              retainedBatterG: Number(
                (INITIAL_BATTER_POOL_G - targetDepositedG).toFixed(1),
              ),
              evaporatedWaterG: targetEvapG,
              bakedFinanciersG,
              pieceMassG,
              acceptedPieces: totalCavities,
              shelves: this.shelves,
              peakOvenTempC: Number(this.peakOvenTempC.toFixed(1)),
              finalCoreTempC: Number(coreTempC.toFixed(1)),
              handoffRecovery,
            };
          } else {
            stage =
              handoffRecovery.preset === "nominal-handoff"
                ? "Closing Maruzen MBCO-4ME door · 2–3 min in-mould cooling in the tray rack before demoulding"
                : `Closing Maruzen MBCO-4ME door · tray datum verified (${handoffRecovery.slipLateralMm} mm slip recovered · ${handoffRecovery.coolingBufferMin} min cooling buffer for Tier 3 cell handoff)`;
          }
          break;
        }
        default:
          break;
      }
    }

    return this.finish(t, phase, stage, {
      trays,
      displayedG,
      panDeflectionM,
      mouldOnScale,
      nozzlePosZUp,
      depositedG,
      activeMouldIndex,
      activeCavityIndex,
      pouringRateGS,
      evaporatedG,
      bosseRise,
      crustBrowning,
      coreTempC,
      ovenState,
      chamberTempC,
      targetTempC: baseTargetTempC,
      bakeProgress,
      doorAngleRad,
      handleAngleRad,
      fanRpm,
      lampActive,
      arm,
      outcome,
    });
  }

  private finish(
    t: number,
    phase: FinancierBakePhase,
    stage: string,
    s: Readonly<{
      trays: readonly TrayState[];
      displayedG: number;
      panDeflectionM: number;
      mouldOnScale: boolean;
      nozzlePosZUp: Vec3;
      depositedG: number;
      activeMouldIndex: number;
      activeCavityIndex: number;
      pouringRateGS: number;
      evaporatedG: number;
      bosseRise: number;
      crustBrowning: number;
      coreTempC: number;
      ovenState: FinancierBakeSample["oven"]["state"];
      chamberTempC: number;
      targetTempC: number;
      bakeProgress: number;
      doorAngleRad: number;
      handleAngleRad: number;
      fanRpm: number;
      lampActive: boolean;
      arm: Arm;
      outcome: FinancierBakeOutcome | null;
    }>,
  ): FinancierBakeSample {
    const totalCavities = this.recipe.mouldCount * 8;
    const currentMassG = Math.max(0, s.depositedG - s.evaporatedG);
    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(3)),
      phase,
      stage,
      scale: {
        displayedG: Number(s.displayedG.toFixed(1)),
        panDeflectionM: Number(s.panDeflectionM.toFixed(5)),
        tared: true,
        mouldOnScale: s.mouldOnScale,
      },
      depositor: {
        nozzlePosZUp: s.nozzlePosZUp,
        funnelBatterG: Number(
          (INITIAL_BATTER_POOL_G - s.depositedG).toFixed(1),
        ),
        activeMouldIndex: s.activeMouldIndex,
        activeCavityIndex: s.activeCavityIndex,
        pouringRateGS: Number(s.pouringRateGS.toFixed(1)),
      },
      mouldTray: {
        trays: s.trays.map((tray) => ({
          shelf: tray.shelf,
          trayPosZUp: tray.pos,
          trayYawRad: Number(tray.yaw.toFixed(4)),
          mouldPosZUp: tray.mouldPos,
          mouldYawRad: Number((tray.yaw - RACK_YAW).toFixed(4)),
          cavityFillFractions: tray.fills.map((v) => Number(v.toFixed(3))),
        })),
        mouldCount: this.recipe.mouldCount,
        cavitiesFilled: totalCavities,
        depositedG: Number(s.depositedG.toFixed(1)),
        currentMassG: Number(currentMassG.toFixed(1)),
        evaporatedG: Number(s.evaporatedG.toFixed(1)),
        bosseRise: Number(s.bosseRise.toFixed(3)),
        crustBrowning: Number(s.crustBrowning.toFixed(3)),
        coreTempC: Number(s.coreTempC.toFixed(1)),
      },
      oven: {
        mode: this.recipe.mode,
        shelves: this.shelves,
        state: s.ovenState,
        chamberTempC: Number(s.chamberTempC.toFixed(1)),
        targetTempC: s.targetTempC,
        bakeProgress: Number(s.bakeProgress.toFixed(4)),
        doorAngleRad: Number(s.doorAngleRad.toFixed(4)),
        handleAngleRad: Number(s.handleAngleRad.toFixed(4)),
        fanRpm: s.fanRpm,
        lampActive: s.lampActive,
        steamLossG: Number(s.evaporatedG.toFixed(1)),
      },
      cobot: cobotSample(
        s.arm.toolZUp,
        s.arm.wristYawRad,
        s.arm.wristPitchRad,
        0,
        s.arm.fingerOpeningM,
        s.arm.holding,
      ),
      outcome: s.outcome,
    };
  }
}
