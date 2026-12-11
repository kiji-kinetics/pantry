import {
  RecipePlayback,
  arcVec3,
  clamp,
  cobotSample,
  hobSurfaceOffsetZUp,
  lerp,
  lerpVec3,
  recipeStages,
  smoothstep,
  stageAt,
  stageSpan,
  tiltPointZUp,
  vesselOriginFromLip,
} from "../recipe-playback";

/** The stages of the playback (Refactor 18, step 16B). */
const BLACK_SESAME_STAGES = recipeStages([
  ["grind-sesame", 12],
  ["cook-slurry", 12],
  ["blend-standardize", 14],
  ["cold-carrier-transfer", 10],
  ["heated-mixer-service", 12],
]);

export type BlackSesameHobModel =
  "maruzen" | "vollrath" | "panasonic-kz-ck1402" | "rinnai-rsb-150pj";
export type BlackSesameRoastMode = "skip" | "refresh";
export type BlackSesameCheck =
  "none" | "overweight-unreconciled" | "enclosure-interlock";

export type BlackSesameCobotRecipeConfig = Readonly<{
  hob: BlackSesameHobModel;
  roast: BlackSesameRoastMode;
  sesameG: number;
  waterG: number;
  riceFlourG: number;
  sugarG: number;
  saltG: number;
  milkPerDrinkG: number;
  concentratePerDrinkG: number;
  check: BlackSesameCheck;
}>;

export const DEFAULT_BLACK_SESAME_COBOT_RECIPE: BlackSesameCobotRecipeConfig = {
  hob: "maruzen",
  roast: "skip",
  sesameG: 220,
  waterG: 400,
  riceFlourG: 20,
  sugarG: 120,
  saltG: 2,
  milkPerDrinkG: 210,
  concentratePerDrinkG: 76,
  check: "none",
};

export type BlackSesameCobotPhase =
  | "grind-sesame"
  | "cook-slurry"
  | "blend-standardize"
  | "cold-carrier-transfer"
  | "heated-mixer-service"
  | "completed"
  | "failed";

export type BlackSesameCobotOutcome =
  | Readonly<{
      kind: "completed";
      sesameGroundG: number;
      cookedSlurryG: number;
      evaporatedSteamG: number;
      waterTopUpG: number;
      standardizedConcentrateG: number;
      bottleAMassG: number;
      bottleBMassG: number;
      portionsYield: number;
      servedDrinkG: number;
      servedDrinkTempC: number;
      refrigeratorTempC: number;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
    }>;

export type BlackSesameCobotSample = Readonly<{
  step: number;
  timeS: number;
  hob: BlackSesameHobModel;
  roast: BlackSesameRoastMode;
  phase: BlackSesameCobotPhase;
  stage: string;
  grinder: Readonly<{
    loadIndex: 1 | 2 | 3 | 4;
    rpm: number;
    bladeAngleRad: number;
    coverSeated: boolean;
    coverLiftM: number;
    sesameGroundG: number;
  }>;
  induction: Readonly<{
    powerKw: number;
    coilActive: boolean;
    panPosZUp: readonly [number, number, number];
    panTiltRad: number;
    slurryMassG: number;
    slurryTempC: number;
    evaporatedG: number;
    pouringRateGS: number;
  }>;
  blender: Readonly<{
    rpm: number;
    bladeAngleRad: number;
    enclosureDoorAngleRad: number;
    containerPosZUp: readonly [number, number, number];
    lidSeated: boolean;
    containerMassG: number;
    concentrateTempC: number;
    homogenization: number;
  }>;
  scale: Readonly<{
    displayedG: number;
    panDeflectionM: number;
    waterTopUpG: number;
    standardizedMassG: number;
  }>;
  coldCarrier: Readonly<{
    carrierPosZUp: readonly [number, number, number];
    bottleAMassG: number;
    bottleBMassG: number;
    cabinetTempC: number;
    rightDoorAngleRad: number;
    storedInRefrigerator: boolean;
  }>;
  milkMixer: Readonly<{
    jugPosZUp: readonly [number, number, number];
    jugTiltRad: number;
    stirrerRpm: number;
    stirrerAngleRad: number;
    concentrateDosedG: number;
    milkDosedG: number;
    drinkMassG: number;
    drinkTempC: number;
    pouringRateGS: number;
    servedCupG: number;
  }>;
  cobot: Readonly<{
    toolZUp: readonly [number, number, number];
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding:
      | "grinder-bowl"
      | "slurry-pan"
      | "vitamix-container"
      | "cold-carrier"
      | "severin-jug"
      | "none";
  }>;
  outcome: BlackSesameCobotOutcome | null;
}>;

type Vec3 = readonly [number, number, number];

/**
 * Shared Z-up workcell geometry calibrated to the loaded GLB meshes
 * (Waring WSG60, Maruzen/Vollrath/Panasonic/Rinnai hobs, Vitamix Quiet One,
 * Ohaus Ranger 3000, Hoshizaki RT-120SNJ, Severin SM 3587, and FAIRINO FR10).
 */
export const BLACK_SESAME_GEOMETRY = {
  robotBaseZUp: [0.06, 0.5, 0.0] as Vec3,
  wsgRootXY: [-0.52, -0.18] as readonly [number, number],
  wsgCoverTopZUp: [-0.52, -0.165, 0.292] as Vec3,
  hobRootXY: [-0.22, -0.18] as readonly [number, number],
  panHandleLocalXYZ: [-0.174, 0, 0.038] as Vec3,
  panLipLocalXZ: [0.095, 0.052] as readonly [number, number],
  vitamixRootXY: [0.08, -0.2] as readonly [number, number],
  vitamixContainerHomeZUp: [0.071, -0.197, 0.173] as Vec3,
  vitamixHandleLocalXYZ: [0.078, -0.028, 0.155] as Vec3,
  vitamixMouthZUp: [0.071, -0.197, 0.435] as Vec3,
  scaleRootXY: [0.36, -0.08] as readonly [number, number],
  scalePanZUp: [0.36, -0.042, 0.117] as Vec3,
  coldStagingZUp: [0.36, -0.355, 0.0] as Vec3,
  carrierHandleLocalZ: 0.145,
  hoshizakiShelfZUp: [0.38, -0.34, -0.3] as Vec3,
  severinRootXY: [0.58, -0.18] as readonly [number, number],
  severinJugHomeZUp: [0.58, -0.18, 0.176] as Vec3,
  severinHandleLocalXYZ: [0.112, 0, 0.025] as Vec3,
  severinLipLocalXZ: [-0.075, 0.071] as readonly [number, number],
  serviceCupXY: [0.58, -0.36] as readonly [number, number],
  serviceCupPourLipZUp: [0.582, -0.36, 0.155] as Vec3,
} as const;

/** World Z-up position of the Vitamix bowed silver enclosure handle at `doorAngleRad`. */
function vitamixDoorHandleZUp(doorAngleRad: number): Vec3 {
  const dy = 0.264 - 0.367;
  const dz = 0.139 - -0.086;
  const c = Math.cos(doorAngleRad);
  const s = Math.sin(doorAngleRad);
  const yYup = 0.367 + dy * c + dz * s;
  const zYup = -0.086 - dy * s + dz * c;
  return [
    BLACK_SESAME_GEOMETRY.vitamixRootXY[0],
    BLACK_SESAME_GEOMETRY.vitamixRootXY[1] - zYup,
    yYup,
  ];
}

/** World Z-up grip point on the Hoshizaki right horizontal door handle at `doorAngleRad`. */
function hoshizakiRightHandleZUp(doorAngleRad: number): Vec3 {
  // Hinge in Hoshizaki local Y-up: (0.551, 0.440, 0.271); handle grip on right bar (X=[0.233,0.450]): (0.395, 0.717, 0.315)
  // Hoshizaki root in Three Y-up: (0.05, -0.82, 0.16); door rotates by +doorAngleRad around Y.
  const dx = 0.395 - 0.551;
  const dz = 0.315 - 0.271;
  const c = Math.cos(doorAngleRad);
  const s = Math.sin(doorAngleRad);
  const xLocal = 0.551 + dx * c + dz * s;
  const zLocal = 0.271 - dx * s + dz * c;
  return [0.05 + xLocal, -(0.16 + zLocal), -0.82 + 0.717];
}

export type BlackSesameTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function blackSesameTimelineStages(): readonly BlackSesameTimelineStage[] {
  return [
    {
      id: "grind-sesame",
      label: "1 · Waring WSG60 4 × 55 g sesame grind",
      ...stageSpan(BLACK_SESAME_STAGES, "grind-sesame", "grind-sesame"),
    },
    {
      id: "cook-slurry",
      label: "2 · 542 g rice-flour sweet slurry cook",
      ...stageSpan(BLACK_SESAME_STAGES, "cook-slurry", "cook-slurry"),
    },
    {
      id: "blend-standardize",
      label: "3 · Vitamix Quiet One blend & 760 g Ohaus tare",
      ...stageSpan(
        BLACK_SESAME_STAGES,
        "blend-standardize",
        "blend-standardize",
      ),
    },
    {
      id: "cold-carrier-transfer",
      label: "4 · FR10 cold-carrier transfer to Hoshizaki 3 °C",
      ...stageSpan(
        BLACK_SESAME_STAGES,
        "cold-carrier-transfer",
        "cold-carrier-transfer",
      ),
    },
    {
      id: "heated-mixer-service",
      label: "5 · Severin SM 3587 76 g + 210 g milk service",
      ...stageSpan(
        BLACK_SESAME_STAGES,
        "heated-mixer-service",
        "heated-mixer-service",
      ),
    },
  ];
}

/**
 * Deterministic mass-balance, thermal, and kinematic simulation engine for the
 * Plan 61B Black Sesame Milk 3D Cobot workcell:
 * - Waring WSG60 spice grinder (4 × 55 g pulse loads = 220 g black sesame)
 * - Maruzen MIH-02C / Vollrath 59500P induction slurry cooking (400 g water +
 *   20 g rice flour + 120 g sugar + 2 g salt)
 * - Vitamix The Quiet One concentrate blending + 760 g standardization on
 *   Ohaus Ranger 3000 scale
 * - FAIRINO FR10 covered cold-container carrier transfer (2 × 380 g bottles)
 *   into Hoshizaki RT-120SNJ refrigerated worktop (3.0 °C)
 * - Severin SM 3587 Spuma 700 Plus heated drink service (76 g concentrate +
 *   210 g milk = 286 g at 65 °C)
 */
export class BlackSesameCobotSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<BlackSesameCobotSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;
  private grinderBladeRad = 0;
  private blenderBladeRad = 0;
  private stirrerAngleRad = 0;

  constructor(private readonly recipe: BlackSesameCobotRecipeConfig) {}

  initialSample(): BlackSesameCobotSample {
    return this.computeSample(0);
  }

  stepBatch(steps: number): readonly BlackSesameCobotSample[] {
    return this.playback.stepBatch(steps);
  }

  private sampleAt(step: number): BlackSesameCobotSample {
    this.stepCount = step;
    return this.computeSample(step * this.dt);
  }

  private computeSample(t: number): BlackSesameCobotSample {
    const G = BLACK_SESAME_GEOMETRY;
    const hobOff = hobSurfaceOffsetZUp(this.recipe.hob);
    const hobPanZUp: Vec3 = [
      G.hobRootXY[0] + hobOff[0],
      G.hobRootXY[1] + hobOff[1],
      hobOff[2],
    ];
    const homeParkZUp: Vec3 = [0.06, 0.08, 0.44];
    const wsgCoverRestTcp: Vec3 = G.wsgCoverTopZUp;
    const panHobHandleTcp = tiltPointZUp(hobPanZUp, 0, G.panHandleLocalXYZ);
    const vitamixDoorClosedTcp = vitamixDoorHandleZUp(0);
    const vitamixDoorOpenTcp = vitamixDoorHandleZUp(1.83);
    const vitamixHomeHandleTcp: Vec3 = [
      G.vitamixContainerHomeZUp[0] + G.vitamixHandleLocalXYZ[0],
      G.vitamixContainerHomeZUp[1] + G.vitamixHandleLocalXYZ[1],
      G.vitamixContainerHomeZUp[2] + G.vitamixHandleLocalXYZ[2],
    ];
    const vitamixScaleHandleTcp: Vec3 = [
      G.scalePanZUp[0] + G.vitamixHandleLocalXYZ[0],
      G.scalePanZUp[1] + G.vitamixHandleLocalXYZ[1],
      G.scalePanZUp[2] + G.vitamixHandleLocalXYZ[2],
    ];
    const carrierStageHandleTcp: Vec3 = [
      G.coldStagingZUp[0],
      G.coldStagingZUp[1],
      G.coldStagingZUp[2] + G.carrierHandleLocalZ,
    ];
    const carrierShelfHandleTcp: Vec3 = [
      G.hoshizakiShelfZUp[0],
      G.hoshizakiShelfZUp[1],
      G.hoshizakiShelfZUp[2] + G.carrierHandleLocalZ,
    ];
    const severinHomeHandleTcp = tiltPointZUp(
      G.severinJugHomeZUp,
      0,
      G.severinHandleLocalXYZ,
    );

    const sesameTotalG = this.recipe.sesameG;
    const rawSlurryG =
      this.recipe.waterG +
      this.recipe.riceFlourG +
      this.recipe.sugarG +
      this.recipe.saltG;
    const evapTargetG = 12.0;
    const residueAndSpillG = 10.0;
    const cookedSlurryG = rawSlurryG - evapTargetG;
    const blendedPreTopUpG = sesameTotalG + cookedSlurryG - residueAndSpillG; // 740 g
    const targetStandardG = 760.0;
    const waterTopUpTargetG = Math.max(0, targetStandardG - blendedPreTopUpG); // 20 g
    const concentratePerDrinkG = this.recipe.concentratePerDrinkG;
    const milkPerDrinkG = this.recipe.milkPerDrinkG;
    const totalDrinkG = concentratePerDrinkG + milkPerDrinkG; // 286 g

    let phase: BlackSesameCobotPhase = "grind-sesame";
    let stage =
      "Prepared Black Sesame Milk bench · Waring WSG60, Maruzen hob, Vitamix Quiet One, Ohaus scale, Hoshizaki RT-120SNJ & Severin SM 3587";

    let loadIndex: 1 | 2 | 3 | 4 = 1;
    let grinderRpm = 0;
    let coverSeated = true;
    let coverLiftM = 0;
    let sesameGroundG = 0;

    let powerKw = 0;
    let coilActive = false;
    let panPosZUp: Vec3 = hobPanZUp;
    let panTiltRad = 0;
    let slurryMassG = rawSlurryG;
    let slurryTempC = 24.0;
    let evaporatedG = 0;
    let slurryPourRateGS = 0;

    let blenderRpm = 0;
    let enclosureDoorAngleRad = 0;
    let containerPosZUp: Vec3 = G.vitamixContainerHomeZUp;
    let lidSeated = true;
    let containerMassG = 0;
    let concentrateTempC = 24.0;
    let homogenization = 0;

    let displayedG = 0;
    let panDeflectionM = 0.0002;
    let waterTopUpG = 0;
    let standardizedMassG = 0;

    let carrierPosZUp: Vec3 = G.coldStagingZUp;
    let bottleAMassG = 0;
    let bottleBMassG = 0;
    const cabinetTempC = 3.0;
    let rightDoorAngleRad = 0;
    let storedInRefrigerator = false;

    let jugPosZUp: Vec3 = G.severinJugHomeZUp;
    let jugTiltRad = 0;
    let stirrerRpm = 0;
    let concentrateDosedG = 0;
    let milkDosedG = 0;
    let drinkMassG = 0;
    let drinkTempC = 6.0;
    let drinkPourRateGS = 0;
    let servedCupG = 0;

    let toolZUp: Vec3 = homeParkZUp;
    let wristYawRad = -Math.PI / 2;
    let wristPitchRad = 0.55;
    let wristRollRad = 0;
    let fingerOpeningM = 0.028;
    let holding:
      | "grinder-bowl"
      | "slurry-pan"
      | "vitamix-container"
      | "cold-carrier"
      | "severin-jug"
      | "none" = "none";
    let outcome: BlackSesameCobotOutcome | null = null;

    const at = stageAt(BLACK_SESAME_STAGES, t);
    if (t <= 0.0001) {
      this.grinderBladeRad = 0;
      this.blenderBladeRad = 0;
      this.stirrerAngleRad = 0;
    } else if (at.id === "grind-sesame") {
      // STAGE 1: Waring WSG60 4 × 55 g pulse grinding (0..12 s)
      phase = "grind-sesame";
      const u = clamp(at.progress, 0, 1);
      const rawIdx = Math.min(4, Math.floor(u * 4) + 1);
      loadIndex = (
        rawIdx === 1 ? 1 : rawIdx === 2 ? 2 : rawIdx === 3 ? 3 : 4
      ) as 1 | 2 | 3 | 4;
      const loadU = (u * 4) % 1;
      const pulsing = loadU > 0.2 && loadU < 0.82;
      coverSeated = pulsing;
      grinderRpm = pulsing ? 18500 : 0;
      this.grinderBladeRad +=
        ((grinderRpm * 2 * Math.PI) / 60) * this.dt * 0.08;
      sesameGroundG = Number((sesameTotalG * u).toFixed(1));

      // Smooth cover lift between loads once cobot arrives
      if (t < 1.8) {
        const s = smoothstep(t / 1.8);
        coverLiftM = 0;
        toolZUp = arcVec3(homeParkZUp, wsgCoverRestTcp, t / 1.8, 0.06);
        wristPitchRad = lerp(0.55, 1.18, s);
        fingerOpeningM = lerp(0.028, 0.02, s);
        holding = s > 0.85 ? "grinder-bowl" : "none";
      } else {
        let liftFrac = 0;
        if (loadU < 0.2) {
          liftFrac = 1 - smoothstep(loadU / 0.2);
        } else if (loadU > 0.82) {
          liftFrac = smoothstep((loadU - 0.82) / 0.18);
        }
        // Set cover back down smoothly at the end of load 4
        if (u > 0.94) {
          liftFrac *= 1 - smoothstep((u - 0.94) / 0.06);
        }
        coverLiftM = liftFrac * 0.045;
        coverSeated = coverLiftM < 0.008;
        toolZUp = [
          wsgCoverRestTcp[0],
          wsgCoverRestTcp[1],
          wsgCoverRestTcp[2] + coverLiftM,
        ];
        wristPitchRad = 1.18;
        fingerOpeningM = 0.02;
        holding = "grinder-bowl";
      }

      coilActive = true;
      powerKw =
        this.recipe.hob === "maruzen"
          ? 1.6
          : this.recipe.hob === "vollrath"
            ? 1.5
            : this.recipe.hob === "rinnai-rsb-150pj"
              ? 2.2
              : 1.2;
      slurryTempC = lerp(24.0, 68.0, u);
      const roastNote =
        this.recipe.roast === "refresh" ? "160 °C refreshed seeds · " : "";
      stage = `Waring WSG60 pulse load ${loadIndex}/4 (${(sesameTotalG / 4).toFixed(0)} g) · ${roastNote}${sesameGroundG.toFixed(0)} / ${sesameTotalG} g milled`;
    } else if (at.id === "cook-slurry") {
      // STAGE 2: Cook 542 g sweet rice-flour slurry on hob & pour into Vitamix (12..24 s)
      phase = "cook-slurry";
      sesameGroundG = sesameTotalG;
      const u = clamp(at.progress, 0, 1);

      if (u < 0.55) {
        const sub = u / 0.55;
        coilActive = true;
        powerKw =
          this.recipe.hob === "maruzen"
            ? 2.0
            : this.recipe.hob === "vollrath"
              ? 1.8
              : this.recipe.hob === "rinnai-rsb-150pj"
                ? 5.23
                : 1.4;
        slurryTempC = lerp(68.0, 96.0, smoothstep(sub));
        evaporatedG = lerp(0, evapTargetG, sub);
        slurryMassG = rawSlurryG - evaporatedG;
        containerMassG = lerp(0, sesameTotalG, smoothstep(sub));

        if (sub < 0.32) {
          // Release WSG cover and reach smoothly to Vitamix front enclosure handle
          const s = sub / 0.32;
          enclosureDoorAngleRad = 0;
          toolZUp = arcVec3(wsgCoverRestTcp, vitamixDoorClosedTcp, s, 0.14);
          wristPitchRad = lerp(1.18, 0.35, smoothstep(s));
          fingerOpeningM = lerp(0.026, 0.008, smoothstep(s));
          holding = "none";
        } else if (sub < 0.74) {
          // Swing Vitamix acoustic enclosure door open 0 -> 1.83 rad tracking handle 1:1
          const s = smoothstep((sub - 0.32) / 0.42);
          enclosureDoorAngleRad = lerp(0, 1.83, s);
          lidSeated = s < 0.7;
          toolZUp = vitamixDoorHandleZUp(enclosureDoorAngleRad);
          wristPitchRad = lerp(0.35, -0.35, s);
          fingerOpeningM = 0.008;
          holding = "grinder-bowl";
        } else {
          // Release open Vitamix door handle and reach cleanly to slurry pan handle on hob
          const s = (sub - 0.74) / 0.26;
          enclosureDoorAngleRad = 1.83;
          lidSeated = false;
          toolZUp = arcVec3(vitamixDoorOpenTcp, panHobHandleTcp, s, 0.06);
          wristPitchRad = lerp(-0.35, 0.42, smoothstep(s));
          fingerOpeningM = lerp(0.026, 0.005, smoothstep(s));
          holding = s > 0.8 ? "slurry-pan" : "none";
        }
        stage = `Cooking ${rawSlurryG} g rice-flour sweet slurry (${slurryTempC.toFixed(0)} °C · ${evaporatedG.toFixed(1)} g steam) · charging 220 g milled sesame into Vitamix`;
      } else {
        const sub = (u - 0.55) / 0.45;
        coilActive = false;
        powerKw = 0;
        evaporatedG = evapTargetG;
        slurryTempC = lerp(96.0, 88.0, sub);
        enclosureDoorAngleRad = 1.83;
        lidSeated = false;
        holding = "slurry-pan";
        fingerOpeningM = 0.005;

        const panPourStartPos = vesselOriginFromLip(
          G.vitamixMouthZUp,
          0,
          G.panLipLocalXZ,
        );
        const maxPourTilt = 0.78;
        if (sub < 0.32) {
          // Lift slurry pan smoothly from hob to above Vitamix mouth
          const s = sub / 0.32;
          panPosZUp = arcVec3(hobPanZUp, panPourStartPos, s, 0.08);
          panTiltRad = 0;
          slurryMassG = cookedSlurryG;
          containerMassG = sesameTotalG;
        } else if (sub < 0.78) {
          // Tilt pan smoothly around its +X spout lip directly over Vitamix mouth
          const s = smoothstep((sub - 0.32) / 0.46);
          panTiltRad = lerp(0, maxPourTilt, s);
          panPosZUp = vesselOriginFromLip(
            G.vitamixMouthZUp,
            panTiltRad,
            G.panLipLocalXZ,
          );
          const pouredSlurryG = (cookedSlurryG - residueAndSpillG) * s;
          slurryMassG = Math.max(
            residueAndSpillG,
            cookedSlurryG - pouredSlurryG,
          );
          slurryPourRateGS = s > 0.06 && s < 0.96 ? 110 : 0;
          containerMassG = sesameTotalG + pouredSlurryG;
        } else {
          // Level pan and return it cleanly onto the hob surface
          const s = (sub - 0.78) / 0.22;
          const levelU = smoothstep(Math.min(1, s * 2.2));
          panTiltRad = lerp(maxPourTilt, 0, levelU);
          const fromPos = vesselOriginFromLip(
            G.vitamixMouthZUp,
            panTiltRad,
            G.panLipLocalXZ,
          );
          panPosZUp =
            s < 0.4
              ? fromPos
              : arcVec3(panPourStartPos, hobPanZUp, (s - 0.4) / 0.6, 0.06);
          slurryMassG = residueAndSpillG;
          containerMassG = blendedPreTopUpG;
        }
        toolZUp = tiltPointZUp(panPosZUp, panTiltRad, G.panHandleLocalXYZ);
        wristPitchRad = 0.42;
        wristRollRad = -panTiltRad;
        stage = `FR10 streaming ${cookedSlurryG.toFixed(0)} g cooked rice-flour slurry into Vitamix Advance container (${containerMassG.toFixed(0)} g)`;
      }
    } else if (at.id === "blend-standardize") {
      // STAGE 3: Vitamix The Quiet One high-shear blending & 760 g standardization on Ohaus scale (24..38 s)
      phase = "blend-standardize";
      sesameGroundG = sesameTotalG;
      evaporatedG = evapTargetG;
      slurryMassG = residueAndSpillG;
      const u = clamp(at.progress, 0, 1);

      if (u < 0.55) {
        const sub = u / 0.55;
        if (sub < 0.16) {
          // Release pan handle and reach to open Vitamix door handle
          const s = sub / 0.16;
          enclosureDoorAngleRad = 1.83;
          lidSeated = s > 0.5;
          toolZUp = arcVec3(panHobHandleTcp, vitamixDoorOpenTcp, s, 0.08);
          wristPitchRad = lerp(0.42, -0.35, smoothstep(s));
          fingerOpeningM = lerp(0.026, 0.008, smoothstep(s));
        } else if (sub < 0.36) {
          // Pull acoustic enclosure door shut 1.83 -> 0 rad
          const s = smoothstep((sub - 0.16) / 0.2);
          enclosureDoorAngleRad = lerp(1.83, 0, s);
          toolZUp = vitamixDoorHandleZUp(enclosureDoorAngleRad);
          wristPitchRad = lerp(-0.35, 0.35, s);
          fingerOpeningM = 0.008;
        } else {
          // Retract safely to home hover while Vitamix blends at 14,500 RPM
          const parkU = smoothstep(Math.min(1, (sub - 0.36) / 0.25));
          enclosureDoorAngleRad =
            this.recipe.check === "enclosure-interlock" && sub > 0.45
              ? 0.85
              : 0;
          toolZUp = lerpVec3(vitamixDoorClosedTcp, homeParkZUp, parkU);
          wristPitchRad = lerp(0.35, 0.55, parkU);
          fingerOpeningM = lerp(0.012, 0.028, parkU);
        }

        if (this.recipe.check === "enclosure-interlock" && sub > 0.5) {
          phase = "failed";
          blenderRpm = 0;
          const reason =
            "Vitamix The Quiet One acoustic enclosure door opened during high-shear cycle; safety interlock halted blending.";
          stage = reason;
          outcome = { kind: "failed", reason };
        } else {
          blenderRpm = sub > 0.36 ? 14500 : 0;
          this.blenderBladeRad +=
            ((blenderRpm * 2 * Math.PI) / 60) * this.dt * 0.08;
          containerMassG = blendedPreTopUpG;
          homogenization = smoothstep(Math.max(0, (sub - 0.36) / 0.64));
          concentrateTempC = lerp(74.0, 52.0, sub);
          stage = `Vitamix The Quiet One blending at ${blenderRpm} RPM (${Math.round(homogenization * 100)}% glossy emulsion)`;
        }
      } else {
        const sub = (u - 0.55) / 0.45;
        homogenization = 1.0;

        if (sub < 0.16) {
          // Reach from home hover to closed Vitamix door handle
          const s = sub / 0.16;
          enclosureDoorAngleRad = 0;
          toolZUp = lerpVec3(homeParkZUp, vitamixDoorClosedTcp, smoothstep(s));
          wristPitchRad = lerp(0.55, 0.35, smoothstep(s));
          fingerOpeningM = lerp(0.028, 0.008, smoothstep(s));
        } else if (sub < 0.36) {
          // Open Vitamix acoustic enclosure door 0 -> 1.83 rad
          const s = smoothstep((sub - 0.16) / 0.2);
          enclosureDoorAngleRad = lerp(0, 1.83, s);
          toolZUp = vitamixDoorHandleZUp(enclosureDoorAngleRad);
          wristPitchRad = lerp(0.35, -0.35, s);
          fingerOpeningM = 0.008;
        } else if (sub < 0.52) {
          // Release door handle and grip Vitamix Advance container +X handle
          const s = (sub - 0.36) / 0.16;
          enclosureDoorAngleRad = 1.83;
          toolZUp = arcVec3(vitamixDoorOpenTcp, vitamixHomeHandleTcp, s, 0.04);
          wristPitchRad = lerp(-0.35, 0.35, smoothstep(s));
          fingerOpeningM = lerp(0.026, 0.006, smoothstep(s));
          holding = s > 0.8 ? "vitamix-container" : "none";
        } else if (sub < 0.78) {
          // Lift actual Vitamix container cleanly onto Ohaus Ranger 3000 scale pan
          const s = (sub - 0.52) / 0.26;
          enclosureDoorAngleRad = 1.83;
          containerPosZUp = arcVec3(
            G.vitamixContainerHomeZUp,
            G.scalePanZUp,
            s,
            0.12,
          );
          toolZUp = [
            containerPosZUp[0] + G.vitamixHandleLocalXYZ[0],
            containerPosZUp[1] + G.vitamixHandleLocalXYZ[1],
            containerPosZUp[2] + G.vitamixHandleLocalXYZ[2],
          ];
          wristPitchRad = 0.35;
          fingerOpeningM = 0.006;
          holding = "vitamix-container";
        } else {
          // Seated on Ohaus scale pan during water top-up standardization
          enclosureDoorAngleRad = 1.83;
          containerPosZUp = G.scalePanZUp;
          toolZUp = vitamixScaleHandleTcp;
          wristPitchRad = 0.35;
          fingerOpeningM = 0.008;
          holding = "vitamix-container";
        }

        const onScale = sub >= 0.72;
        const stdU = clamp((sub - 0.72) / 0.28, 0, 1);
        if (this.recipe.check === "overweight-unreconciled") {
          waterTopUpG = onScale ? 28.0 : 0;
          standardizedMassG = onScale ? 762.0 : blendedPreTopUpG;
          displayedG = onScale ? standardizedMassG : 0;
          panDeflectionM = onScale ? 0.0022 : 0.0002;
          if (sub >= 0.85) {
            phase = "failed";
            const reason =
              "Concentrate mass balance refused: 762.0 g measured on Ohaus Ranger 3000 exceeds 760.0 g target without excess disposition.";
            stage = reason;
            outcome = { kind: "failed", reason };
          } else {
            stage = `Weighing concentrate on Ohaus Ranger 3000 (${displayedG.toFixed(1)} g > 760.0 g limit)`;
          }
        } else {
          waterTopUpG = Number(
            (waterTopUpTargetG * smoothstep(stdU)).toFixed(1),
          );
          standardizedMassG = Number(
            (blendedPreTopUpG + waterTopUpG).toFixed(1),
          );
          displayedG = onScale ? standardizedMassG : 0;
          panDeflectionM = onScale
            ? 0.0002 + (displayedG / 1000) * 0.0022
            : 0.0002;
          containerMassG = standardizedMassG;
          concentrateTempC = lerp(52.0, 18.0, sub);
          stage = `Ohaus Ranger 3000 standardization: +${waterTopUpG.toFixed(1)} g water top-up → ${standardizedMassG.toFixed(1)} g concentrate`;
        }
      }
    } else if (at.id === "cold-carrier-transfer") {
      // STAGE 4: Fill 2 × 380 g bottles & FAIRINO FR10 cold-carrier transfer into Hoshizaki RT-120SNJ (38..48 s)
      phase = "cold-carrier-transfer";
      sesameGroundG = sesameTotalG;
      evaporatedG = evapTargetG;
      slurryMassG = residueAndSpillG;
      homogenization = 1.0;
      waterTopUpG = waterTopUpTargetG;
      standardizedMassG = targetStandardG;
      displayedG = targetStandardG;
      concentrateTempC = 4.0;
      enclosureDoorAngleRad = 1.83;

      const u = clamp(at.progress, 0, 1);
      const doorOpenRad = 1.02;
      const benchFrontClearTcp: Vec3 = [0.38, -0.48, 0.14];
      const fridgeHandleClosedTcp = hoshizakiRightHandleZUp(0);
      const fridgeHandleOpenTcp = hoshizakiRightHandleZUp(doorOpenRad);
      const carrierFrontHighPos: Vec3 = [0.38, -0.48, 0.04];
      const carrierFrontLowPos: Vec3 = [0.38, -0.48, -0.3];
      const carrierFrontHighTcp: Vec3 = [
        carrierFrontHighPos[0],
        carrierFrontHighPos[1],
        carrierFrontHighPos[2] + G.carrierHandleLocalZ,
      ];

      if (u < 0.2) {
        // Return Vitamix container from scale back to blender base while filling carrier bottles
        const s = u / 0.2;
        bottleAMassG = Number((380 * smoothstep(s)).toFixed(1));
        bottleBMassG = Number((380 * smoothstep(s)).toFixed(1));
        containerMassG = Math.max(
          0,
          targetStandardG - bottleAMassG - bottleBMassG,
        );
        containerPosZUp = arcVec3(
          G.scalePanZUp,
          G.vitamixContainerHomeZUp,
          s,
          0.1,
        );
        toolZUp = [
          containerPosZUp[0] + G.vitamixHandleLocalXYZ[0],
          containerPosZUp[1] + G.vitamixHandleLocalXYZ[1],
          containerPosZUp[2] + G.vitamixHandleLocalXYZ[2],
        ];
        wristPitchRad = 0.35;
        fingerOpeningM = 0.006;
        holding = "vitamix-container";
        stage =
          "Bottling 2 × 380 g released concentrate lots (bottle-a, bottle-b) into covered cold-container carrier";
      } else if (u < 0.34) {
        // Reach smoothly over bench front edge down to Hoshizaki right door handle (no yaw flip!)
        const s = (u - 0.2) / 0.14;
        bottleAMassG = 380;
        bottleBMassG = 380;
        containerMassG = 0;
        if (s < 0.5) {
          const p = smoothstep(s / 0.5);
          toolZUp = arcVec3(
            vitamixHomeHandleTcp,
            benchFrontClearTcp,
            s / 0.5,
            0.12,
          );
          wristPitchRad = lerp(0.35, 1.46, p);
          fingerOpeningM = 0.024;
        } else {
          const p = smoothstep((s - 0.5) / 0.5);
          toolZUp = lerpVec3(benchFrontClearTcp, fridgeHandleClosedTcp, p);
          wristPitchRad = 1.46;
          fingerOpeningM = lerp(0.024, 0.008, p);
        }
        stage =
          "FR10 reaching over front edge to unlatch Hoshizaki RT-120SNJ right door";
      } else if (u < 0.46) {
        // Swing Hoshizaki right door open 0 -> 1.28 rad tracking handle arc
        const s = smoothstep((u - 0.34) / 0.12);
        bottleAMassG = 380;
        bottleBMassG = 380;
        rightDoorAngleRad = lerp(0, doorOpenRad, s);
        toolZUp = hoshizakiRightHandleZUp(rightDoorAngleRad);
        wristPitchRad = 1.46;
        fingerOpeningM = 0.008;
        stage = "Opening Hoshizaki RT-120SNJ right door (3.0 °C cold shelf)";
      } else if (u < 0.58) {
        // Rise clear of door & bench edge and grip cold carrier handle arch on bench
        const s = (u - 0.46) / 0.12;
        bottleAMassG = 380;
        bottleBMassG = 380;
        rightDoorAngleRad = doorOpenRad;
        if (s < 0.5) {
          const p = smoothstep(s / 0.5);
          toolZUp = lerpVec3(fridgeHandleOpenTcp, benchFrontClearTcp, p);
          wristPitchRad = 1.46;
          fingerOpeningM = 0.026;
        } else {
          const p = smoothstep((s - 0.5) / 0.5);
          toolZUp = lerpVec3(benchFrontClearTcp, carrierStageHandleTcp, p);
          wristPitchRad = lerp(1.46, 1.15, p);
          fingerOpeningM = lerp(0.026, 0.006, p);
        }
        holding = s > 0.9 ? "cold-carrier" : "none";
        stage = "FR10 grasping covered cold-container carrier (2 × 380 g)";
      } else if (u < 0.82) {
        // Lift cold carrier clear of bench front edge, lower in front of fridge, tuck onto upper shelf
        const s = (u - 0.58) / 0.24;
        bottleAMassG = 380;
        bottleBMassG = 380;
        rightDoorAngleRad = doorOpenRad;
        holding = "cold-carrier";
        fingerOpeningM = 0.006;
        if (s < 0.34) {
          const p = s / 0.34;
          carrierPosZUp = arcVec3(
            G.coldStagingZUp,
            carrierFrontHighPos,
            p,
            0.05,
          );
          wristPitchRad = lerp(1.15, 1.48, smoothstep(p));
        } else if (s < 0.68) {
          const p = smoothstep((s - 0.34) / 0.34);
          carrierPosZUp = lerpVec3(carrierFrontHighPos, carrierFrontLowPos, p);
          wristPitchRad = lerp(1.48, 1.54, p);
        } else {
          const p = smoothstep((s - 0.68) / 0.32);
          carrierPosZUp = lerpVec3(carrierFrontLowPos, G.hoshizakiShelfZUp, p);
          wristPitchRad = lerp(1.54, 1.94, p);
        }
        toolZUp = [
          carrierPosZUp[0],
          carrierPosZUp[1],
          carrierPosZUp[2] + G.carrierHandleLocalZ,
        ];
        storedInRefrigerator = s >= 0.9;
        stage = `FR10 transferring covered cold-container carrier (760 g) into Hoshizaki RT-120SNJ shelf (${cabinetTempC.toFixed(1)} °C)`;
      } else {
        // Back straight out from shelf, close Hoshizaki right door, rise cleanly above bench
        const s = (u - 0.82) / 0.18;
        bottleAMassG = 380;
        bottleBMassG = 380;
        carrierPosZUp = G.hoshizakiShelfZUp;
        storedInRefrigerator = true;
        holding = "none";
        if (s < 0.35) {
          const p = smoothstep(s / 0.35);
          rightDoorAngleRad = doorOpenRad;
          toolZUp = lerpVec3(carrierShelfHandleTcp, fridgeHandleOpenTcp, p);
          wristPitchRad = lerp(1.94, 1.46, p);
          fingerOpeningM = lerp(0.026, 0.008, p);
        } else if (s < 0.72) {
          const p = smoothstep((s - 0.35) / 0.37);
          rightDoorAngleRad = lerp(doorOpenRad, 0, p);
          toolZUp = hoshizakiRightHandleZUp(rightDoorAngleRad);
          wristPitchRad = 1.46;
          fingerOpeningM = 0.008;
        } else {
          const p = smoothstep((s - 0.72) / 0.28);
          rightDoorAngleRad = 0;
          toolZUp = lerpVec3(fridgeHandleClosedTcp, carrierFrontHighTcp, p);
          wristPitchRad = 1.46;
          fingerOpeningM = 0.026;
        }
        stage =
          "Cold carrier seated on Hoshizaki 3.0 °C shelf · closing door & clearing workzone";
      }
    } else {
      // STAGE 5: Severin SM 3587 Spuma 700 Plus heated drink service: 76 g concentrate + 210 g milk = 286 g at 65 °C (48..60 s)
      const u = clamp(at.progress, 0, 1);
      phase = u >= 1.0 ? "completed" : "heated-mixer-service";
      sesameGroundG = sesameTotalG;
      evaporatedG = evapTargetG;
      slurryMassG = residueAndSpillG;
      homogenization = 1.0;
      waterTopUpG = waterTopUpTargetG;
      standardizedMassG = targetStandardG;
      carrierPosZUp = G.hoshizakiShelfZUp;
      storedInRefrigerator = true;
      enclosureDoorAngleRad = 0;

      const doseProgress = smoothstep(Math.min(1, u / 0.3));
      concentrateDosedG = Number(
        (concentratePerDrinkG * doseProgress).toFixed(1),
      );
      milkDosedG = Number((milkPerDrinkG * doseProgress).toFixed(1));
      bottleAMassG = Number((380 - concentrateDosedG).toFixed(1));
      bottleBMassG = 380;
      displayedG = concentrateDosedG + milkDosedG;
      panDeflectionM = 0.0002 + (displayedG / 1000) * 0.0018;

      const carrierFrontHighTcp: Vec3 = [0.38, -0.49, 0.185];
      const severinWaitTcp: Vec3 = [
        severinHomeHandleTcp[0],
        severinHomeHandleTcp[1],
        severinHomeHandleTcp[2] + 0.14,
      ];

      if (u < 0.68) {
        const heatU = clamp((u - 0.18) / 0.5, 0, 1);
        stirrerRpm = u > 0.18 ? 3200 : 0;
        this.stirrerAngleRad +=
          ((stirrerRpm * 2 * Math.PI) / 60) * this.dt * 0.18;
        drinkTempC = lerp(6.0, 65.0, smoothstep(heatU));
        drinkMassG = concentrateDosedG + milkDosedG;
        servedCupG = 0;

        if (u < 0.22) {
          // Travel smoothly above bench to hover above Severin handle
          const s = u / 0.22;
          toolZUp = arcVec3(carrierFrontHighTcp, severinWaitTcp, s, 0.1);
          wristPitchRad = lerp(1.46, 0.55, smoothstep(s));
          fingerOpeningM = 0.026;
          holding = "none";
        } else if (u < 0.56) {
          toolZUp = severinWaitTcp;
          wristYawRad = -Math.PI / 2;
          wristPitchRad = 0.55;
          fingerOpeningM = 0.026;
          holding = "none";
        } else {
          // Lower straight onto Severin jug +X handle and close fingers cleanly
          const s = smoothstep((u - 0.56) / 0.12);
          toolZUp = lerpVec3(severinWaitTcp, severinHomeHandleTcp, s);
          wristYawRad = -Math.PI / 2;
          wristPitchRad = lerp(0.55, 0.45, s);
          fingerOpeningM = lerp(0.026, 0.005, s);
          holding = s > 0.75 ? "severin-jug" : "none";
        }
        stage = `Severin SM 3587 induction frothing ${concentrateDosedG.toFixed(0)} g concentrate + ${milkDosedG.toFixed(0)} g milk (${drinkTempC.toFixed(1)} °C)`;
      } else {
        const pourU = clamp((u - 0.68) / 0.32, 0, 1);
        stirrerRpm = 0;
        drinkTempC = 65.0;
        holding = "severin-jug";
        fingerOpeningM = 0.005;

        const jugPourStartPos = vesselOriginFromLip(
          G.serviceCupPourLipZUp,
          0,
          G.severinLipLocalXZ,
        );
        const maxJugTilt = 0.76;
        if (pourU < 0.26) {
          const s = pourU / 0.26;
          jugPosZUp = arcVec3(G.severinJugHomeZUp, jugPourStartPos, s, 0.06);
          jugTiltRad = 0;
          servedCupG = 0;
          drinkMassG = totalDrinkG;
        } else if (pourU < 0.78) {
          // Tilt Severin jug so -X spout tips down into service cup
          const s = smoothstep((pourU - 0.26) / 0.52);
          jugTiltRad = lerp(0, maxJugTilt, s);
          jugPosZUp = vesselOriginFromLip(
            G.serviceCupPourLipZUp,
            -jugTiltRad,
            G.severinLipLocalXZ,
          );
          servedCupG = Number((totalDrinkG * s).toFixed(1));
          drinkMassG = Math.max(
            0,
            Number((totalDrinkG - servedCupG).toFixed(1)),
          );
          drinkPourRateGS = s > 0.06 && s < 0.96 ? 95 : 0;
        } else {
          // Level jug and set back onto Severin base
          const s = (pourU - 0.78) / 0.22;
          const levelU = smoothstep(Math.min(1, s * 2.2));
          jugTiltRad = lerp(maxJugTilt, 0, levelU);
          const fromPos = vesselOriginFromLip(
            G.serviceCupPourLipZUp,
            -jugTiltRad,
            G.severinLipLocalXZ,
          );
          jugPosZUp =
            s < 0.4
              ? fromPos
              : arcVec3(
                  jugPourStartPos,
                  G.severinJugHomeZUp,
                  (s - 0.4) / 0.6,
                  0.05,
                );
          servedCupG = totalDrinkG;
          drinkMassG = 0;
          if (s > 0.85) {
            fingerOpeningM = lerp(0.005, 0.024, (s - 0.85) / 0.15);
            holding = "none";
          }
        }
        toolZUp = tiltPointZUp(jugPosZUp, -jugTiltRad, G.severinHandleLocalXYZ);
        wristYawRad = -Math.PI / 2;
        wristPitchRad = 0.45;
        wristRollRad = jugTiltRad;
        stage =
          u >= 1.0
            ? `Served ${totalDrinkG} g Black Sesame Milk at 65.0 °C · 684 g concentrate retained in Hoshizaki RT-120SNJ (9 portions ready)`
            : `Pouring ${servedCupG.toFixed(0)} / ${totalDrinkG} g heated Black Sesame Milk into service cup`;
      }

      if (u >= 1.0) {
        outcome = {
          kind: "completed",
          sesameGroundG: sesameTotalG,
          cookedSlurryG,
          evaporatedSteamG: evapTargetG,
          waterTopUpG: waterTopUpTargetG,
          standardizedConcentrateG: targetStandardG,
          bottleAMassG,
          bottleBMassG,
          portionsYield: Math.floor(targetStandardG / concentratePerDrinkG),
          servedDrinkG: totalDrinkG,
          servedDrinkTempC: 65.0,
          refrigeratorTempC: cabinetTempC,
        };
      }
    }

    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(2)),
      hob: this.recipe.hob,
      roast: this.recipe.roast,
      phase,
      stage,
      grinder: {
        loadIndex,
        rpm: grinderRpm,
        bladeAngleRad: this.grinderBladeRad,
        coverSeated,
        coverLiftM: Number(coverLiftM.toFixed(4)),
        sesameGroundG,
      },
      induction: {
        powerKw,
        coilActive,
        panPosZUp,
        panTiltRad,
        slurryMassG: Number(slurryMassG.toFixed(1)),
        slurryTempC: Number(slurryTempC.toFixed(1)),
        evaporatedG: Number(evaporatedG.toFixed(1)),
        pouringRateGS: slurryPourRateGS,
      },
      blender: {
        rpm: blenderRpm,
        bladeAngleRad: this.blenderBladeRad,
        enclosureDoorAngleRad,
        containerPosZUp,
        lidSeated,
        containerMassG: Number(containerMassG.toFixed(1)),
        concentrateTempC: Number(concentrateTempC.toFixed(1)),
        homogenization: Number(homogenization.toFixed(3)),
      },
      scale: {
        displayedG: Number(displayedG.toFixed(1)),
        panDeflectionM,
        waterTopUpG: Number(waterTopUpG.toFixed(1)),
        standardizedMassG: Number(standardizedMassG.toFixed(1)),
      },
      coldCarrier: {
        carrierPosZUp,
        bottleAMassG,
        bottleBMassG,
        cabinetTempC,
        rightDoorAngleRad,
        storedInRefrigerator,
      },
      milkMixer: {
        jugPosZUp,
        jugTiltRad,
        stirrerRpm,
        stirrerAngleRad: this.stirrerAngleRad,
        concentrateDosedG,
        milkDosedG,
        drinkMassG,
        drinkTempC: Number(drinkTempC.toFixed(1)),
        pouringRateGS: drinkPourRateGS,
        servedCupG,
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
