import {
  RecipePlayback,
  clamp,
  cobotSample,
  smoothstep,
  lerp,
  lerpVec3,
  stageAt,
  stageSpan,
  recipeStages,
  tipBackedTcp,
  vesselOriginFromLip,
} from "../recipe-playback";

/** The stages of the playback (Refactor 18, step 16B). */
const FINANCIER_BATTER_STAGES = recipeStages([
  ["brown-butter", 14],
  ["charge-dry-whites", 14],
  ["mix-paste", 12],
  ["temper-butter", 11],
  ["homogenize", 9],
]);

export type FinancierHobModel =
  "maruzen" | "vollrath" | "panasonic-kz-ck1402" | "rinnai-rsb-150pj";
export type FinancierMixerTool = "beater" | "whip";
export type FinancierBatterCheck = "none" | "burnt-butter" | "guard-interlock";

export type FinancierBatterRecipeConfig = Readonly<{
  hob: FinancierHobModel;
  tool: FinancierMixerTool;
  butterG: number;
  dryMixG: number;
  eggWhitesG: number;
  targetButterC: number;
  check: FinancierBatterCheck;
}>;

export const DEFAULT_FINANCIER_BATTER_RECIPE: FinancierBatterRecipeConfig = {
  hob: "maruzen",
  tool: "beater",
  butterG: 180,
  dryMixG: 395,
  eggWhitesG: 181,
  targetButterC: 152,
  check: "none",
};

export type FinancierBatterPhase =
  | "brown-butter"
  | "charge-dry-whites"
  | "mix-paste"
  | "temper-butter"
  | "homogenize"
  | "completed"
  | "failed";

export type FinancierBatterOutcome =
  | Readonly<{
      kind: "completed";
      rawButterG: number;
      brownedButterG: number;
      evaporatedWaterG: number;
      panResidueG: number;
      dryMixG: number;
      eggWhitesG: number;
      totalBatterG: number;
      peakButterTempC: number;
      finalBatterTempC: number;
      emulsificationPct: number;
      mouldCavitiesYield: number;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
    }>;

export type FinancierBatterSample = Readonly<{
  step: number;
  timeS: number;
  hob: FinancierHobModel;
  tool: FinancierMixerTool;
  phase: FinancierBatterPhase;
  stage: string;
  scale: Readonly<{
    displayedG: number;
    panDeflectionM: number;
    tared: boolean;
    dryVesselOnScale: boolean;
  }>;
  induction: Readonly<{
    powerKw: number;
    coilActive: boolean;
    panPosZUp: readonly [number, number, number];
    panTiltRad: number;
    butterMassG: number;
    butterTempC: number;
    evaporatedG: number;
    browningProgress: number;
    foamIntensity: number;
    pouringRateGS: number;
  }>;
  mixer: Readonly<{
    speedSetting: 0 | 1 | 2;
    rpm: number;
    orbitAngleRad: number;
    spinAngleRad: number;
    bowlLiftM: number;
    guardAngleRad: number;
    headTiltRad: number;
    speedDialRad: number;
    bowlMassG: number;
    dryChargedG: number;
    whitesChargedG: number;
    butterChargedG: number;
    batterTempC: number;
    emulsification: number;
  }>;
  dryVessel: Readonly<{
    posZUp: readonly [number, number, number];
    tiltRad: number;
    massG: number;
    pouringRateGS: number;
  }>;
  whitesVessel: Readonly<{
    posZUp: readonly [number, number, number];
    tiltRad: number;
    massG: number;
    pouringRateGS: number;
  }>;
  cobot: Readonly<{
    toolZUp: readonly [number, number, number];
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding: "dry-vessel" | "whites-vessel" | "pan" | "none";
  }>;
  outcome: FinancierBatterOutcome | null;
}>;

type Vec3 = readonly [number, number, number];

/**
 * Shared Z-up workcell geometry calibrated to the loaded GLB meshes
 * (Ohaus Ranger 3000, Maruzen/Vollrath/Panasonic/Rinnai hobs,
 * Aicohsha KPL9000S mixer, and FAIRINO FR10 cobot).
 */
export const FINANCIER_BATTER_GEOMETRY = {
  robotBaseZUp: [-0.04, 0.54, 0.0] as Vec3,
  scalePanCenterXY: [-0.42, -0.122] as readonly [number, number],
  scalePanTopZ: 0.117,
  whitesMatCenterXY: [-0.42, -0.425] as readonly [number, number],
  whitesMatTopZ: 0.004,
  dryHandleLocalYZ: [0.095, 0.055] as readonly [number, number],
  dryLipLocalXZ: [0.064, 0.095] as readonly [number, number],
  dryBowlLipZUp: [0.305, -0.295, 0.305] as Vec3,
  whitesHandleLocalYZ: [0.081, 0.064] as readonly [number, number],
  whitesLipLocalXZ: [0.05, 0.092] as readonly [number, number],
  whitesBowlLipZUp: [0.31, -0.295, 0.305] as Vec3,
  panHandleLocalXZ: [-0.172, 0.058] as readonly [number, number],
  panLipLocalXZ: [0.106, 0.056] as readonly [number, number],
  panBowlLipZUp: [0.272, -0.232, 0.268] as Vec3,
  hobPanRestZUp: {
    maruzen: [-0.02, -0.18, 0.105] as Vec3,
    vollrath: [-0.02, -0.16, 0.076] as Vec3,
    "panasonic-kz-ck1402": [-0.02, -0.156, 0.054] as Vec3,
    "rinnai-rsb-150pj": [-0.032, -0.18, 0.111] as Vec3,
  } as Readonly<Record<FinancierHobModel, Vec3>>,
} as const;

function panHandleTcp(panPos: Vec3, tiltRad: number): Vec3 {
  const [hx, hz] = FINANCIER_BATTER_GEOMETRY.panHandleLocalXZ;
  const c = Math.cos(tiltRad);
  const s = Math.sin(tiltRad);
  return [panPos[0] + hx * c + hz * s, panPos[1], panPos[2] - hx * s + hz * c];
}

function vesselHandleTcp(
  pos: Vec3,
  tiltRad: number,
  handleYZ: readonly [number, number],
): Vec3 {
  const [hy, hz] = handleYZ;
  return [
    pos[0] + hz * Math.sin(tiltRad),
    pos[1] + hy,
    pos[2] + hz * Math.cos(tiltRad),
  ];
}

/** Fingertip-backed TCP touching the front-top of the Aicohsha KPL9000S tilt head. */
function mixerHeadTouchTcp(headTiltRad: number, pitchRad: number): Vec3 {
  const dy = 0.35 - 0.1847;
  const dz = 0.14 - -0.1488;
  const c = Math.cos(-headTiltRad);
  const s = Math.sin(-headTiltRad);
  const wy = 0.1847 + c * dy - s * dz;
  const wz = -0.1488 + s * dy + c * dz;
  return tipBackedTcp(
    [0.38, -(0.146 + wz), wy + 0.003],
    -Math.PI / 2,
    pitchRad,
    0.028,
  );
}

export type FinancierBatterTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function financierBatterTimelineStages(): readonly FinancierBatterTimelineStage[] {
  return [
    {
      id: "brown-butter",
      label: "1 · Scale tare & 152 °C beurre noisette",
      ...stageSpan(FINANCIER_BATTER_STAGES, "brown-butter", "brown-butter"),
    },
    {
      id: "charge-dry-whites",
      label: "2 · Charge 395 g almond-sugar & 181 g whites",
      ...stageSpan(
        FINANCIER_BATTER_STAGES,
        "charge-dry-whites",
        "charge-dry-whites",
      ),
    },
    {
      id: "mix-paste",
      label: "3 · Guard lock, bowl lift & Speed 2 paste mix",
      ...stageSpan(FINANCIER_BATTER_STAGES, "mix-paste", "mix-paste"),
    },
    {
      id: "temper-butter",
      label: "4 · Stream 150 g warm beurre noisette",
      ...stageSpan(FINANCIER_BATTER_STAGES, "temper-butter", "temper-butter"),
    },
    {
      id: "homogenize",
      label: "5 · Speed 1 ribbon fold & batter release",
      ...stageSpan(FINANCIER_BATTER_STAGES, "homogenize", "homogenize"),
    },
  ];
}

/**
 * Deterministic thermodynamic, mass-balance, and kinematic simulation engine
 * for the FAIRINO FR10 Financier Batter prep workcell (Ohaus Ranger 3000 weighing,
 * Maruzen MIH-02C / Vollrath 59500P beurre noisette Maillard browning, and
 * Hobart HL200 20 qt planetary mixing).
 */
export class FinancierBatterSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<FinancierBatterSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;
  private orbitAngleRad = 0;
  private spinAngleRad = 0;
  private peakButterTempC = 64.0;

  constructor(private readonly recipe: FinancierBatterRecipeConfig) {}

  initialSample(): FinancierBatterSample {
    return this.computeSample(0);
  }

  stepBatch(steps: number): readonly FinancierBatterSample[] {
    return this.playback.stepBatch(steps);
  }

  private sampleAt(step: number): FinancierBatterSample {
    this.stepCount = step;
    return this.computeSample(step * this.dt);
  }

  private computeSample(t: number): FinancierBatterSample {
    const geom = FINANCIER_BATTER_GEOMETRY;
    const loadedScalePanZUp: Vec3 = [
      geom.scalePanCenterXY[0],
      geom.scalePanCenterXY[1],
      geom.scalePanTopZ - 0.0014,
    ];
    const emptyScalePanZUp: Vec3 = [
      geom.scalePanCenterXY[0],
      geom.scalePanCenterXY[1],
      geom.scalePanTopZ - 0.0003,
    ];
    const whitesRestZUp: Vec3 = [
      geom.whitesMatCenterXY[0],
      geom.whitesMatCenterXY[1],
      geom.whitesMatTopZ,
    ];
    const whitesLiftedZUp: Vec3 = [
      geom.whitesMatCenterXY[0],
      geom.whitesMatCenterXY[1],
      0.24,
    ];
    const hobPanZUp: Vec3 = geom.hobPanRestZUp[this.recipe.hob];
    const homeParkZUp: Vec3 = [-0.06, 0.06, 0.38];
    const homeYaw = -Math.PI / 2;
    const homePitch = 0.25;

    const tarePitch = 1.32;
    const tareBtnTcp = tipBackedTcp(
      [-0.328, -0.289, 0.066],
      -Math.PI / 2,
      tarePitch,
      0.032,
    );
    const tareApproachTcp: Vec3 = [
      tareBtnTcp[0],
      tareBtnTcp[1],
      tareBtnTcp[2] + 0.09,
    ];

    const dryLoadedGraspTcp = vesselHandleTcp(
      loadedScalePanZUp,
      0,
      geom.dryHandleLocalYZ,
    );
    const dryEmptyGraspTcp = vesselHandleTcp(
      emptyScalePanZUp,
      0,
      geom.dryHandleLocalYZ,
    );
    const dryPreLoadedTcp: Vec3 = [
      dryLoadedGraspTcp[0],
      dryLoadedGraspTcp[1] + 0.09,
      dryLoadedGraspTcp[2] + 0.04,
    ];
    const dryPreEmptyTcp: Vec3 = [
      dryEmptyGraspTcp[0],
      dryEmptyGraspTcp[1] + 0.09,
      dryEmptyGraspTcp[2] + 0.04,
    ];

    const whitesGraspTcp = vesselHandleTcp(
      whitesRestZUp,
      0,
      geom.whitesHandleLocalYZ,
    );
    const whitesAboveTcp: Vec3 = [
      whitesGraspTcp[0],
      whitesGraspTcp[1] + 0.02,
      0.25,
    ];
    const whitesApproachPitch = 1.24;

    const panGraspTcp = panHandleTcp(hobPanZUp, 0);
    const panPreTcp: Vec3 = [
      panGraspTcp[0],
      panGraspTcp[1] + 0.09,
      panGraspTcp[2] + 0.06,
    ];

    const dialPitch = 1.32;
    const dialRoll = -Math.PI / 2;
    const speedDialTouchTcp: Vec3 = [0.494, -0.061, 0.288];
    const speedDialHoverTcp: Vec3 = [0.535, 0.01, 0.395];
    const headClearRightTcp: Vec3 = [0.51, -0.08, 0.43];
    const headOpenPitch = 0.65;
    const headClosedPitch = 0.85;
    const headOpenTouchTcp = mixerHeadTouchTcp(0.68, headOpenPitch);
    const headClosedTouchTcp = mixerHeadTouchTcp(0, headClosedPitch);

    const rawButterG = this.recipe.butterG;
    const targetEvapG = Number((rawButterG * (22 / 180)).toFixed(1));
    const residueG = 8.0;
    const netBrownedButterG = Math.max(
      100,
      Number((rawButterG - targetEvapG - residueG).toFixed(1)),
    );
    const dryMixG = this.recipe.dryMixG;
    const eggWhitesG = this.recipe.eggWhitesG;

    let phase: FinancierBatterPhase = "brown-butter";
    let stage =
      "Prepared patisserie bench · Ohaus scale, Maruzen induction pan & Hobart HL200";
    let tared = false;
    let dryVesselOnScale = true;
    let displayedG = dryMixG;
    let panDeflectionM = 0.0014;

    let powerKw = 0;
    let coilActive = false;
    let panPosZUp = hobPanZUp;
    let panTiltRad = 0;
    let butterMassG = rawButterG;
    let butterTempC = 64.0;
    let evaporatedG = 0;
    let browningProgress = 0;
    let foamIntensity = 0;
    let butterPourRateGS = 0;

    let speedSetting: 0 | 1 | 2 = 0;
    let rpm = 0;
    let bowlLiftM = -0.02;
    let guardAngleRad = -1.95;
    let headTiltRad = 0.68; // Tilted open for unobstructed bowl charging
    let speedDialRad = 0;
    let dryChargedG = 0;
    let whitesChargedG = 0;
    let butterChargedG = 0;
    let batterTempC = 22.0;
    let emulsification = 0;

    let dryPosZUp = loadedScalePanZUp;
    let dryTiltRad = 0;
    let dryRemainingG = dryMixG;
    let dryPourRateGS = 0;

    let whitesPosZUp = whitesRestZUp;
    let whitesTiltRad = 0;
    let whitesRemainingG = eggWhitesG;
    let whitesPourRateGS = 0;

    let toolZUp = homeParkZUp;
    let wristYawRad = homeYaw;
    let wristPitchRad = homePitch;
    let wristRollRad = 0;
    let fingerOpeningM = 0.018;
    let holding: "dry-vessel" | "whites-vessel" | "pan" | "none" = "none";
    let outcome: FinancierBatterOutcome | null = null;

    const at = stageAt(FINANCIER_BATTER_STAGES, t);
    if (t <= 0.0001) {
      this.orbitAngleRad = 0;
      this.spinAngleRad = 0;
      this.peakButterTempC = 64.0;
    } else if (at.id === "brown-butter") {
      // STAGE 1: Tare Ohaus scale, verify 395 g tant-pour-tant dry blend & brown butter to 152 °C (0..14 s)
      phase = "brown-butter";
      const u = clamp(at.progress, 0, 1);
      coilActive = true;
      powerKw =
        this.recipe.hob === "maruzen"
          ? 2.0
          : this.recipe.hob === "vollrath"
            ? 1.8
            : this.recipe.hob === "rinnai-rsb-150pj"
              ? 5.23
              : 1.4;

      const peakTargetC =
        this.recipe.check === "burnt-butter"
          ? 181.0
          : this.recipe.targetButterC;
      if (u < 0.45) {
        const sub = u / 0.45;
        butterTempC = lerp(64.0, 114.0, sub);
        evaporatedG = lerp(0, targetEvapG * 0.72, sub);
        foamIntensity = Math.sin(sub * Math.PI) * 0.95;
        browningProgress = sub * 0.18;
      } else {
        const sub = (u - 0.45) / 0.55;
        butterTempC = lerp(114.0, peakTargetC, smoothstep(sub));
        evaporatedG = lerp(targetEvapG * 0.72, targetEvapG, sub);
        foamIntensity = lerp(0.85, 0.35, sub);
        browningProgress = clamp(0.18 + sub * 0.82, 0, 1);
      }
      butterMassG = rawButterG - evaporatedG;
      this.peakButterTempC = Math.max(this.peakButterTempC, butterTempC);

      // Cobot taps Ohaus Tare button, arcs cleanly behind scale, and clamps dry pitcher handle
      if (t < 1.8) {
        const moveU = smoothstep(t / 1.8);
        const base = lerpVec3(homeParkZUp, tareApproachTcp, moveU);
        toolZUp = [
          base[0],
          base[1],
          base[2] + Math.sin(moveU * Math.PI) * 0.08,
        ];
        wristPitchRad = lerp(homePitch, tarePitch, moveU);
        fingerOpeningM = lerp(0.018, 0.0, moveU);
        stage = `FR10 approaching Ohaus Ranger 3000 tare button · butter melting (${butterTempC.toFixed(0)} °C)`;
      } else if (t < 2.6) {
        const moveU = smoothstep((t - 1.8) / 0.8);
        toolZUp = lerpVec3(tareApproachTcp, tareBtnTcp, moveU);
        wristPitchRad = tarePitch;
        fingerOpeningM = 0.0;
        tared = t >= 2.4;
        stage = `FR10 verifying 395 g almond-sugar tare on Ohaus scale · butter foaming (${butterTempC.toFixed(0)} °C)`;
      } else if (t < 3.4) {
        tared = true;
        const moveU = smoothstep((t - 2.6) / 0.8);
        toolZUp = lerpVec3(tareBtnTcp, tareApproachTcp, moveU);
        wristPitchRad = tarePitch;
        fingerOpeningM = 0.0;
        stage = `Ohaus tare confirmed (395 g dry blend) · water evaporating (${evaporatedG.toFixed(1)} g steam)`;
      } else if (t < 5.6) {
        tared = true;
        const moveU = smoothstep((t - 3.4) / 2.2);
        const base = lerpVec3(tareApproachTcp, dryPreLoadedTcp, moveU);
        toolZUp = [
          base[0],
          base[1],
          base[2] + Math.sin(moveU * Math.PI) * 0.14,
        ];
        wristPitchRad = lerp(tarePitch, 0.0, moveU);
        fingerOpeningM = lerp(0.0, 0.022, moveU);
        stage = `Water evaporating from butter (${evaporatedG.toFixed(1)} g steam) · milk solids toasting (${butterTempC.toFixed(0)} °C)`;
      } else if (t < 6.5) {
        tared = true;
        const moveU = smoothstep((t - 5.6) / 0.9);
        toolZUp = lerpVec3(dryPreLoadedTcp, dryLoadedGraspTcp, moveU);
        wristPitchRad = 0.0;
        fingerOpeningM = 0.022;
        stage = `FR10 aligning gripper on dry-blend pitcher handle · butter browning (${butterTempC.toFixed(0)} °C)`;
      } else if (t < 7.0) {
        tared = true;
        const clampU = smoothstep((t - 6.5) / 0.5);
        toolZUp = dryLoadedGraspTcp;
        wristPitchRad = 0.0;
        fingerOpeningM = lerp(0.022, 0.002, clampU);
        holding = clampU > 0.6 ? "dry-vessel" : "none";
        stage = `FR10 gripping dry-blend pitcher handle · milk solids toasting (${butterTempC.toFixed(0)} °C)`;
      } else {
        tared = true;
        toolZUp = dryLoadedGraspTcp;
        wristPitchRad = 0.0;
        fingerOpeningM = 0.002;
        holding = "dry-vessel";
        if (this.recipe.check === "burnt-butter" && t >= 13.2) {
          phase = "failed";
          coilActive = false;
          powerKw = 0;
          const reason = `Beurre noisette overheated to ${butterTempC.toFixed(1)} °C (> 170 °C limit; milk solids blackened and bitter).`;
          stage = reason;
          outcome = { kind: "failed", reason };
        } else {
          stage = `Hazelnut Maillard peak reached (${butterTempC.toFixed(1)} °C · ${(rawButterG - evaporatedG).toFixed(0)} g amber beurre noisette)`;
        }
      }
    } else if (at.id === "charge-dry-whites") {
      // STAGE 2: Charge 395 g almond-sugar dry blend & 181 g egg whites into open mixer bowl (14..28 s)
      phase = "charge-dry-whites";
      tared = true;
      evaporatedG = targetEvapG;
      butterMassG = rawButterG - targetEvapG;
      browningProgress = 1.0;
      foamIntensity = 0.15;
      butterTempC = lerp(this.recipe.targetButterC, 143.0, at.progress);
      headTiltRad = 0.68;

      const subT = at.elapsedS;
      const dryPourStartPos = vesselOriginFromLip(
        [
          geom.dryBowlLipZUp[0],
          geom.dryBowlLipZUp[1],
          geom.dryBowlLipZUp[2] + 0.04,
        ],
        0.35,
        geom.dryLipLocalXZ,
      );
      const dryPourEndPos = vesselOriginFromLip(
        geom.dryBowlLipZUp,
        1.18,
        geom.dryLipLocalXZ,
      );
      const whitesPourStartPos = vesselOriginFromLip(
        [
          geom.whitesBowlLipZUp[0],
          geom.whitesBowlLipZUp[1],
          geom.whitesBowlLipZUp[2] + 0.04,
        ],
        0.35,
        geom.whitesLipLocalXZ,
      );
      const whitesPourEndPos = vesselOriginFromLip(
        geom.whitesBowlLipZUp,
        1.18,
        geom.whitesLipLocalXZ,
      );

      if (subT < 7.0) {
        // 14..21 s: Carry dry pitcher over open bowl, spout-anchored pour, return & release
        wristPitchRad = 0.0;
        if (subT < 2.0) {
          dryVesselOnScale = false;
          displayedG = 0;
          panDeflectionM = 0;
          const u = smoothstep(subT / 2.0);
          const base = lerpVec3(loadedScalePanZUp, dryPourStartPos, u);
          dryPosZUp = [
            base[0],
            base[1],
            base[2] + Math.sin(u * Math.PI) * 0.12,
          ];
          dryTiltRad = lerp(0, 0.35, u);
          toolZUp = vesselHandleTcp(
            dryPosZUp,
            dryTiltRad,
            geom.dryHandleLocalYZ,
          );
          wristRollRad = -dryTiltRad;
          fingerOpeningM = 0.002;
          holding = "dry-vessel";
          stage =
            "FR10 lifting 395 g sifted almond flour & icing sugar to open mixer bowl";
        } else if (subT < 4.6) {
          dryVesselOnScale = false;
          displayedG = 0;
          panDeflectionM = 0;
          const pourU = clamp((subT - 2.0) / 2.6, 0, 1);
          dryTiltRad = lerp(0.35, 1.18, smoothstep(pourU));
          const lipZ = lerp(
            geom.dryBowlLipZUp[2] + 0.04,
            geom.dryBowlLipZUp[2],
            smoothstep(clamp(pourU * 2.5, 0, 1)),
          );
          dryPosZUp = vesselOriginFromLip(
            [geom.dryBowlLipZUp[0], geom.dryBowlLipZUp[1], lipZ],
            dryTiltRad,
            geom.dryLipLocalXZ,
          );
          dryPourRateGS = 152.0;
          dryChargedG = dryMixG * pourU;
          dryRemainingG = dryMixG * (1 - pourU);
          toolZUp = vesselHandleTcp(
            dryPosZUp,
            dryTiltRad,
            geom.dryHandleLocalYZ,
          );
          wristRollRad = -dryTiltRad;
          fingerOpeningM = 0.002;
          holding = "dry-vessel";
          stage = `Charging tant-pour-tant almond-sugar blend into mixer bowl (${dryChargedG.toFixed(0)} g / ${dryMixG} g)`;
        } else if (subT < 6.2) {
          const retU = smoothstep((subT - 4.6) / 1.6);
          const base = lerpVec3(dryPourEndPos, emptyScalePanZUp, retU);
          dryPosZUp = [
            base[0],
            base[1],
            base[2] + Math.sin(retU * Math.PI) * 0.12,
          ];
          dryTiltRad = lerp(1.18, 0, retU);
          dryChargedG = dryMixG;
          dryRemainingG = 0;
          dryVesselOnScale = retU > 0.95;
          displayedG = 0;
          panDeflectionM = dryVesselOnScale ? 0.0003 : 0;
          toolZUp = vesselHandleTcp(
            dryPosZUp,
            dryTiltRad,
            geom.dryHandleLocalYZ,
          );
          wristRollRad = -dryTiltRad;
          fingerOpeningM = 0.002;
          holding = "dry-vessel";
          stage =
            "Dry blend charged (395 g) · returning stainless pitcher to Ohaus scale";
        } else if (subT < 6.5) {
          const openU = smoothstep((subT - 6.2) / 0.3);
          dryPosZUp = emptyScalePanZUp;
          dryTiltRad = 0;
          dryChargedG = dryMixG;
          dryRemainingG = 0;
          dryVesselOnScale = true;
          displayedG = 0;
          panDeflectionM = 0.0003;
          toolZUp = dryEmptyGraspTcp;
          wristRollRad = 0;
          fingerOpeningM = lerp(0.002, 0.022, openU);
          holding = "none";
          stage = "Releasing dry-blend pitcher on Ohaus scale";
        } else {
          const backU = smoothstep((subT - 6.5) / 0.5);
          dryPosZUp = emptyScalePanZUp;
          dryTiltRad = 0;
          dryChargedG = dryMixG;
          dryRemainingG = 0;
          dryVesselOnScale = true;
          displayedG = 0;
          panDeflectionM = 0.0003;
          toolZUp = lerpVec3(dryEmptyGraspTcp, dryPreEmptyTcp, backU);
          wristRollRad = 0;
          fingerOpeningM = 0.022;
          holding = "none";
          stage = "Moving to tempered egg-white glass pitcher";
        }
      } else {
        // 21..28 s: Approach egg-white pitcher from above, lift clear of scale, pour, return to mat
        dryPosZUp = emptyScalePanZUp;
        dryVesselOnScale = true;
        displayedG = 0;
        panDeflectionM = 0.0003;
        dryChargedG = dryMixG;
        dryRemainingG = 0;

        const wT = subT - 7.0;
        if (wT < 1.0) {
          const u = smoothstep(wT / 1.0);
          const base = lerpVec3(dryPreEmptyTcp, whitesAboveTcp, u);
          toolZUp = [base[0], base[1], base[2] + Math.sin(u * Math.PI) * 0.14];
          wristPitchRad = lerp(0.0, whitesApproachPitch, u);
          fingerOpeningM = 0.022;
          stage = "FR10 clearing Ohaus scale toward tempered egg-white pitcher";
        } else if (wT < 1.5) {
          const u = smoothstep((wT - 1.0) / 0.5);
          toolZUp = lerpVec3(whitesAboveTcp, whitesGraspTcp, u);
          wristPitchRad = whitesApproachPitch;
          fingerOpeningM = 0.022;
          stage = "FR10 descending onto egg-white pitcher handle";
        } else if (wT < 1.7) {
          const u = smoothstep((wT - 1.5) / 0.2);
          toolZUp = whitesGraspTcp;
          wristPitchRad = whitesApproachPitch;
          fingerOpeningM = lerp(0.022, 0.002, u);
          holding = u > 0.5 ? "whites-vessel" : "none";
          stage = "FR10 gripping 181 g tempered egg-white pitcher";
        } else if (wT < 2.3) {
          const u = smoothstep((wT - 1.7) / 0.6);
          whitesPosZUp = lerpVec3(whitesRestZUp, whitesLiftedZUp, u);
          toolZUp = vesselHandleTcp(whitesPosZUp, 0, geom.whitesHandleLocalYZ);
          wristPitchRad = lerp(whitesApproachPitch, 0.0, u);
          fingerOpeningM = 0.002;
          holding = "whites-vessel";
          stage = "FR10 lifting tempered egg whites & vanilla clear of bench";
        } else if (wT < 3.4) {
          const u = smoothstep((wT - 2.3) / 1.1);
          const base = lerpVec3(whitesLiftedZUp, whitesPourStartPos, u);
          whitesPosZUp = [
            base[0],
            base[1],
            base[2] + Math.sin(u * Math.PI) * 0.08,
          ];
          whitesTiltRad = lerp(0, 0.35, u);
          toolZUp = vesselHandleTcp(
            whitesPosZUp,
            whitesTiltRad,
            geom.whitesHandleLocalYZ,
          );
          wristPitchRad = 0.0;
          wristRollRad = -whitesTiltRad;
          fingerOpeningM = 0.002;
          holding = "whites-vessel";
          stage =
            "FR10 transferring 181 g tempered egg whites & vanilla to mixer bowl";
        } else if (wT < 5.2) {
          const pourU = clamp((wT - 3.4) / 1.8, 0, 1);
          whitesTiltRad = lerp(0.35, 1.18, smoothstep(pourU));
          const lipZ = lerp(
            geom.whitesBowlLipZUp[2] + 0.04,
            geom.whitesBowlLipZUp[2],
            smoothstep(clamp(pourU * 2.5, 0, 1)),
          );
          whitesPosZUp = vesselOriginFromLip(
            [geom.whitesBowlLipZUp[0], geom.whitesBowlLipZUp[1], lipZ],
            whitesTiltRad,
            geom.whitesLipLocalXZ,
          );
          whitesPourRateGS = 100.5;
          whitesChargedG = eggWhitesG * pourU;
          whitesRemainingG = eggWhitesG * (1 - pourU);
          toolZUp = vesselHandleTcp(
            whitesPosZUp,
            whitesTiltRad,
            geom.whitesHandleLocalYZ,
          );
          wristPitchRad = 0.0;
          wristRollRad = -whitesTiltRad;
          fingerOpeningM = 0.002;
          holding = "whites-vessel";
          stage = `Streaming tempered egg whites into almond-sugar blend (${whitesChargedG.toFixed(0)} g / ${eggWhitesG} g)`;
        } else if (wT < 6.1) {
          const u = smoothstep((wT - 5.2) / 0.9);
          const base = lerpVec3(whitesPourEndPos, whitesLiftedZUp, u);
          whitesPosZUp = [
            base[0],
            base[1],
            base[2] + Math.sin(u * Math.PI) * 0.08,
          ];
          whitesTiltRad = lerp(1.18, 0, u);
          whitesChargedG = eggWhitesG;
          whitesRemainingG = 0;
          toolZUp = vesselHandleTcp(
            whitesPosZUp,
            whitesTiltRad,
            geom.whitesHandleLocalYZ,
          );
          wristPitchRad = 0.0;
          wristRollRad = -whitesTiltRad;
          fingerOpeningM = 0.002;
          holding = "whites-vessel";
          stage = "576 g almond-egg base charged · returning egg-white pitcher";
        } else if (wT < 6.6) {
          const u = smoothstep((wT - 6.1) / 0.5);
          whitesPosZUp = lerpVec3(whitesLiftedZUp, whitesRestZUp, u);
          whitesChargedG = eggWhitesG;
          whitesRemainingG = 0;
          toolZUp = vesselHandleTcp(whitesPosZUp, 0, geom.whitesHandleLocalYZ);
          wristPitchRad = lerp(0.0, whitesApproachPitch, u);
          fingerOpeningM = 0.002;
          holding = "whites-vessel";
          stage = "Seating egg-white pitcher flush on silicone staging mat";
        } else if (wT < 6.75) {
          const u = smoothstep((wT - 6.6) / 0.15);
          whitesPosZUp = whitesRestZUp;
          whitesChargedG = eggWhitesG;
          whitesRemainingG = 0;
          toolZUp = whitesGraspTcp;
          wristPitchRad = whitesApproachPitch;
          fingerOpeningM = lerp(0.002, 0.022, u);
          holding = "none";
          stage = "Releasing egg-white pitcher";
        } else {
          const u = smoothstep((wT - 6.75) / 0.25);
          whitesPosZUp = whitesRestZUp;
          whitesChargedG = eggWhitesG;
          whitesRemainingG = 0;
          toolZUp = lerpVec3(whitesGraspTcp, whitesAboveTcp, u);
          wristPitchRad = whitesApproachPitch;
          fingerOpeningM = 0.022;
          holding = "none";
          stage = "Retracting clear to close mixer head";
        }
      }
    } else if (at.id === "mix-paste") {
      // STAGE 3: Lower tilt head & guard, actuate speed dial (Speed 1 -> Speed 2), stage on pan handle (28..40 s)
      phase = "mix-paste";
      dryPosZUp = emptyScalePanZUp;
      tared = true;
      displayedG = 0;
      panDeflectionM = 0.0003;
      evaporatedG = targetEvapG;
      butterMassG = rawButterG - targetEvapG;
      browningProgress = 1.0;
      butterTempC = lerp(143.0, 136.0, at.progress);
      dryChargedG = dryMixG;
      dryRemainingG = 0;
      whitesChargedG = eggWhitesG;
      whitesRemainingG = 0;

      const mixT = at.elapsedS;
      if (mixT < 1.3) {
        const u = smoothstep(mixT / 1.3);
        headTiltRad = 0.68;
        guardAngleRad = -1.95;
        bowlLiftM = -0.02;
        const base = lerpVec3(whitesAboveTcp, headOpenTouchTcp, u);
        toolZUp = [base[0], base[1], base[2] + Math.sin(u * Math.PI) * 0.08];
        wristPitchRad = lerp(whitesApproachPitch, headOpenPitch, u);
        fingerOpeningM = lerp(0.022, 0.0, u);
        stage = "FR10 reaching mixer head to lower agitator into bowl";
      } else if (mixT < 2.6) {
        const u = smoothstep((mixT - 1.3) / 1.3);
        headTiltRad = lerp(0.68, 0.0, u);
        guardAngleRad = lerp(-1.95, 0, u);
        bowlLiftM = lerp(-0.02, 0, u);
        wristPitchRad = lerp(headOpenPitch, headClosedPitch, u);
        toolZUp = mixerHeadTouchTcp(headTiltRad, wristPitchRad);
        fingerOpeningM = 0.0;
        stage =
          "FR10 lowering mixer head & locking safety guard over 20 qt bowl";
      } else {
        headTiltRad = 0;
        guardAngleRad = 0;
        bowlLiftM = 0;

        if (mixT < 3.6) {
          const u = smoothstep((mixT - 2.6) / 1.0);
          toolZUp = lerpVec3(headClosedTouchTcp, headClearRightTcp, u);
          wristPitchRad = lerp(headClosedPitch, dialPitch, u);
          wristRollRad = lerp(0, dialRoll, u);
          fingerOpeningM = lerp(0.0, 0.028, u);
          stage = "FR10 moving to mixer speed control dial";
        } else if (mixT < 4.5) {
          const u = smoothstep((mixT - 3.6) / 0.9);
          toolZUp = lerpVec3(headClearRightTcp, speedDialTouchTcp, u);
          wristPitchRad = dialPitch;
          wristRollRad = dialRoll;
          fingerOpeningM = lerp(
            0.028,
            0.017,
            smoothstep(clamp((u - 0.65) / 0.35, 0, 1)),
          );
          if (mixT >= 4.2) {
            speedSetting = 1;
            rpm = 59;
            speedDialRad = lerp(0, 1.45, smoothstep((mixT - 4.2) / 0.3));
          }
          stage = "FR10 engaging Speed 1 (59 RPM) on mixer speed dial";
        } else if (mixT < 9.2) {
          const runT = mixT - 4.2;
          if (mixT < 5.6) {
            speedSetting = 1;
            rpm = 59;
            speedDialRad = 1.45;
            toolZUp = speedDialTouchTcp;
            wristPitchRad = dialPitch;
            wristRollRad = dialRoll;
            fingerOpeningM = 0.017;
          } else if (mixT < 6.0) {
            const dialU = smoothstep((mixT - 5.6) / 0.4);
            speedSetting = 2;
            rpm = 107;
            speedDialRad = lerp(1.45, 2.9, dialU);
            toolZUp = speedDialTouchTcp;
            wristPitchRad = dialPitch;
            wristRollRad = dialRoll;
            fingerOpeningM = 0.017;
          } else {
            speedSetting = 2;
            rpm = 107;
            speedDialRad = 2.9;
            const retU = smoothstep(clamp((mixT - 6.0) / 1.2, 0, 1));
            toolZUp = lerpVec3(speedDialTouchTcp, speedDialHoverTcp, retU);
            wristPitchRad = lerp(dialPitch, 0.35, retU);
            wristRollRad = dialRoll;
            fingerOpeningM = lerp(
              0.017,
              0.028,
              smoothstep(clamp((mixT - 6.0) / 0.3, 0, 1)),
            );
          }

          if (this.recipe.check === "guard-interlock" && runT > 3.2) {
            headTiltRad = 0.22;
            guardAngleRad = -0.65;
            speedSetting = 0;
            rpm = 0;
            phase = "failed";
            const reason =
              "Hobart HL200 wire guard interlock tripped during Speed 2 (107 RPM) agitation — motor halted immediately.";
            stage = reason;
            outcome = { kind: "failed", reason };
          } else {
            const omega = (rpm * 2 * Math.PI) / 60;
            this.orbitAngleRad += omega * this.dt;
            this.spinAngleRad = -4 * this.orbitAngleRad;
            emulsification = lerp(0.05, 0.52, clamp(runT / 7.8, 0, 1));
            batterTempC = 23.5;
            stage = `Hobart HL200 Speed ${speedSetting} (${rpm} RPM planetary / ${rpm * 4} RPM ${this.recipe.tool}) · hydrating almond-egg paste (${Math.round(emulsification * 100)}%)`;
          }
        } else if (mixT < 11.1) {
          const runT = mixT - 4.2;
          speedSetting = 2;
          rpm = 107;
          speedDialRad = 2.9;
          const omega = (rpm * 2 * Math.PI) / 60;
          this.orbitAngleRad += omega * this.dt;
          this.spinAngleRad = -4 * this.orbitAngleRad;
          emulsification = lerp(0.05, 0.52, clamp(runT / 7.8, 0, 1));
          batterTempC = 23.5;

          const u = smoothstep((mixT - 9.2) / 1.9);
          const base = lerpVec3(speedDialHoverTcp, panPreTcp, u);
          toolZUp = [base[0], base[1], base[2] + Math.sin(u * Math.PI) * 0.14];
          wristPitchRad = lerp(0.35, 0.0, u);
          wristRollRad = -Math.PI / 2;
          fingerOpeningM = lerp(0.028, 0.024, u);
          stage = `Almond-egg paste hydrated (${Math.round(emulsification * 100)}%) · FR10 approaching beurre noisette pan handle`;
        } else {
          const runT = mixT - 4.2;
          speedSetting = 1;
          rpm = 59;
          speedDialRad = 1.45;
          const omega = (rpm * 2 * Math.PI) / 60;
          this.orbitAngleRad += omega * this.dt;
          this.spinAngleRad = -4 * this.orbitAngleRad;
          emulsification = lerp(0.05, 0.52, clamp(runT / 7.8, 0, 1));
          batterTempC = 23.5;

          const slideU = smoothstep(clamp((mixT - 11.1) / 0.6, 0, 1));
          const clampU = smoothstep(clamp((mixT - 11.7) / 0.3, 0, 1));
          toolZUp = lerpVec3(panPreTcp, panGraspTcp, slideU);
          wristPitchRad = 0.0;
          wristRollRad = -Math.PI / 2;
          fingerOpeningM = lerp(0.024, 0.007, clampU);
          holding = clampU > 0.6 ? "pan" : "none";
          stage =
            "FR10 clamping beurre noisette saucepan silicone handle for slow butter incorporation";
        }
      }
    } else if (at.id === "temper-butter") {
      // STAGE 4: Lift induction pan & stream 150 g warm beurre noisette into mixer on Speed 1 (40..51 s)
      phase = "temper-butter";
      dryPosZUp = emptyScalePanZUp;
      tared = true;
      displayedG = 0;
      panDeflectionM = 0.0003;
      evaporatedG = targetEvapG;
      browningProgress = 1.0;
      dryChargedG = dryMixG;
      dryRemainingG = 0;
      whitesChargedG = eggWhitesG;
      whitesRemainingG = 0;
      bowlLiftM = 0;
      headTiltRad = 0;
      guardAngleRad = 0;
      speedSetting = 1;
      rpm = 59;
      speedDialRad = 1.45;
      const omega = (rpm * 2 * Math.PI) / 60;
      this.orbitAngleRad += omega * this.dt;
      this.spinAngleRad = -4 * this.orbitAngleRad;

      const subT = at.elapsedS;
      const panPourStartPos = vesselOriginFromLip(
        [
          geom.panBowlLipZUp[0],
          geom.panBowlLipZUp[1],
          geom.panBowlLipZUp[2] + 0.04,
        ],
        0.3,
        geom.panLipLocalXZ,
      );
      const panPourEndPos = vesselOriginFromLip(
        geom.panBowlLipZUp,
        1.02,
        geom.panLipLocalXZ,
      );

      if (subT < 2.2) {
        const u = smoothstep(subT / 2.2);
        const base = lerpVec3(hobPanZUp, panPourStartPos, u);
        panPosZUp = [base[0], base[1], base[2] + Math.sin(u * Math.PI) * 0.1];
        panTiltRad = lerp(0, 0.3, u);
        butterMassG = rawButterG - targetEvapG;
        butterTempC = 135.0;
        emulsification = 0.52;
        batterTempC = 23.5;
        stage =
          "FR10 lifting 200 mm stainless pan of warm amber beurre noisette (135 °C) to mixer";
      } else if (subT < 8.6) {
        const pourU = clamp((subT - 2.2) / 6.4, 0, 1);
        panTiltRad = lerp(0.3, 1.02, smoothstep(pourU));
        const lipZ = lerp(
          geom.panBowlLipZUp[2] + 0.04,
          geom.panBowlLipZUp[2],
          smoothstep(clamp(pourU * 2.5, 0, 1)),
        );
        panPosZUp = vesselOriginFromLip(
          [geom.panBowlLipZUp[0], geom.panBowlLipZUp[1], lipZ],
          panTiltRad,
          geom.panLipLocalXZ,
        );
        butterPourRateGS = netBrownedButterG / 6.4;
        butterChargedG = netBrownedButterG * pourU;
        butterMassG = residueG + netBrownedButterG * (1 - pourU);
        butterTempC = lerp(135.0, 128.0, pourU);
        emulsification = lerp(0.52, 0.86, pourU);
        batterTempC = lerp(23.5, 38.8, pourU);
        stage = `Streaming warm beurre noisette into Speed 1 planetary fold (${butterChargedG.toFixed(0)} g / ${netBrownedButterG.toFixed(0)} g · ${batterTempC.toFixed(1)} °C)`;
      } else {
        const retU = smoothstep((subT - 8.6) / 2.4);
        const base = lerpVec3(panPourEndPos, hobPanZUp, retU);
        panPosZUp = [
          base[0],
          base[1],
          base[2] + Math.sin(retU * Math.PI) * 0.1,
        ];
        panTiltRad = lerp(1.02, 0, retU);
        butterChargedG = netBrownedButterG;
        butterMassG = residueG;
        butterTempC = 96.0;
        emulsification = 0.86;
        batterTempC = 38.8;
        stage =
          "150 g beurre noisette incorporated (8 g toasted residue retained in pan) · returning pan";
      }
      holding = "pan";
      fingerOpeningM = 0.007;
      wristPitchRad = 0.0;
      wristRollRad = -Math.PI / 2 - panTiltRad;
      toolZUp = panHandleTcp(panPosZUp, panTiltRad);
    } else {
      // STAGE 5: Final Speed 1 ribbon fold, stop speed dial, tilt mixer head open & park (51..60 s)
      const endT = clamp(at.elapsedS, 0, at.seconds);
      dryPosZUp = emptyScalePanZUp;
      tared = true;
      displayedG = 0;
      panDeflectionM = 0.0003;
      evaporatedG = targetEvapG;
      browningProgress = 1.0;
      dryChargedG = dryMixG;
      dryRemainingG = 0;
      whitesChargedG = eggWhitesG;
      whitesRemainingG = 0;
      butterChargedG = netBrownedButterG;
      butterMassG = residueG;
      butterTempC = 78.0;
      panPosZUp = hobPanZUp;
      panTiltRad = 0;

      if (endT < 6.1) {
        phase = "homogenize";
        const u = clamp(endT / 6.1, 0, 1);
        headTiltRad = 0;
        guardAngleRad = 0;
        bowlLiftM = 0;
        speedSetting = 1;
        rpm = 59;
        speedDialRad = 1.45;
        const omega = (rpm * 2 * Math.PI) / 60;
        this.orbitAngleRad += omega * this.dt;
        this.spinAngleRad = -4 * this.orbitAngleRad;
        emulsification = lerp(0.86, 1.0, u);
        batterTempC = lerp(38.8, 36.4, u);
        holding = "none";

        if (endT < 0.3) {
          const openU = smoothstep(endT / 0.3);
          toolZUp = panGraspTcp;
          wristPitchRad = 0.0;
          wristRollRad = -Math.PI / 2;
          fingerOpeningM = lerp(0.007, 0.024, openU);
        } else if (endT < 0.9) {
          const backU = smoothstep((endT - 0.3) / 0.6);
          toolZUp = lerpVec3(panGraspTcp, panPreTcp, backU);
          wristPitchRad = 0.0;
          wristRollRad = -Math.PI / 2;
          fingerOpeningM = 0.024;
        } else if (endT < 2.6) {
          const arcU = smoothstep((endT - 0.9) / 1.7);
          const base = lerpVec3(panPreTcp, speedDialHoverTcp, arcU);
          toolZUp = [
            base[0],
            base[1],
            base[2] + Math.sin(arcU * Math.PI) * 0.14,
          ];
          wristPitchRad = lerp(0.0, 0.35, arcU);
          wristRollRad = dialRoll;
          fingerOpeningM = lerp(0.024, 0.028, arcU);
        } else if (endT < 5.3) {
          toolZUp = speedDialHoverTcp;
          wristPitchRad = 0.35;
          wristRollRad = dialRoll;
          fingerOpeningM = 0.028;
        } else {
          const dialU = smoothstep((endT - 5.3) / 0.8);
          toolZUp = lerpVec3(speedDialHoverTcp, speedDialTouchTcp, dialU);
          wristPitchRad = lerp(0.35, dialPitch, dialU);
          wristRollRad = dialRoll;
          fingerOpeningM = lerp(
            0.028,
            0.017,
            smoothstep(clamp((dialU - 0.65) / 0.35, 0, 1)),
          );
          if (endT >= 5.9) {
            speedDialRad = lerp(1.45, 0.0, smoothstep((endT - 5.9) / 0.2));
          }
        }
        stage = `Final Speed 1 (59 RPM) ribbon fold · glossy golden financier batter (${Math.round(emulsification * 100)}% homogenized)`;
      } else {
        speedSetting = 0;
        rpm = 0;
        speedDialRad = 0;
        emulsification = 1.0;
        batterTempC = 36.2;
        holding = "none";

        if (endT < 6.7) {
          const u = smoothstep((endT - 6.1) / 0.6);
          headTiltRad = 0;
          guardAngleRad = 0;
          bowlLiftM = 0;
          toolZUp = lerpVec3(speedDialTouchTcp, headClearRightTcp, u);
          wristPitchRad = dialPitch;
          wristRollRad = dialRoll;
          fingerOpeningM = lerp(0.017, 0.028, smoothstep(clamp(u * 3, 0, 1)));
        } else if (endT < 7.2) {
          const u = smoothstep((endT - 6.7) / 0.5);
          headTiltRad = 0;
          guardAngleRad = 0;
          bowlLiftM = 0;
          toolZUp = lerpVec3(headClearRightTcp, headClosedTouchTcp, u);
          wristPitchRad = lerp(dialPitch, headClosedPitch, u);
          wristRollRad = lerp(dialRoll, 0, u);
          fingerOpeningM = lerp(0.028, 0.0, u);
        } else if (endT < 8.1) {
          const u = smoothstep((endT - 7.2) / 0.9);
          headTiltRad = lerp(0, 0.68, u);
          guardAngleRad = lerp(0, -1.65, u);
          bowlLiftM = lerp(0, -0.02, u);
          wristPitchRad = lerp(headClosedPitch, headOpenPitch, u);
          wristRollRad = 0;
          toolZUp = mixerHeadTouchTcp(headTiltRad, wristPitchRad);
          fingerOpeningM = 0.0;
        } else {
          const u = smoothstep((endT - 8.1) / 0.9);
          headTiltRad = 0.68;
          guardAngleRad = -1.65;
          bowlLiftM = -0.02;
          const base = lerpVec3(headOpenTouchTcp, homeParkZUp, u);
          toolZUp = [base[0], base[1], base[2] + Math.sin(u * Math.PI) * 0.06];
          wristPitchRad = lerp(headOpenPitch, homePitch, u);
          wristRollRad = 0;
          fingerOpeningM = lerp(0.0, 0.018, u);
        }

        const totalBatterG = Number(
          (dryMixG + eggWhitesG + netBrownedButterG).toFixed(1),
        );
        const mouldCavitiesYield = Math.floor(totalBatterG / 25);

        if (t >= FINANCIER_BATTER_STAGES.endS - 1e-6) {
          phase = "completed";
          stage = `Financier batter complete · ${totalBatterG} g glossy noisette batter (${mouldCavitiesYield} cavities @ 25 g)`;
          outcome = {
            kind: "completed",
            rawButterG,
            brownedButterG: netBrownedButterG,
            evaporatedWaterG: targetEvapG,
            panResidueG: residueG,
            dryMixG,
            eggWhitesG,
            totalBatterG,
            peakButterTempC: Number(this.peakButterTempC.toFixed(1)),
            finalBatterTempC: Number(batterTempC.toFixed(1)),
            emulsificationPct: 100,
            mouldCavitiesYield,
          };
        } else {
          phase = "homogenize";
          stage =
            "Stopping planetary drive · tilting mixer head open to release batter";
        }
      }
    }

    const bowlMassG = dryChargedG + whitesChargedG + butterChargedG;

    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(3)),
      hob: this.recipe.hob,
      tool: this.recipe.tool,
      phase,
      stage,
      scale: {
        displayedG: Number(displayedG.toFixed(1)),
        panDeflectionM: Number(panDeflectionM.toFixed(5)),
        tared,
        dryVesselOnScale,
      },
      induction: {
        powerKw: Number(powerKw.toFixed(2)),
        coilActive,
        panPosZUp,
        panTiltRad: Number(panTiltRad.toFixed(4)),
        butterMassG: Number(butterMassG.toFixed(1)),
        butterTempC: Number(butterTempC.toFixed(1)),
        evaporatedG: Number(evaporatedG.toFixed(1)),
        browningProgress: Number(browningProgress.toFixed(3)),
        foamIntensity: Number(foamIntensity.toFixed(3)),
        pouringRateGS: Number(butterPourRateGS.toFixed(1)),
      },
      mixer: {
        speedSetting,
        rpm,
        orbitAngleRad: Number(this.orbitAngleRad.toFixed(4)),
        spinAngleRad: Number(this.spinAngleRad.toFixed(4)),
        bowlLiftM: Number(bowlLiftM.toFixed(4)),
        guardAngleRad: Number(guardAngleRad.toFixed(4)),
        headTiltRad: Number(headTiltRad.toFixed(4)),
        speedDialRad: Number(speedDialRad.toFixed(4)),
        bowlMassG: Number(bowlMassG.toFixed(1)),
        dryChargedG: Number(dryChargedG.toFixed(1)),
        whitesChargedG: Number(whitesChargedG.toFixed(1)),
        butterChargedG: Number(butterChargedG.toFixed(1)),
        batterTempC: Number(batterTempC.toFixed(1)),
        emulsification: Number(emulsification.toFixed(3)),
      },
      dryVessel: {
        posZUp: dryPosZUp,
        tiltRad: Number(dryTiltRad.toFixed(4)),
        massG: Number(dryRemainingG.toFixed(1)),
        pouringRateGS: Number(dryPourRateGS.toFixed(1)),
      },
      whitesVessel: {
        posZUp: whitesPosZUp,
        tiltRad: Number(whitesTiltRad.toFixed(4)),
        massG: Number(whitesRemainingG.toFixed(1)),
        pouringRateGS: Number(whitesPourRateGS.toFixed(1)),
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
