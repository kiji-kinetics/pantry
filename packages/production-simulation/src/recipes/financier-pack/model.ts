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
const FINANCIER_PACK_STAGES = recipeStages([
  ["cool-demould", 14],
  ["crumb-check", 12],
  ["pack-giftbox", 18],
  ["seal-release", 12],
]);

export type FinancierPackLoadPreset = "single-load-8" | "two-accepted-16";
export type FinancierBoxStyle = "patisserie-8" | "atelier-15";
export type FinancierPackCheck = "none" | "warm-demould" | "underweight-box";

export type FinancierPackPhase =
  | "cool-demould"
  | "crumb-check"
  | "pack-giftbox"
  | "seal-release"
  | "completed"
  | "failed";

export type FinancierPackRecipeConfig = Readonly<{
  loadPreset: FinancierPackLoadPreset;
  boxStyle: FinancierBoxStyle;
  coolingMinutes: number;
  crumbSamplePieces: 0 | 1;
  check: FinancierPackCheck;
}>;

export const DEFAULT_FINANCIER_PACK_RECIPE: FinancierPackRecipeConfig = {
  loadPreset: "two-accepted-16",
  boxStyle: "atelier-15",
  coolingMinutes: 10,
  crumbSamplePieces: 1,
  check: "none",
};

export type FinancierPackOutcome =
  | Readonly<{
      kind: "completed";
      bakedPiecesIn: number;
      rejectedBakePieces: number;
      demouldedPieces: number;
      crumbSamplePieces: number;
      crumbSampleG: number;
      packedPieces: number;
      packedNetMassG: number;
      pieceMassG: number;
      mouldsReleasedToWash: number;
      finalCoreTempC: number;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
    }>;

export type FinancierPackSample = Readonly<{
  step: number;
  timeS: number;
  phase: FinancierPackPhase;
  stage: string;
  scale: Readonly<{
    displayedG: number;
    panDeflectionM: number;
    tared: boolean;
    itemOnScale: "none" | "crumb-sample" | "gift-box";
  }>;
  coolingGrid: Readonly<{
    mouldPosZUp: readonly [number, number, number];
    mouldRollRad: number;
    mouldDemoulded: boolean;
    mouldInWashTray: boolean;
    gridPiecesRemaining: number;
    coreTempC: number;
  }>;
  crumbCheck: Readonly<{
    sampled: boolean;
    sampleCutOpen: boolean;
    sampleMassG: number;
    samplePosZUp: readonly [number, number, number];
  }>;
  giftBox: Readonly<{
    boxStyle: FinancierBoxStyle;
    targetCapacity: number;
    packedCount: number;
    packedNetG: number;
    activePiecePosZUp: readonly [number, number, number] | null;
    lidPosZUp: readonly [number, number, number];
    lidClosedProgress: number;
    ribbonProgress: number;
    released: boolean;
  }>;
  cobot: Readonly<{
    toolZUp: readonly [number, number, number];
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding:
      | "mould"
      | "crumb-piece"
      | "financier-piece"
      | "box-lid"
      | "ribbon"
      | "none";
  }>;
  outcome: FinancierPackOutcome | null;
}>;

type Vec3 = readonly [number, number, number];

/**
 * Shared Z-up patisserie packing bench geometry calibrated to the Ohaus Ranger 3000
 * weighing pan, Matsunaga 8P mould, wire cooling grid, and FAIRINO FR10 cobot.
 */
export const FINANCIER_PACK_GEOMETRY = {
  robotBaseZUp: [-0.04, 0.5, 0.0] as Vec3,
  gridCenterXY: [-0.46, -0.14] as readonly [number, number],
  gridMouldRestZUp: [-0.46, -0.14, 0.029] as Vec3,
  gridIngotBaseZ: 0.026,
  mouldRearFlangeOffsetY: 0.125,
  washTrayZUp: [-0.52, 0.22, 0.042] as Vec3,
  crumbPlateZUp: [-0.06, -0.22, 0.014] as Vec3,
  scaleRootXY: [0.36, -0.14] as readonly [number, number],
  scalePanZUp: [0.36, -0.102, 0.117] as Vec3,
  lidRestZUp: [0.36, 0.16, 0.006] as Vec3,
  lidSeatedZUp: [0.36, -0.102, 0.147] as Vec3,
  ingotGripCenterZOffset: 0.008,
} as const;

/** Exact Z-up resting position of visual cooling-grid financier slot `idx` (0..7). */
function gridSlotZUp(idx: number): Vec3 {
  const row = Math.floor(idx / 2);
  const col = idx % 2;
  const cx = col === 0 ? -0.048 : 0.048;
  const czYup = -0.084 + row * 0.056;
  return [
    FINANCIER_PACK_GEOMETRY.gridCenterXY[0] + cx,
    FINANCIER_PACK_GEOMETRY.gridCenterXY[1] - czYup,
    FINANCIER_PACK_GEOMETRY.gridIngotBaseZ,
  ];
}

/** Exact Z-up destination of visual gift-box financier slot `idx` (0..7). */
function boxSlotZUp(idx: number): Vec3 {
  const row = Math.floor(idx / 4);
  const col = idx % 4;
  const cx = -0.069 + col * 0.046;
  const czYup = row === 0 ? -0.032 : 0.032;
  return [
    FINANCIER_PACK_GEOMETRY.scalePanZUp[0] + cx,
    FINANCIER_PACK_GEOMETRY.scalePanZUp[1] - czYup,
    FINANCIER_PACK_GEOMETRY.scalePanZUp[2] + 0.008,
  ];
}

export type FinancierPackTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function financierPackTimelineStages(): readonly FinancierPackTimelineStage[] {
  return [
    {
      id: "cool-demould",
      label: "1 · Wire-Grid Cool & Matsunaga 8P Demould",
      ...stageSpan(FINANCIER_PACK_STAGES, "cool-demould", "cool-demould"),
    },
    {
      id: "crumb-check",
      label: "2 · 10-Min Crumb Check & Ohaus Check-Weigh",
      ...stageSpan(FINANCIER_PACK_STAGES, "crumb-check", "crumb-check"),
    },
    {
      id: "pack-giftbox",
      label: "3 · Patisserie Gift-Box Array & Net Weigh",
      ...stageSpan(FINANCIER_PACK_STAGES, "pack-giftbox", "pack-giftbox"),
    },
    {
      id: "seal-release",
      label: "4 · Lid Closure, Gold Satin Ribbon & Release",
      ...stageSpan(FINANCIER_PACK_STAGES, "seal-release", "seal-release"),
    },
  ];
}

/**
 * Deterministic thermodynamic, mass-balance, and kinematic simulation engine
 * for Tier 2 · Financier Cooling, Demoulding & Gift-Box Packing.
 */
export class FinancierPackSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<FinancierPackSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;

  constructor(private readonly recipe: FinancierPackRecipeConfig) {}

  initialSample(): FinancierPackSample {
    return this.computeSample(0);
  }

  stepBatch(steps: number): readonly FinancierPackSample[] {
    return this.playback.stepBatch(steps);
  }

  private sampleAt(step: number): FinancierPackSample {
    this.stepCount = step;
    return this.computeSample(step * this.dt);
  }

  private computeSample(t: number): FinancierPackSample {
    const G = FINANCIER_PACK_GEOMETRY;
    const homeParkZUp: Vec3 = [-0.04, 0.1, 0.4];
    const mouldGripTcp = (mouldPos: Vec3): Vec3 => [
      mouldPos[0],
      mouldPos[1] + G.mouldRearFlangeOffsetY,
      mouldPos[2],
    ];
    const ingotTcp = (pos: Vec3): Vec3 => [
      pos[0],
      pos[1],
      pos[2] + G.ingotGripCenterZOffset,
    ];

    const pieceMassG = 23.5;
    const isTwoLoad = this.recipe.loadPreset === "two-accepted-16";
    const bakedPiecesIn = isTwoLoad ? 24 : 8;
    const rejectedBakePieces = isTwoLoad ? 8 : 0;
    const demouldedPieces = isTwoLoad ? 16 : 8;
    const crumbSamplePieces = this.recipe.crumbSamplePieces;
    const crumbSampleG = Number((crumbSamplePieces * pieceMassG).toFixed(1));
    const targetPackedPieces = demouldedPieces - crumbSamplePieces;
    const targetPackedNetG = Number(
      (targetPackedPieces * pieceMassG).toFixed(1),
    );
    const mouldsReleasedToWash = isTwoLoad ? 2 : 1;

    let phase: FinancierPackPhase = "cool-demould";
    let stage =
      "Baked Matsunaga 8P financier load staged on wire cooling grid · Ohaus Ranger 3000 tared";

    let displayedG = 0;
    let panDeflectionM = 0;
    let tared = true;
    let itemOnScale: "none" | "crumb-sample" | "gift-box" = "none";

    let mouldPosZUp: Vec3 = G.gridMouldRestZUp;
    let mouldRollRad = 0;
    let mouldDemoulded = false;
    let mouldInWashTray = false;
    let gridPiecesRemaining = demouldedPieces;
    let coreTempC = 82.4;

    let sampled = false;
    let sampleCutOpen = false;
    let sampleMassG = 0;
    let samplePosZUp: Vec3 = gridSlotZUp(7);

    let packedCount = 0;
    let packedNetG = 0;
    let activePiecePosZUp: Vec3 | null = null;
    let lidPosZUp: Vec3 = G.lidRestZUp;
    let lidClosedProgress = 0;
    let ribbonProgress = 0;
    let released = false;

    let toolZUp: Vec3 = homeParkZUp;
    const wristYawRad = -Math.PI / 2;
    let wristPitchRad = 0.55;
    let wristRollRad = 0;
    let fingerOpeningM = 0.028;
    let holding:
      | "mould"
      | "crumb-piece"
      | "financier-piece"
      | "box-lid"
      | "ribbon"
      | "none" = "none";
    let outcome: FinancierPackOutcome | null = null;

    const at = stageAt(FINANCIER_PACK_STAGES, t);
    if (t <= 0.0001) {
      // Initial review state at t = 0
    } else if (at.id === "cool-demould") {
      // STAGE 1: 2–3 Min In-Mould Cooling, Invert Demould onto Wire Grid & Release Mould to Manual Wash (0..14 s)
      phase = "cool-demould";
      const uStage = at.progress;
      coreTempC =
        this.recipe.check === "warm-demould"
          ? lerp(82.4, 71.0, uStage)
          : lerp(82.4, 42.0, smoothstep(uStage));

      const restGripTcp = mouldGripTcp(G.gridMouldRestZUp);
      const invertedHighPos: Vec3 = [
        G.gridMouldRestZUp[0],
        G.gridMouldRestZUp[1],
        G.gridMouldRestZUp[2] + 0.155,
      ];

      if (t < 3.6) {
        // Approach Matsunaga 8P rear flange cleanly
        const u = smoothstep(t / 3.6);
        toolZUp = arcVec3(homeParkZUp, restGripTcp, t / 3.6, 0.08);
        wristPitchRad = lerp(0.55, 0.24, u);
        fingerOpeningM = lerp(0.028, 0.006, u);
        holding = u > 0.85 ? "mould" : "none";
        stage = `2–3 min in-mould cooling on wire grid (core ${coreTempC.toFixed(1)} °C) · FR10 gripping Matsunaga 8P flange`;
      } else if (t < 9.4) {
        // Lift mould to clearance height, smoothly roll 180 deg (-pi) to demould financiers, hold clear
        const u = (t - 3.6) / 5.8;
        holding = "mould";
        fingerOpeningM = 0.006;
        if (u < 0.28) {
          const s = smoothstep(u / 0.28);
          mouldPosZUp = lerpVec3(G.gridMouldRestZUp, invertedHighPos, s);
          mouldRollRad = 0;
        } else if (u < 0.82) {
          const s = smoothstep((u - 0.28) / 0.54);
          mouldPosZUp = invertedHighPos;
          mouldRollRad = -s * Math.PI;
          mouldDemoulded = s >= 0.55;
        } else {
          mouldPosZUp = invertedHighPos;
          mouldRollRad = -Math.PI;
          mouldDemoulded = true;
        }
        toolZUp = mouldGripTcp(mouldPosZUp);
        wristPitchRad = 0.24;
        wristRollRad = mouldRollRad;

        if (this.recipe.check === "warm-demould" && u >= 0.65) {
          phase = "failed";
          const reason = `Warm demoulding attempted at ${coreTempC.toFixed(1)} °C (> 55 °C release limit) — fragile bosse crowns tore before structure set.`;
          stage = reason;
          outcome = { kind: "failed", reason };
        } else {
          stage = `FR10 inverting silicone-coated Matsunaga 8P mould (${Math.round((Math.abs(mouldRollRad) * 180) / Math.PI)}°) · releasing ${demouldedPieces} golden financiers (${(demouldedPieces * pieceMassG).toFixed(1)} g)`;
        }
      } else {
        // Unroll empty mould back upright and set cleanly into manual-care wash tray
        const u = (t - 9.4) / 4.6;
        mouldDemoulded = true;
        if (u < 0.42) {
          const s = smoothstep(u / 0.42);
          mouldRollRad = lerp(-Math.PI, 0, s);
          mouldPosZUp = lerpVec3(
            invertedHighPos,
            [G.washTrayZUp[0], G.washTrayZUp[1], invertedHighPos[2]],
            s,
          );
          holding = "mould";
          fingerOpeningM = 0.006;
        } else if (u < 0.84) {
          const s = smoothstep((u - 0.42) / 0.42);
          mouldRollRad = 0;
          mouldPosZUp = lerpVec3(
            [G.washTrayZUp[0], G.washTrayZUp[1], invertedHighPos[2]],
            G.washTrayZUp,
            s,
          );
          holding = "mould";
          fingerOpeningM = 0.006;
        } else {
          const s = smoothstep((u - 0.84) / 0.16);
          mouldRollRad = 0;
          mouldPosZUp = G.washTrayZUp;
          mouldInWashTray = true;
          holding = "none";
          fingerOpeningM = lerp(0.006, 0.026, s);
        }
        mouldInWashTray = u >= 0.8;
        toolZUp = [
          mouldGripTcp(mouldPosZUp)[0],
          mouldGripTcp(mouldPosZUp)[1],
          mouldGripTcp(mouldPosZUp)[2] +
            (u > 0.84 ? ((u - 0.84) / 0.16) * 0.08 : 0),
        ];
        wristPitchRad = 0.24;
        wristRollRad = mouldRollRad;
        stage = `Demould complete · staging ${mouldsReleasedToWash} × Matsunaga 8P mould in manual-care wash basin for reuse`;
      }
    } else if (at.id === "crumb-check") {
      // STAGE 2: 10-Minute Crumb Check & Ohaus Ranger 3000 Piece Verification (14..26 s)
      phase = "crumb-check";
      mouldDemoulded = true;
      mouldInWashTray = true;
      mouldPosZUp = G.washTrayZUp;
      const cT = at.elapsedS;
      coreTempC = lerp(42.0, 28.5, smoothstep(cT / 12.0));

      const washRetractTcp: Vec3 = [
        mouldGripTcp(G.washTrayZUp)[0],
        mouldGripTcp(G.washTrayZUp)[1],
        mouldGripTcp(G.washTrayZUp)[2] + 0.08,
      ];
      const crumbSlotPos = gridSlotZUp(7);
      const scaleSamplePos: Vec3 = [
        G.scalePanZUp[0],
        G.scalePanZUp[1],
        G.scalePanZUp[2] + 0.008,
      ];

      if (crumbSamplePieces === 0) {
        const nextPickHover: Vec3 = [
          gridSlotZUp(0)[0],
          gridSlotZUp(0)[1],
          gridSlotZUp(0)[2] + 0.09,
        ];
        if (cT < 2.5) {
          const u = smoothstep(cT / 2.5);
          toolZUp = arcVec3(washRetractTcp, homeParkZUp, cT / 2.5, 0.08);
          wristPitchRad = lerp(0.24, 0.55, u);
        } else if (cT < 9.6) {
          toolZUp = homeParkZUp;
          wristPitchRad = 0.55;
        } else {
          const s = (cT - 9.6) / 2.4;
          toolZUp = arcVec3(homeParkZUp, nextPickHover, s, 0.08);
          wristPitchRad = lerp(0.55, 1.48, smoothstep(s));
        }
        stage = `10-min wire-grid cooling complete (core ${coreTempC.toFixed(1)} °C) · crumb sample skipped (${demouldedPieces} pcs ready)`;
      } else if (cT < 2.0) {
        // Move from wash tray retract to pick 1 financier on cooling wire grid
        const s = cT / 2.0;
        toolZUp = arcVec3(washRetractTcp, ingotTcp(crumbSlotPos), s, 0.12);
        wristPitchRad = lerp(0.24, 1.48, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.011, smoothstep(s));
        holding = s > 0.85 ? "crumb-piece" : "none";
        stage =
          "FR10 approaching wire cooling grid to pick 23.5 g verification financier";
      } else if (cT < 5.0) {
        // Carry 23.5 g financier smoothly to Ohaus Ranger 3000 scale pan
        const s = (cT - 2.0) / 3.0;
        holding = "crumb-piece";
        fingerOpeningM = 0.011;
        samplePosZUp = arcVec3(crumbSlotPos, scaleSamplePos, s, 0.12);
        toolZUp = ingotTcp(samplePosZUp);
        wristPitchRad = 1.48;
        gridPiecesRemaining = demouldedPieces - 1;
        stage =
          "FR10 transferring 1 financier from cooling grid to Ohaus Ranger 3000 for 23.5 g piece-mass verification";
      } else if (cT < 7.2) {
        // Release slightly and weigh 23.5 g piece on Ohaus scale
        const s = (cT - 5.0) / 2.2;
        const hoverLift = Math.sin(smoothstep(s) * Math.PI) * 0.055;
        gridPiecesRemaining = demouldedPieces - 1;
        sampled = true;
        sampleMassG = 23.5;
        itemOnScale = "crumb-sample";
        displayedG = 23.5;
        panDeflectionM = 0.0005;
        samplePosZUp = scaleSamplePos;
        toolZUp = [
          ingotTcp(scaleSamplePos)[0],
          ingotTcp(scaleSamplePos)[1],
          ingotTcp(scaleSamplePos)[2] + hoverLift,
        ];
        wristPitchRad = 1.48;
        fingerOpeningM = lerp(0.011, 0.024, Math.sin(s * Math.PI));
        holding = s > 0.85 ? "crumb-piece" : "none";
        stage =
          "Ohaus Ranger 3000 verified 23.5 g baked financier (25.0 g fill − 1.5 g steam loss = 6.0% bake loss)";
      } else if (cT < 9.6) {
        // Move verified piece to front-center porcelain crumb inspection plate
        const s = (cT - 7.2) / 2.4;
        gridPiecesRemaining = demouldedPieces - 1;
        sampled = true;
        sampleMassG = 23.5;
        holding = "crumb-piece";
        fingerOpeningM = 0.011;
        samplePosZUp = arcVec3(scaleSamplePos, G.crumbPlateZUp, s, 0.1);
        toolZUp = ingotTcp(samplePosZUp);
        wristPitchRad = 1.48;
        stage =
          "Moving 23.5 g verification piece to inspection plate for 10-minute internal crumb check";
      } else {
        // Halve sample cleanly on plate and lift clear toward first cooling grid slot
        const s = (cT - 9.6) / 2.4;
        gridPiecesRemaining = demouldedPieces - 1;
        sampled = true;
        sampleCutOpen = s >= 0.35;
        sampleMassG = 23.5;
        samplePosZUp = G.crumbPlateZUp;
        const nextPickHover: Vec3 = [
          gridSlotZUp(0)[0],
          gridSlotZUp(0)[1],
          gridSlotZUp(0)[2] + 0.09,
        ];
        toolZUp =
          s < 0.45
            ? [
                ingotTcp(G.crumbPlateZUp)[0],
                ingotTcp(G.crumbPlateZUp)[1],
                ingotTcp(G.crumbPlateZUp)[2] + smoothstep(s / 0.45) * 0.07,
              ]
            : arcVec3(
                [
                  ingotTcp(G.crumbPlateZUp)[0],
                  ingotTcp(G.crumbPlateZUp)[1],
                  ingotTcp(G.crumbPlateZUp)[2] + 0.07,
                ],
                nextPickHover,
                (s - 0.45) / 0.55,
                0.08,
              );
        wristPitchRad = 1.48;
        fingerOpeningM = 0.026;
        stage = `10-minute crumb check accepted · moist honeycombed hazelnut-butter interior at ${coreTempC.toFixed(1)} °C (${targetPackedPieces} pcs released for packing)`;
      }
    } else if (at.id === "pack-giftbox") {
      // STAGE 3: Patisserie Gift-Box Array & Net Weigh on Ohaus Scale (26..44 s)
      phase = "pack-giftbox";
      mouldDemoulded = true;
      mouldInWashTray = true;
      mouldPosZUp = G.washTrayZUp;
      sampled = crumbSamplePieces > 0;
      sampleCutOpen = sampled;
      sampleMassG = crumbSampleG;
      samplePosZUp = G.crumbPlateZUp;
      coreTempC = 26.8;
      itemOnScale = "gift-box";
      tared = true;

      const packElapsed = at.elapsedS;
      const visualSlots = 8;
      const slotDuration = 18.0 / visualSlots;
      const slotIdx = Math.min(
        visualSlots - 1,
        Math.floor(packElapsed / slotDuration),
      );
      const withinSlot = (packElapsed - slotIdx * slotDuration) / slotDuration;

      const srcPos = gridSlotZUp(slotIdx);
      const destPos = boxSlotZUp(slotIdx);
      const nextSrcPos = gridSlotZUp(Math.min(visualSlots - 1, slotIdx + 1));

      // Smooth 4-subphase pick-carry-place-return per slot (ZERO teleports!)
      // 0.00..0.14: descend onto grid piece & close fingers
      // 0.14..0.64: lift & arc piece into gift-box slot
      // 0.64..0.76: release fingers & lift above box
      // 0.76..1.00: return empty gripper smoothly to hover over next grid slot (or lid on final slot)
      const placedInSlot = withinSlot >= 0.64;
      const completedSlots = slotIdx + (placedInSlot ? 1 : 0);
      const completedFrac = clamp(completedSlots / visualSlots, 0, 1);
      packedCount = Math.min(
        targetPackedPieces,
        Math.round(completedFrac * targetPackedPieces),
      );
      gridPiecesRemaining = Math.max(
        0,
        demouldedPieces -
          crumbSamplePieces -
          Math.round(
            ((slotIdx + (withinSlot >= 0.14 ? 1 : 0)) / visualSlots) *
              targetPackedPieces,
          ),
      );

      const effectiveNetG =
        this.recipe.check === "underweight-box"
          ? (targetPackedPieces - 1) * pieceMassG
          : targetPackedNetG;
      packedNetG = Number((effectiveNetG * completedFrac).toFixed(1));
      displayedG = packedNetG;
      panDeflectionM = 0.0006 + (packedNetG / 400) * 0.0014;

      const srcHover: Vec3 = [srcPos[0], srcPos[1], srcPos[2] + 0.09];
      const destHover: Vec3 = [destPos[0], destPos[1], destPos[2] + 0.09];
      const nextHover: Vec3 =
        slotIdx === visualSlots - 1
          ? [G.lidRestZUp[0], G.lidRestZUp[1], G.lidRestZUp[2] + 0.12]
          : [nextSrcPos[0], nextSrcPos[1], nextSrcPos[2] + 0.09];

      wristPitchRad = 1.48;
      if (withinSlot < 0.14) {
        const s = smoothstep(withinSlot / 0.14);
        toolZUp = lerpVec3(srcHover, ingotTcp(srcPos), s);
        fingerOpeningM = lerp(0.026, 0.011, s);
        holding = s > 0.85 ? "financier-piece" : "none";
        activePiecePosZUp = null;
      } else if (withinSlot < 0.64) {
        const s = (withinSlot - 0.14) / 0.5;
        const arc = arcVec3(srcPos, destPos, s, 0.13);
        activePiecePosZUp = arc;
        toolZUp = ingotTcp(arc);
        fingerOpeningM = 0.011;
        holding = "financier-piece";
      } else if (withinSlot < 0.76) {
        const s = smoothstep((withinSlot - 0.64) / 0.12);
        toolZUp = lerpVec3(ingotTcp(destPos), destHover, s);
        fingerOpeningM = lerp(0.011, 0.026, s);
        holding = "none";
        activePiecePosZUp = null;
      } else {
        const s = (withinSlot - 0.76) / 0.24;
        toolZUp = arcVec3(destHover, nextHover, s, 0.07);
        fingerOpeningM = 0.026;
        holding = "none";
        activePiecePosZUp = null;
      }

      stage = `FR10 arraying financier ${packedCount} / ${targetPackedPieces} into fluted gold ballotin on Ohaus scale (${packedNetG.toFixed(1)} g / ${targetPackedNetG.toFixed(1)} g)`;
    } else {
      // STAGE 4: Lid Closure, Gold Satin Ribbon Band & Final Release Check (44..56 s)
      const endT = clamp(at.elapsedS, 0, at.seconds);
      mouldDemoulded = true;
      mouldInWashTray = true;
      mouldPosZUp = G.washTrayZUp;
      sampled = crumbSamplePieces > 0;
      sampleCutOpen = sampled;
      sampleMassG = crumbSampleG;
      samplePosZUp = G.crumbPlateZUp;
      gridPiecesRemaining = 0;
      coreTempC = 25.4;
      itemOnScale = "gift-box";
      packedCount = targetPackedPieces;
      packedNetG =
        this.recipe.check === "underweight-box"
          ? Number(((targetPackedPieces - 1) * pieceMassG).toFixed(1))
          : targetPackedNetG;
      displayedG = packedNetG;
      panDeflectionM = 0.0018;

      const lidRestHover: Vec3 = [
        G.lidRestZUp[0],
        G.lidRestZUp[1],
        G.lidRestZUp[2] + 0.12,
      ];
      const lidGripTcp = (pos: Vec3): Vec3 => [pos[0], pos[1], pos[2] + 0.008];
      const ribbonCenterZUp: Vec3 = [
        G.scalePanZUp[0],
        G.scalePanZUp[1],
        G.lidSeatedZUp[2] + 0.025,
      ];

      if (this.recipe.check === "underweight-box" && endT >= 3.2) {
        phase = "failed";
        const reason = `Ohaus Ranger 3000 net check-weight ${packedNetG.toFixed(1)} g is 23.5 g below ${targetPackedNetG.toFixed(1)} g release specification (${targetPackedPieces - 1} / ${targetPackedPieces} pieces) — gift box held from release.`;
        stage = reason;
        outcome = { kind: "failed", reason };
        toolZUp = lidRestHover;
        wristPitchRad = 1.48;
      } else if (endT < 5.0) {
        // Descend onto lid on bench, lift cleanly, and seat ivory patisserie lid onto ballotin
        phase = "seal-release";
        const u = endT / 5.0;
        wristPitchRad = 1.48;
        if (u < 0.25) {
          const s = smoothstep(u / 0.25);
          lidPosZUp = G.lidRestZUp;
          lidClosedProgress = 0;
          toolZUp = lerpVec3(lidRestHover, lidGripTcp(G.lidRestZUp), s);
          fingerOpeningM = lerp(0.026, 0.016, s);
          holding = s > 0.8 ? "box-lid" : "none";
        } else {
          const s = (u - 0.25) / 0.75;
          lidClosedProgress = smoothstep(s);
          lidPosZUp = arcVec3(G.lidRestZUp, G.lidSeatedZUp, s, 0.09);
          toolZUp = lidGripTcp(lidPosZUp);
          fingerOpeningM = 0.016;
          holding = "box-lid";
        }
        stage = `Seating embossed patisserie gift-box lid over ${targetPackedPieces} golden financiers (${packedNetG.toFixed(1)} g net)`;
      } else if (endT < 9.5) {
        // Wrap gold satin ribbon band & bow atop seated lid
        phase = "seal-release";
        lidClosedProgress = 1.0;
        lidPosZUp = G.lidSeatedZUp;
        const u = smoothstep((endT - 5.0) / 4.5);
        ribbonProgress = u;
        holding = "ribbon";
        fingerOpeningM = 0.008;
        wristPitchRad = 1.48;
        toolZUp = [
          ribbonCenterZUp[0] + Math.sin(u * Math.PI * 2) * 0.045,
          ribbonCenterZUp[1],
          ribbonCenterZUp[2] + Math.sin(u * Math.PI) * 0.02,
        ];
        stage =
          "Fastening gold satin patisserie ribbon & lot seal around closed ballotin";
      } else {
        // Park Cobot arm cleanly and issue packaging release receipt
        const u = (endT - 9.5) / 2.5;
        lidClosedProgress = 1.0;
        lidPosZUp = G.lidSeatedZUp;
        ribbonProgress = 1.0;
        released = true;
        holding = "none";
        toolZUp = arcVec3(ribbonCenterZUp, homeParkZUp, u, 0.08);
        wristPitchRad = lerp(1.48, 0.55, smoothstep(u));
        fingerOpeningM = lerp(0.008, 0.028, smoothstep(u));

        if (t >= FINANCIER_PACK_STAGES.endS - 1e-6) {
          phase = "completed";
          stage = `Packaging release complete · ${packedCount} financiers (${packedNetG.toFixed(1)} g net) sealed in gift box, ${crumbSampleG.toFixed(1)} g crumb sample, ${mouldsReleasedToWash} mould(s) in wash`;
          outcome = {
            kind: "completed",
            bakedPiecesIn,
            rejectedBakePieces,
            demouldedPieces,
            crumbSamplePieces,
            crumbSampleG,
            packedPieces: packedCount,
            packedNetMassG: packedNetG,
            pieceMassG,
            mouldsReleasedToWash,
            finalCoreTempC: coreTempC,
          };
        } else {
          phase = "seal-release";
          stage = `Ohaus Ranger 3000 final net weight ${packedNetG.toFixed(1)} g verified · parking FR10 arm`;
        }
      }
    }

    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(3)),
      phase,
      stage,
      scale: {
        displayedG: Number(displayedG.toFixed(1)),
        panDeflectionM: Number(panDeflectionM.toFixed(5)),
        tared,
        itemOnScale,
      },
      coolingGrid: {
        mouldPosZUp,
        mouldRollRad: Number(mouldRollRad.toFixed(4)),
        mouldDemoulded,
        mouldInWashTray,
        gridPiecesRemaining,
        coreTempC: Number(coreTempC.toFixed(1)),
      },
      crumbCheck: {
        sampled,
        sampleCutOpen,
        sampleMassG: Number(sampleMassG.toFixed(1)),
        samplePosZUp,
      },
      giftBox: {
        boxStyle: this.recipe.boxStyle,
        targetCapacity: targetPackedPieces,
        packedCount,
        packedNetG: Number(packedNetG.toFixed(1)),
        activePiecePosZUp,
        lidPosZUp,
        lidClosedProgress: Number(lidClosedProgress.toFixed(3)),
        ribbonProgress: Number(ribbonProgress.toFixed(3)),
        released,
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
