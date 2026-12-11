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

/** The stages of the playback (Refactor 18, step 16B). */
const FINANCIER_BAKE_STAGES = recipeStages([
  ["deposit-moulds", 16],
  ["load-oven", 12],
  ["convection-bake", 20],
  ["unload-cool", 12],
]);

export type FinancierBakeMode = "convection" | "conventional";
export type FinancierMouldCount = 1 | 2 | 3;
export type FinancierRackSlot = 2 | 3 | 4;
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
          "14 mm carrier rail slip re-seated by FR10 (+45 s datum check · 120 s hold release · Batch B cell handoff gated on Batch A clearance)",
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
          "18 mm carrier clamp hold recovered via Cell 1 → Cell 2 restage failover (+60 s re-registration · 120 s hold release · secondary baker handoff)",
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
          "Nominal 0 mm carrier alignment · direct Robot cell 1 cold transfer (3 min in-mould cooling)",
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
  rackSlot: FinancierRackSlot;
  targetOvenTempC: number;
  portionG: number;
  check: FinancierBakeCheck;
}>;

export const DEFAULT_FINANCIER_BAKE_RECIPE: FinancierBakeRecipeConfig = {
  mode: "convection",
  mouldCount: 1,
  rackSlot: 3,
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
      rackSlot: FinancierRackSlot;
      peakOvenTempC: number;
      finalCoreTempC: number;
      handoffRecovery: FinancierHandoffRecovery;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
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
    nozzlePosZUp: readonly [number, number, number];
    funnelBatterG: number;
    activeCavityIndex: number;
    pouringRateGS: number;
    cavityFillFractions: readonly number[];
  }>;
  mouldTray: Readonly<{
    trayPosZUp: readonly [number, number, number];
    mouldPosZUp: readonly [number, number, number];
    trayYawRad: number;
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
    rackSlot: FinancierRackSlot;
    rackHeightM: number;
    state: "idle" | "running" | "ready" | "fault";
    chamberTempC: number;
    targetTempC: number;
    doorAngleRad: number;
    handleAngleRad: number;
    fanRpm: number;
    lampActive: boolean;
    steamLossG: number;
  }>;
  cobot: Readonly<{
    toolZUp: readonly [number, number, number];
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding: "depositor" | "mould" | "carrier-tray" | "oven-handle" | "none";
  }>;
  outcome: FinancierBakeOutcome | null;
}>;

type Vec3 = readonly [number, number, number];

/**
 * Shared Z-up workcell geometry calibrated to Ohaus Ranger 3000, Matsunaga 8P mould,
 * piston depositor, cooling wire grid, Maruzen MBCO-4ME oven, and FAIRINO FR10.
 */
export const FINANCIER_BAKE_GEOMETRY = {
  robotBaseZUp: [-0.36, 0.48, 0.0] as Vec3,
  scaleMouldZUp: [-0.58, -0.142, 0.117] as Vec3,
  depositorRestZUp: [-0.58, 0.14, 0.048] as Vec3,
  depositorHandleOffsetZUp: [0, 0.064, 0.085] as Vec3,
  mouldRearFlangeOffsetY: 0.145,
  stagingTrayZUp: [-0.16, -0.18, 0.03] as Vec3,
  /** Carrier tray rests lengthwise on the cooling grid facing the oven mouth (zero wrist wrap). */
  trayGridYawRad: Math.PI / 2,
  ovenRootYup: [0.56, 0, 0.08] as Vec3,
  /** Oven angled 75 deg inward toward the cobot & cooling grid for singularity- and collision-free loading. */
  ovenYawRad: (75 * Math.PI) / 180,
} as const;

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

export type FinancierBakeTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function financierBakeTimelineStages(): readonly FinancierBakeTimelineStage[] {
  return [
    {
      id: "deposit-moulds",
      label: "1 · Ohaus Tare & Matsunaga 8P Cavity Dosing",
      ...stageSpan(FINANCIER_BAKE_STAGES, "deposit-moulds", "deposit-moulds"),
    },
    {
      id: "load-oven",
      label: "2 · Carrier Transfer & Maruzen MBCO-5E Rack Load",
      ...stageSpan(FINANCIER_BAKE_STAGES, "load-oven", "load-oven"),
    },
    {
      id: "convection-bake",
      label: "3 · MBCO-5E Bake · Bosse Rise & Maillard Crust",
      ...stageSpan(FINANCIER_BAKE_STAGES, "convection-bake", "convection-bake"),
    },
    {
      id: "unload-cool",
      label: "4 · Inspection, Unload & In-Mould Wire Grid Cool",
      ...stageSpan(FINANCIER_BAKE_STAGES, "unload-cool", "unload-cool"),
    },
  ];
}

export const RACK_SLOT_HEIGHT_M: Readonly<Record<FinancierRackSlot, number>> = {
  2: 0.269,
  3: 0.357,
  4: 0.445,
};

/**
 * Deterministic thermodynamic, mass-balance, and kinematic simulation engine
 * for Tier 2 · Financier Bake · Mould Depositing & Maruzen MBCO-5E Oven.
 */
export class FinancierBakeSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<FinancierBakeSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;
  private peakOvenTempC = 170;

  constructor(private readonly recipe: FinancierBakeRecipeConfig) {
    this.peakOvenTempC = recipe.targetOvenTempC;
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

  private computeSample(t: number): FinancierBakeSample {
    const G = FINANCIER_BAKE_GEOMETRY;
    const rackZ = RACK_SLOT_HEIGHT_M[this.recipe.rackSlot];

    const ovenFrontEntryZUp: Vec3 = ovenLocalToWorldZUp(-0.09, rackZ, 0.5);
    const ovenSlotChamberZUp: Vec3 = ovenLocalToWorldZUp(-0.09, rackZ, 0.08);
    const doorGripMaxRad = 1.15;
    const doorOpenFullRad = (95 * Math.PI) / 180;
    const ovenIntoYaw = Math.PI / 2 - G.ovenYawRad; // +0.5236 rad: straight into angled oven mouth
    const ovenHandleClosedTcp = ovenDoorHandleZUp(0);
    const ovenHandleGripEndTcp = ovenDoorHandleZUp(doorGripMaxRad);
    const homeParkZUp: Vec3 = [-0.36, 0.06, 0.4];

    const depositorTcp = (nozzle: Vec3): Vec3 => [
      nozzle[0] + G.depositorHandleOffsetZUp[0],
      nozzle[1] + G.depositorHandleOffsetZUp[1],
      nozzle[2] + G.depositorHandleOffsetZUp[2],
    ];
    const mouldTcp = (pos: Vec3): Vec3 => [
      pos[0],
      pos[1] + G.mouldRearFlangeOffsetY,
      pos[2] + 0.005,
    ];
    /** Front-edge lip of the carrier tray (local `(0, 0.012, +0.228)` rotated by `-trayYaw`). */
    const carrierFrontTcp = (tray: Vec3, trayYaw: number): Vec3 => [
      tray[0] - 0.228 * Math.sin(trayYaw),
      tray[1] - 0.228 * Math.cos(trayYaw),
      tray[2] + 0.012,
    ];

    const totalCavities = this.recipe.mouldCount * 8;
    const portionG = this.recipe.portionG;
    const targetDepositedG = Number((totalCavities * portionG).toFixed(1));
    const initialBatterPoolG = 726.0;
    const targetEvapG = Number((targetDepositedG * 0.06).toFixed(1));

    let phase: FinancierBakePhase = "deposit-moulds";
    let stage =
      "Prepared Matsunaga 8P silicone-coated mould on Ohaus scale & preheated Maruzen MBCO-5E";

    const tared = true;
    let mouldOnScale = true;
    let displayedG = 0;
    let panDeflectionM = 0.0004;

    let nozzlePosZUp: Vec3 = G.depositorRestZUp;
    let funnelBatterG = initialBatterPoolG;
    let activeCavityIndex = -1;
    let pouringRateGS = 0;
    const cavityFillFractions: number[] = [0, 0, 0, 0, 0, 0, 0, 0];

    let trayPosZUp: Vec3 = G.stagingTrayZUp;
    let mouldPosZUp: Vec3 = G.scaleMouldZUp;
    let trayYawRad: number = G.trayGridYawRad;
    let depositedG = 0;
    let evaporatedG = 0;
    let bosseRise = 0;
    let crustBrowning = 0;
    let coreTempC = 28.0;

    const baseTargetTempC =
      this.recipe.check === "under-preheated"
        ? 132.0
        : this.recipe.check === "over-baked"
          ? 204.0
          : this.recipe.targetOvenTempC;
    let ovenState: "idle" | "running" | "ready" | "fault" = "running";
    let chamberTempC = baseTargetTempC;
    let doorAngleRad = 0;
    let handleAngleRad = 0;
    let fanRpm = this.recipe.mode === "convection" ? 1450 : 0;
    let lampActive = true;

    let toolZUp: Vec3 = homeParkZUp;
    let wristYawRad = -Math.PI / 2;
    let wristPitchRad = 0.42;
    const wristRollRad = 0;
    let fingerOpeningM = 0.026;
    let holding:
      "depositor" | "mould" | "carrier-tray" | "oven-handle" | "none" = "none";
    let outcome: FinancierBakeOutcome | null = null;

    // 8 cavity offsets relative to the 220x300 mm Matsunaga mould center (2 cols along X, 4 rows along Y)
    const cavityOffsets: readonly (readonly [number, number])[] = [
      [-0.048, -0.096],
      [0.048, -0.096],
      [-0.048, -0.032],
      [0.048, -0.032],
      [-0.048, 0.032],
      [0.048, 0.032],
      [-0.048, 0.096],
      [0.048, 0.096],
    ];

    const depositorRestTcp = depositorTcp(G.depositorRestZUp);
    const mouldOnCarrierPos: Vec3 = [
      G.stagingTrayZUp[0],
      G.stagingTrayZUp[1],
      G.stagingTrayZUp[2] + 0.004,
    ];

    const applyOpenDoorArm = (
      u: number,
      fromTcp: Vec3,
      fromPitch: number,
      toTcp: Vec3,
      toArcHeight: number,
      toYaw: number,
    ): void => {
      if (u < 0.32) {
        const s = u / 0.32;
        toolZUp = arcVec3(fromTcp, ovenHandleClosedTcp, s, 0.1);
        wristYawRad = lerp(-Math.PI / 2, ovenIntoYaw, smoothstep(s));
        wristPitchRad = lerp(fromPitch, 0.2, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.008, smoothstep(s));
        holding = s > 0.85 ? "oven-handle" : "none";
      } else if (u < 0.8) {
        const s = smoothstep((u - 0.32) / 0.48);
        handleAngleRad = Math.sin(s * Math.PI) * 0.36;
        doorAngleRad = lerp(0, doorGripMaxRad, s);
        toolZUp = ovenDoorHandleZUp(doorAngleRad);
        wristYawRad = lerp(ovenIntoYaw, ovenIntoYaw - 0.35, s);
        wristPitchRad = 0.2;
        fingerOpeningM = 0.008;
        holding = "oven-handle";
      } else {
        const s = (u - 0.8) / 0.2;
        doorAngleRad = lerp(doorGripMaxRad, doorOpenFullRad, smoothstep(s));
        toolZUp = arcVec3(ovenHandleGripEndTcp, toTcp, s, toArcHeight);
        wristYawRad = lerp(ovenIntoYaw - 0.35, toYaw, smoothstep(s));
        wristPitchRad = 0.2;
        fingerOpeningM = lerp(0.024, 0.006, smoothstep(s));
        holding = s > 0.85 ? "carrier-tray" : "none";
      }
    };

    const at = stageAt(FINANCIER_BAKE_STAGES, t);
    if (t <= 0.0001) {
      this.peakOvenTempC = baseTargetTempC;
    } else if (at.id === "deposit-moulds") {
      // STAGE 1: Ohaus Tare & Confectionery Piston Funnel Dosing across 8 cavities (0..16 s)
      phase = "deposit-moulds";
      const firstCavity: Vec3 = [
        G.scaleMouldZUp[0] + cavityOffsets[0]![0],
        G.scaleMouldZUp[1] + cavityOffsets[0]![1],
        G.scaleMouldZUp[2] + 0.115,
      ];

      if (t < 0.9) {
        // Move cleanly from park hover to depositor black handle on stand
        const s = t / 0.9;
        toolZUp = arcVec3(homeParkZUp, depositorRestTcp, s, 0.05);
        wristPitchRad = lerp(0.42, 0.25, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.004, smoothstep(s));
        holding = s > 0.85 ? "depositor" : "none";
        stage =
          "FR10 grasping confectionery piston funnel handle on stainless stand";
      } else if (t < 2.2) {
        // Lift depositor smoothly out of funnel stand ring and position over Cavity 1
        const s = (t - 0.9) / 1.3;
        nozzlePosZUp = arcVec3(G.depositorRestZUp, firstCavity, s, 0.09);
        toolZUp = depositorTcp(nozzlePosZUp);
        wristPitchRad = 0.25;
        fingerOpeningM = 0.004;
        holding = "depositor";
        stage =
          "FR10 positioning piston confectionery funnel over Matsunaga 8P Cavity 1 · Ohaus tared (0.0 g)";
      } else if (t < 12.6) {
        // Dose all 8 visual cavities sequentially over 10.4 s (1.3 s per cavity)
        const doseElapsed = t - 2.2;
        const rawIdx = doseElapsed / 1.3;
        const cIdx = Math.min(7, Math.floor(rawIdx));
        const withinCavity = rawIdx - cIdx;
        activeCavityIndex = cIdx;

        for (let i = 0; i < 8; i++) {
          if (i < cIdx) {
            cavityFillFractions[i] = 1.0;
          } else if (i === cIdx) {
            cavityFillFractions[i] = clamp(withinCavity / 0.78, 0, 1);
          } else {
            cavityFillFractions[i] = 0;
          }
        }

        const currOffset = cavityOffsets[cIdx]!;
        const nextOffset = cavityOffsets[Math.min(7, cIdx + 1)]!;
        const moveFrac =
          withinCavity > 0.78 ? smoothstep((withinCavity - 0.78) / 0.22) : 0;
        const nx = lerp(currOffset[0], nextOffset[0], moveFrac);
        const ny = lerp(currOffset[1], nextOffset[1], moveFrac);

        nozzlePosZUp = [
          G.scaleMouldZUp[0] + nx,
          G.scaleMouldZUp[1] + ny,
          G.scaleMouldZUp[2] + 0.115,
        ];
        toolZUp = depositorTcp(nozzlePosZUp);
        wristPitchRad = 0.25;
        fingerOpeningM = 0.004;
        holding = "depositor";

        const totalFillProgress =
          cavityFillFractions.reduce((acc, v) => acc + v, 0) / 8;
        depositedG = targetDepositedG * totalFillProgress;
        funnelBatterG = initialBatterPoolG - depositedG;
        displayedG = depositedG;
        panDeflectionM = 0.0004 + (depositedG / 600) * 0.0014;
        pouringRateGS =
          withinCavity <= 0.78 ? (portionG * this.recipe.mouldCount) / 1.01 : 0;

        stage = `Dosing ${portionG.toFixed(0)} g golden financier batter into Matsunaga cavity ${cIdx + 1} / 8 (78% depth · ${depositedG.toFixed(1)} g / ${targetDepositedG.toFixed(0)} g)`;
      } else {
        // 12.6..16.0 s: Return depositor funnel to stand, reach to mould flange, transfer mould onto carrier tray
        for (let i = 0; i < 8; i++) cavityFillFractions[i] = 1.0;
        depositedG = targetDepositedG;
        funnelBatterG = initialBatterPoolG - targetDepositedG;
        const sub = (t - 12.6) / 3.4;

        if (sub < 0.34) {
          const s = sub / 0.34;
          const lastCavity: Vec3 = [
            G.scaleMouldZUp[0] + cavityOffsets[7]![0],
            G.scaleMouldZUp[1] + cavityOffsets[7]![1],
            G.scaleMouldZUp[2] + 0.115,
          ];
          nozzlePosZUp = arcVec3(lastCavity, G.depositorRestZUp, s, 0.08);
          toolZUp = depositorTcp(nozzlePosZUp);
          wristPitchRad = 0.25;
          fingerOpeningM =
            s > 0.88 ? lerp(0.004, 0.024, (s - 0.88) / 0.12) : 0.004;
          holding = s < 0.9 ? "depositor" : "none";
          displayedG = targetDepositedG;
          panDeflectionM = 0.0016;
          stage = `All ${totalCavities} cavities filled (${targetDepositedG.toFixed(1)} g) · parking piston funnel`;
        } else if (sub < 0.56) {
          // Reach cleanly from funnel stand to Matsunaga mould rear flange on scale
          const s = (sub - 0.34) / 0.22;
          nozzlePosZUp = G.depositorRestZUp;
          displayedG = targetDepositedG;
          panDeflectionM = 0.0016;
          toolZUp = arcVec3(
            depositorRestTcp,
            mouldTcp(G.scaleMouldZUp),
            s,
            0.08,
          );
          wristPitchRad = lerp(0.25, 0.35, smoothstep(s));
          fingerOpeningM = lerp(0.024, 0.006, smoothstep(s));
          holding = s > 0.85 ? "mould" : "none";
          stage =
            "FR10 gripping filled Matsunaga 8P mould flange on Ohaus scale";
        } else {
          // Lift filled Matsunaga mould onto 600x400 mm Maruzen oven carrier tray
          const s = (sub - 0.56) / 0.44;
          nozzlePosZUp = G.depositorRestZUp;
          holding = s < 0.92 ? "mould" : "none";
          mouldOnScale = false;
          displayedG = 0;
          panDeflectionM = 0;
          mouldPosZUp = arcVec3(G.scaleMouldZUp, mouldOnCarrierPos, s, 0.09);
          toolZUp = mouldTcp(mouldPosZUp);
          wristPitchRad = 0.35;
          fingerOpeningM =
            s > 0.9 ? lerp(0.006, 0.026, (s - 0.9) / 0.1) : 0.006;
          stage =
            "FR10 seating filled Matsunaga 8P mould onto 600 × 400 mm Maruzen oven carrier";
        }
      }
    } else if (at.id === "load-oven") {
      // STAGE 2: Unlatch & open Maruzen MBCO-5E door, load carrier into rack slot, close door (16..28 s)
      phase = "load-oven";
      for (let i = 0; i < 8; i++) cavityFillFractions[i] = 1.0;
      depositedG = targetDepositedG;
      funnelBatterG = initialBatterPoolG - targetDepositedG;
      mouldOnScale = false;
      displayedG = 0;
      panDeflectionM = 0;

      const loadT = at.elapsedS;
      const trayGridFrontTcp = carrierFrontTcp(
        G.stagingTrayZUp,
        G.trayGridYawRad,
      );
      const trayGridGripYaw = Math.PI / 2 - G.trayGridYawRad;
      const trayOvenFrontTcp = carrierFrontTcp(
        ovenSlotChamberZUp,
        G.ovenYawRad,
      );

      if (loadT < 3.6) {
        // 16..19.6 s: Reach to angled oven handle, unlatch & swing door open cleanly (zero cabinet clip!)
        const u = loadT / 3.6;
        trayPosZUp = G.stagingTrayZUp;
        mouldPosZUp = mouldOnCarrierPos;
        applyOpenDoorArm(
          u,
          mouldTcp(mouldOnCarrierPos),
          0.35,
          trayGridFrontTcp,
          0.08,
          trayGridGripYaw,
        );
        chamberTempC = lerp(baseTargetTempC, baseTargetTempC - 8.0, u);

        if (this.recipe.check === "under-preheated" && loadT >= 2.6) {
          phase = "failed";
          ovenState = "fault";
          const reason = `Maruzen MBCO-5E chamber at ${chamberTempC.toFixed(1)} °C (< 155 °C readiness gate) — carrier load refused until preheat completes.`;
          stage = reason;
          outcome = { kind: "failed", reason };
        } else {
          stage = `FR10 releasing mbco_handle & opening Maruzen MBCO-5E door (${Math.round((doorAngleRad * 180) / Math.PI)}°)`;
        }
      } else if (loadT < 9.2) {
        // 19.6..25.2 s: Lift 600x400 mm carrier tray, align with oven mouth, slide straight onto rack rails
        doorAngleRad = doorOpenFullRad;
        handleAngleRad = 0;
        holding = "carrier-tray";
        fingerOpeningM = 0.006;
        const slideT = (loadT - 3.6) / 5.6;
        if (slideT < 0.48) {
          const s = slideT / 0.48;
          trayPosZUp = arcVec3(G.stagingTrayZUp, ovenFrontEntryZUp, s, 0.05);
          trayYawRad = lerp(G.trayGridYawRad, G.ovenYawRad, smoothstep(s));
          stage = `Aligning 600 × 400 mm carrier with Maruzen MBCO-5E Slot ${this.recipe.rackSlot} rails (Z = ${(rackZ * 1000).toFixed(0)} mm)`;
        } else {
          const s = smoothstep((slideT - 0.48) / 0.52);
          trayPosZUp = lerpVec3(ovenFrontEntryZUp, ovenSlotChamberZUp, s);
          trayYawRad = G.ovenYawRad;
          stage = `Sliding Matsunaga 8P carrier into Maruzen MBCO-5E Slot ${this.recipe.rackSlot} (414 mm upright gap · 7 mm side clearance)`;
        }
        mouldPosZUp = [trayPosZUp[0], trayPosZUp[1], trayPosZUp[2] + 0.004];
        toolZUp = carrierFrontTcp(trayPosZUp, trayYawRad);
        wristYawRad = Math.PI / 2 - trayYawRad;
        wristPitchRad = 0.2;
        chamberTempC = lerp(
          baseTargetTempC - 8.0,
          baseTargetTempC - 14.0,
          slideT,
        );
      } else {
        // 25.2..28.0 s: Retract cleanly from tray front lip to oven handle and swing door closed
        const u = (loadT - 9.2) / 2.8;
        trayPosZUp = ovenSlotChamberZUp;
        trayYawRad = G.ovenYawRad;
        mouldPosZUp = [
          ovenSlotChamberZUp[0],
          ovenSlotChamberZUp[1],
          ovenSlotChamberZUp[2] + 0.004,
        ];
        if (u < 0.35) {
          const s = u / 0.35;
          doorAngleRad = lerp(doorOpenFullRad, doorGripMaxRad, smoothstep(s));
          toolZUp = arcVec3(trayOvenFrontTcp, ovenHandleGripEndTcp, s, 0.05);
          wristYawRad = lerp(ovenIntoYaw, ovenIntoYaw - 0.35, smoothstep(s));
          wristPitchRad = 0.2;
          fingerOpeningM = lerp(0.024, 0.008, smoothstep(s));
          holding = s > 0.85 ? "oven-handle" : "none";
        } else {
          const s = smoothstep((u - 0.35) / 0.65);
          doorAngleRad = lerp(doorGripMaxRad, 0, s);
          handleAngleRad = Math.sin(s * Math.PI) * 0.32;
          toolZUp = ovenDoorHandleZUp(doorAngleRad);
          wristYawRad = lerp(ovenIntoYaw - 0.35, ovenIntoYaw, s);
          wristPitchRad = 0.2;
          fingerOpeningM =
            s > 0.9 ? lerp(0.008, 0.026, (s - 0.9) / 0.1) : 0.008;
          holding = s < 0.9 ? "oven-handle" : "none";
        }
        chamberTempC = lerp(baseTargetTempC - 14.0, baseTargetTempC - 10.0, u);
        stage =
          "Closing Maruzen MBCO-5E double-glazed door · starting 12–15 min bake program";
      }
    } else if (at.id === "convection-bake") {
      // STAGE 3: Convection Bake · Central Bosse Rise & Hazelnut-Gold Maillard Crust (28..48 s)
      phase = "convection-bake";
      for (let i = 0; i < 8; i++) cavityFillFractions[i] = 1.0;
      depositedG = targetDepositedG;
      funnelBatterG = initialBatterPoolG - targetDepositedG;
      mouldOnScale = false;
      displayedG = 0;
      panDeflectionM = 0;
      trayPosZUp = ovenSlotChamberZUp;
      trayYawRad = G.ovenYawRad;
      mouldPosZUp = [
        ovenSlotChamberZUp[0],
        ovenSlotChamberZUp[1],
        ovenSlotChamberZUp[2] + 0.004,
      ];
      doorAngleRad = 0;
      handleAngleRad = 0;
      holding = "none";

      const bakeU = clamp(at.progress, 0, 1);
      const parkFrac = clamp(at.elapsedS / 3.0, 0, 1);
      toolZUp = arcVec3(ovenHandleClosedTcp, homeParkZUp, parkFrac, 0.1);
      wristYawRad = lerp(ovenIntoYaw, -Math.PI / 2, smoothstep(parkFrac));
      wristPitchRad = lerp(0.2, 0.42, smoothstep(parkFrac));
      fingerOpeningM = 0.026;

      const recoveryU = smoothstep(clamp(bakeU / 0.35, 0, 1));
      chamberTempC = lerp(baseTargetTempC - 10.0, baseTargetTempC, recoveryU);
      this.peakOvenTempC = Math.max(this.peakOvenTempC, chamberTempC);

      bosseRise = smoothstep(clamp((bakeU - 0.08) / 0.65, 0, 1));
      crustBrowning =
        this.recipe.check === "over-baked"
          ? clamp(smoothstep((bakeU - 0.12) / 0.72) * 1.35, 0, 1.35)
          : smoothstep(clamp((bakeU - 0.18) / 0.82, 0, 1));
      evaporatedG = targetEvapG * smoothstep(bakeU);
      coreTempC = lerp(
        28.0,
        this.recipe.check === "over-baked" ? 106.0 : 96.4,
        smoothstep(bakeU),
      );

      if (this.recipe.check === "over-baked" && t >= 47.2) {
        phase = "failed";
        ovenState = "fault";
        const reason = `First inspection window rejected load at ${chamberTempC.toFixed(0)} °C — scorched financier rims and bitter Maillard crust (${(targetDepositedG - evaporatedG).toFixed(1)} g sent to reject lot).`;
        stage = reason;
        outcome = { kind: "failed", reason };
      } else if (bakeU < 0.5) {
        stage = `Maruzen MBCO-5E ${this.recipe.mode} bake (${chamberTempC.toFixed(1)} °C) · edge setting & central bosse hump rising (${Math.round(bosseRise * 100)}%)`;
      } else {
        stage = `Maillard crust browning (${Math.round(Math.min(1, crustBrowning) * 100)}%) · ${evaporatedG.toFixed(1)} g moisture evaporated (core ${coreTempC.toFixed(1)} °C)`;
      }
    } else {
      // STAGE 4: First Inspection Window, Unload Carrier to Wire Cooling Grid & Complete (48..60 s)
      const endT = clamp(at.elapsedS, 0, at.seconds);
      for (let i = 0; i < 8; i++) cavityFillFractions[i] = 1.0;
      depositedG = targetDepositedG;
      funnelBatterG = initialBatterPoolG - targetDepositedG;
      mouldOnScale = false;
      displayedG = 0;
      panDeflectionM = 0;
      evaporatedG = targetEvapG;
      bosseRise = 1.0;
      crustBrowning = 1.0;
      fanRpm = 0;
      ovenState = "ready";

      const trayGridFrontTcp = carrierFrontTcp(
        G.stagingTrayZUp,
        G.trayGridYawRad,
      );
      const trayGridGripYaw = Math.PI / 2 - G.trayGridYawRad;
      const trayOvenFrontTcp = carrierFrontTcp(
        ovenSlotChamberZUp,
        G.ovenYawRad,
      );

      if (endT < 3.0) {
        // Open Maruzen MBCO-5E door for inspection & extraction
        phase = "unload-cool";
        const u = endT / 3.0;
        trayPosZUp = ovenSlotChamberZUp;
        trayYawRad = G.ovenYawRad;
        mouldPosZUp = [
          ovenSlotChamberZUp[0],
          ovenSlotChamberZUp[1],
          ovenSlotChamberZUp[2] + 0.004,
        ];
        applyOpenDoorArm(
          u,
          homeParkZUp,
          0.42,
          trayOvenFrontTcp,
          0.05,
          ovenIntoYaw,
        );
        coreTempC = 96.4;
        chamberTempC = lerp(baseTargetTempC, baseTargetTempC - 9.0, u);
        stage =
          "12–15 min inspection window passed · FR10 opening Maruzen MBCO-5E door for carrier unload";
      } else if (endT < 8.4) {
        // Slide carrier out of Slot and set onto wire cooling grid
        phase = "unload-cool";
        doorAngleRad = doorOpenFullRad;
        handleAngleRad = 0;
        holding = "carrier-tray";
        fingerOpeningM = 0.006;
        const u = smoothstep((endT - 3.0) / 5.4);
        const handoffPreset = handoffPresetForBakeCheck(this.recipe.check);
        const isRecoveryPreset = handoffPreset !== "nominal-handoff";
        const slipMeters =
          handoffPreset === "cell-2-restage-recovery" ? 0.018 : 0.014;
        if (u < 0.5) {
          const s = smoothstep(u / 0.5);
          trayPosZUp = lerpVec3(ovenSlotChamberZUp, ovenFrontEntryZUp, s);
          trayYawRad = G.ovenYawRad;
          stage = `Extracting ${(targetDepositedG - targetEvapG).toFixed(1)} g baked financiers (${totalCavities} pieces @ 23.5 g) from Maruzen MBCO-5E Slot ${this.recipe.rackSlot}`;
        } else if (isRecoveryPreset && u < 0.78) {
          const s = smoothstep((u - 0.5) / 0.28);
          const base = lerpVec3(ovenFrontEntryZUp, G.stagingTrayZUp, s);
          const slipY = Math.sin(s * Math.PI) * slipMeters;
          trayPosZUp = [base[0], base[1] + slipY, base[2] + 0.018];
          trayYawRad = lerp(G.ovenYawRad, G.trayGridYawRad, s);
          stage = `Carrier rail slip detected (+${Math.round(slipMeters * 1000)} mm lateral offset at handoff datum) · FR10 engaging closed-loop clamp recovery`;
        } else if (isRecoveryPreset) {
          const s = smoothstep((u - 0.78) / 0.22);
          trayPosZUp = [
            G.stagingTrayZUp[0],
            G.stagingTrayZUp[1] + slipMeters * (1 - s),
            G.stagingTrayZUp[2] + (1 - s) * 0.014,
          ];
          trayYawRad = G.trayGridYawRad;
          stage =
            handoffPreset === "cell-2-restage-recovery"
              ? "FR10 re-registering 600 × 400 mm carrier datum (0.0 mm) · preparing Cell 1 → Cell 2 restage failover (+60 s re-registration · 120 s hold release)"
              : "FR10 re-seating 600 × 400 mm carrier on wire cooling grid datum (0.0 mm residual offset · +45 s Tier 3 cell handoff buffer)";
        } else {
          const s = (u - 0.5) / 0.5;
          trayPosZUp = arcVec3(ovenFrontEntryZUp, G.stagingTrayZUp, s, 0.05);
          trayYawRad = lerp(G.ovenYawRad, G.trayGridYawRad, smoothstep(s));
          stage = `Extracting ${(targetDepositedG - targetEvapG).toFixed(1)} g baked financiers (${totalCavities} pieces @ 23.5 g) to wire cooling grid`;
        }
        mouldPosZUp = [trayPosZUp[0], trayPosZUp[1], trayPosZUp[2] + 0.004];
        toolZUp = carrierFrontTcp(trayPosZUp, trayYawRad);
        wristYawRad = Math.PI / 2 - trayYawRad;
        wristPitchRad = 0.2;
        coreTempC = lerp(96.4, 88.0, u);
        chamberTempC = baseTargetTempC - 12.0;
      } else {
        // Close oven door and park arm cleanly
        const u = (endT - 8.4) / 3.6;
        trayPosZUp = G.stagingTrayZUp;
        trayYawRad = G.trayGridYawRad;
        mouldPosZUp = mouldOnCarrierPos;
        if (u < 0.28) {
          const s = u / 0.28;
          doorAngleRad = lerp(doorOpenFullRad, doorGripMaxRad, smoothstep(s));
          toolZUp = arcVec3(trayGridFrontTcp, ovenHandleGripEndTcp, s, 0.08);
          wristYawRad = lerp(
            trayGridGripYaw,
            ovenIntoYaw - 0.35,
            smoothstep(s),
          );
          wristPitchRad = 0.2;
          fingerOpeningM = lerp(0.024, 0.008, smoothstep(s));
          holding = s > 0.85 ? "oven-handle" : "none";
        } else if (u < 0.68) {
          const s = smoothstep((u - 0.28) / 0.4);
          doorAngleRad = lerp(doorGripMaxRad, 0, s);
          handleAngleRad = Math.sin(s * Math.PI) * 0.28;
          toolZUp = ovenDoorHandleZUp(doorAngleRad);
          wristYawRad = lerp(ovenIntoYaw - 0.35, ovenIntoYaw, s);
          wristPitchRad = 0.2;
          fingerOpeningM = 0.008;
          holding = "oven-handle";
        } else {
          const s = (u - 0.68) / 0.32;
          doorAngleRad = 0;
          toolZUp = arcVec3(ovenHandleClosedTcp, homeParkZUp, s, 0.1);
          wristYawRad = lerp(ovenIntoYaw, -Math.PI / 2, smoothstep(s));
          wristPitchRad = lerp(0.2, 0.42, smoothstep(s));
          fingerOpeningM = lerp(0.008, 0.026, smoothstep(s));
          holding = "none";
        }
        coreTempC = lerp(88.0, 82.4, smoothstep(u));
        chamberTempC = lerp(
          baseTargetTempC - 12.0,
          baseTargetTempC - 6.0,
          smoothstep(u),
        );
        ovenState = u >= 0.95 ? "idle" : "ready";
        lampActive = u < 0.95;

        const bakedFinanciersG = Number(
          (targetDepositedG - targetEvapG).toFixed(1),
        );
        const pieceMassG = Number(
          (bakedFinanciersG / totalCavities).toFixed(1),
        );
        const handoffRecovery = buildFinancierHandoffRecovery(
          handoffPresetForBakeCheck(this.recipe.check),
        );

        if (t >= FINANCIER_BAKE_STAGES.endS - 1e-6) {
          phase = "completed";
          stage =
            handoffRecovery.preset === "nominal-handoff"
              ? `Bake & unload complete · ${bakedFinanciersG} g across ${totalCavities} golden financiers (${pieceMassG} g/pc · ${targetEvapG} g steam loss) cooling in mould`
              : `Bake & fault-recovery handoff calibrated · ${bakedFinanciersG} g (${totalCavities} pcs @ ${pieceMassG} g) · ${handoffRecovery.summary}`;
          outcome = {
            kind: "completed",
            mouldCount: this.recipe.mouldCount,
            cavitiesFilled: totalCavities,
            depositedBatterG: targetDepositedG,
            retainedBatterG: Number(
              (initialBatterPoolG - targetDepositedG).toFixed(1),
            ),
            evaporatedWaterG: targetEvapG,
            bakedFinanciersG,
            pieceMassG,
            acceptedPieces: totalCavities,
            rackSlot: this.recipe.rackSlot,
            peakOvenTempC: Number(this.peakOvenTempC.toFixed(1)),
            finalCoreTempC: Number(coreTempC.toFixed(1)),
            handoffRecovery,
          };
        } else {
          phase = "unload-cool";
          stage =
            handoffRecovery.preset === "nominal-handoff"
              ? "Closing Maruzen MBCO-5E door · 2–3 min in-mould cooling on wire grid before demoulding"
              : `Closing Maruzen MBCO-5E door · carrier datum verified (${handoffRecovery.slipLateralMm} mm slip recovered · ${handoffRecovery.coolingBufferMin} min cooling buffer for Tier 3 cell handoff)`;
        }
      }
    }

    const currentMassG = Math.max(0, depositedG - evaporatedG);

    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(3)),
      phase,
      stage,
      scale: {
        displayedG: Number(displayedG.toFixed(1)),
        panDeflectionM: Number(panDeflectionM.toFixed(5)),
        tared,
        mouldOnScale,
      },
      depositor: {
        nozzlePosZUp,
        funnelBatterG: Number(funnelBatterG.toFixed(1)),
        activeCavityIndex,
        pouringRateGS: Number(pouringRateGS.toFixed(1)),
        cavityFillFractions: cavityFillFractions.map((v) =>
          Number(v.toFixed(3)),
        ),
      },
      mouldTray: {
        trayPosZUp,
        mouldPosZUp,
        trayYawRad: Number(trayYawRad.toFixed(4)),
        mouldCount: this.recipe.mouldCount,
        cavitiesFilled: totalCavities,
        depositedG: Number(depositedG.toFixed(1)),
        currentMassG: Number(currentMassG.toFixed(1)),
        evaporatedG: Number(evaporatedG.toFixed(1)),
        bosseRise: Number(bosseRise.toFixed(3)),
        crustBrowning: Number(crustBrowning.toFixed(3)),
        coreTempC: Number(coreTempC.toFixed(1)),
      },
      oven: {
        mode: this.recipe.mode,
        rackSlot: this.recipe.rackSlot,
        rackHeightM: rackZ,
        state: ovenState,
        chamberTempC: Number(chamberTempC.toFixed(1)),
        targetTempC: baseTargetTempC,
        doorAngleRad: Number(doorAngleRad.toFixed(4)),
        handleAngleRad: Number(handleAngleRad.toFixed(4)),
        fanRpm,
        lampActive,
        steamLossG: Number(evaporatedG.toFixed(1)),
      },
      cobot: cobotSample(
        toolZUp,
        wristYawRad,
        wristPitchRad,
        wristRollRad,
        fingerOpeningM,
        holding,
      ),
      outcome,
    };
  }
}
