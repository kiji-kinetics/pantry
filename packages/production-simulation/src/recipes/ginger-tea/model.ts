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
const GINGER_TEA_STAGES = recipeStages([
  ["stage-clean-pans", 12],
  ["weigh-and-simmer-ginger", 12],
  ["extract-tea", 12],
  ["strain-and-inspect", 12],
  ["finish-and-serve", 12],
]);

export type GingerTeaWorkflowMode = "two-pan-milk-tea";
export type GingerTeaHobModel =
  "maruzen" | "vollrath" | "panasonic-kz-ck1402" | "rinnai-rsb-150pj";
export type GingerTeaLeaf = "assam" | "ctc";
export type GingerTeaCheck =
  "none" | "late-straining-hold" | "dropped-pan-recovery";

export type GingerTeaCobotRecipeConfig = Readonly<{
  mode: GingerTeaWorkflowMode;
  hob: GingerTeaHobModel;
  tea: GingerTeaLeaf;
  simmerSeconds: number;
  steepSeconds: number;
  initialDirtyPan: boolean;
  check: GingerTeaCheck;
}>;

export const DEFAULT_GINGER_TEA_COBOT_RECIPE: GingerTeaCobotRecipeConfig = {
  mode: "two-pan-milk-tea",
  hob: "maruzen",
  tea: "assam",
  simmerSeconds: 420,
  steepSeconds: 180,
  initialDirtyPan: true,
  check: "none",
};

export type GingerTeaCobotPhase =
  | "stage-clean-pans"
  | "weigh-and-simmer-ginger"
  | "extract-tea"
  | "strain-and-inspect"
  | "finish-and-serve"
  | "completed"
  | "failed";

export type GingerTeaCobotOutcome =
  | Readonly<{
      kind: "completed";
      mode: GingerTeaWorkflowMode;
      servings: number;
      servedMassG: number;
      evaporatedG: number;
      retainedSolidsG: number;
      spillG: number;
      finalTempC: number;
      cupPreheatWaterG: number;
      panStagingRecovered: boolean;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
    }>;

export type GingerTeaCobotSample = Readonly<{
  step: number;
  timeS: number;
  mode: GingerTeaWorkflowMode;
  hob: GingerTeaHobModel;
  tea: GingerTeaLeaf;
  phase: GingerTeaCobotPhase;
  stage: string;
  sink: Readonly<{
    tapActive: boolean;
    dirtyPanInSink: boolean;
    panCleaned: boolean;
    cupPreheatWaterG: number;
  }>;
  panStaging: Readonly<{
    trayPosZUp: readonly [number, number, number];
    panBPosZUp: readonly [number, number, number];
    panBTiltRad: number;
    insertSeated: boolean;
    stagedAtReceiver: boolean;
    recoveryAttempt: number;
  }>;
  scale: Readonly<{
    displayedG: number;
    panDeflectionM: number;
    gingerG: number;
    teaG: number;
    sugarG: number;
    weighBowlPosZUp: readonly [number, number, number];
    weighBowlTiltRad: number;
  }>;
  hobStation: Readonly<{
    powerKw: number;
    coilActive: boolean;
    panAPosZUp: readonly [number, number, number];
    panATiltRad: number;
    panALidSeated: boolean;
    panAMassG: number;
    panATempC: number;
    evaporatedG: number;
    pouringRateGS: number;
  }>;
  straining: Readonly<{
    strainerPosZUp: readonly [number, number, number];
    retainedSolidsG: number;
    spillG: number;
    strainedMassG: number;
    lateSeconds: number;
    disposition: "pending" | "released" | "held";
  }>;
  finishing: Readonly<{
    milkAddedG: number;
    sugarAddedG: number;
    panBMassG: number;
    panBTempC: number;
    servedMassG: number;
    servings: number;
    cupsPreheated: boolean;
  }>;
  cobot: Readonly<{
    toolZUp: readonly [number, number, number];
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding:
      | "pan-insert-tray"
      | "pan-a"
      | "pan-b"
      | "strainer"
      | "ginger-bowl"
      | "none";
  }>;
  outcome: GingerTeaCobotOutcome | null;
}>;

type Vec3 = readonly [number, number, number];

/**
 * Shared Z-up workcell geometry calibrated to the loaded GLB meshes
 * (wash-sink, cooling-rack-16, Ohaus Ranger 3000, induction hobs, and FAIRINO FR10).
 */
export const GINGER_TEA_GEOMETRY = {
  robotBaseZUp: [-0.02, 0.5, 0.0] as Vec3,
  sinkWashPosZUp: [-0.62, -0.21, 0.048] as Vec3,
  stagingRackShelfZUp: [-0.6, 0.18, 0.156] as Vec3,
  stagingDropFaultZUp: [-0.22, -0.34, 0.004] as Vec3,
  trayGripOffsetXYZ: [0.0, 0.115, 0.012] as Vec3,
  trayPanOffsetZ: 0.009,
  corkPadPanZUp: [0.22, -0.4, 0.012] as Vec3,
  scaleRootXY: [-0.14, -0.14] as readonly [number, number],
  scalePanZUp: [-0.14, -0.102, 0.117] as Vec3,
  weighBowlHandleLocalXYZ: [0, 0.052, 0.028] as Vec3,
  weighBowlLipLocalXZ: [0.046, 0.046] as readonly [number, number],
  hobRootXY: [0.22, -0.05] as readonly [number, number],
  panAHandleLocalXYZ: [-0.174, 0, 0.038] as Vec3,
  panALipLocalXZ: [0.095, 0.056] as readonly [number, number],
  panBHandleLocalXYZ: [0.174, 0, 0.038] as Vec3,
  panBLipLocalXZ: [-0.095, 0.056] as readonly [number, number],
  receiverStationZUp: [0.56, -0.12, 0.0] as Vec3,
  strainerRestZUp: [0.72, 0.08, 0.035] as Vec3,
  strainerActiveZUp: [0.56, -0.12, 0.068] as Vec3,
  strainPourLipZUp: [0.555, -0.12, 0.158] as Vec3,
  cupACenterXY: [0.52, -0.38] as readonly [number, number],
  cupBCenterXY: [0.62, -0.38] as readonly [number, number],
  cupPourZ: 0.145,
} as const;

export type GingerTeaTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function gingerTeaTimelineStages(
  _mode: GingerTeaWorkflowMode = "two-pan-milk-tea",
): readonly GingerTeaTimelineStage[] {
  return [
    {
      id: "stage-clean-pans",
      label: "1 · Dirty-pan wash & FR10 rigid-insert pan-b staging",
      ...stageSpan(GINGER_TEA_STAGES, "stage-clean-pans", "stage-clean-pans"),
    },
    {
      id: "weigh-and-simmer-ginger",
      label: "2 · 15 g ginger + 400 g water simmer in pan-a",
      ...stageSpan(
        GINGER_TEA_STAGES,
        "weigh-and-simmer-ginger",
        "weigh-and-simmer-ginger",
      ),
    },
    {
      id: "extract-tea",
      label: "3 · 9 g Assam gentle 3-min simmer in pan-a",
      ...stageSpan(GINGER_TEA_STAGES, "extract-tea", "extract-tea"),
    },
    {
      id: "strain-and-inspect",
      label: "4 · Strain pan-a → clean pan-b & deadline review",
      ...stageSpan(
        GINGER_TEA_STAGES,
        "strain-and-inspect",
        "strain-and-inspect",
      ),
    },
    {
      id: "finish-and-serve",
      label: "5 · 180 g milk + 25 g sugar to 78 °C & 300 g cup preheat",
      ...stageSpan(GINGER_TEA_STAGES, "finish-and-serve", "finish-and-serve"),
    },
  ];
}

/**
 * Deterministic mass-balance, deadline, and kinematic simulation engine for
 * Plan 61D (Two-Pan Ginger Milk Tea / Ginger Latte):
 * - Wash sink for initial dirty-pan cleaning and post-extraction pan-a wash
 * - FAIRINO FR10 kinematic pan-staging preview moving
 *   the 200 mm saucepan in its rigid 600 × 400 mm tray insert from staging rack
 *   to receiving/prep station (with D5 dropped-pan recovery check)
 * - Ohaus Ranger 3000 scale for ginger (15 g), tea (8–9 g), and sugar (20–25 g)
 * - Maruzen MIH-02C / Vollrath 59500P induction hob + heatproof resting pad
 * - Immediate straining through fine mesh strainer with deadline inspection
 */
export class GingerTeaSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<GingerTeaCobotSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;

  constructor(private readonly recipe: GingerTeaCobotRecipeConfig) {}

  initialSample(): GingerTeaCobotSample {
    return this.computeSample(0);
  }

  stepBatch(steps: number): readonly GingerTeaCobotSample[] {
    return this.playback.stepBatch(steps);
  }

  private sampleAt(step: number): GingerTeaCobotSample {
    this.stepCount = step;
    return this.computeSample(step * this.dt);
  }

  private computeSample(t: number): GingerTeaCobotSample {
    const G = GINGER_TEA_GEOMETRY;
    const hobOff = hobSurfaceOffsetZUp(this.recipe.hob);
    const hobCenterZUp: Vec3 = [
      G.hobRootXY[0] + hobOff[0],
      G.hobRootXY[1] + hobOff[1],
      hobOff[2],
    ];
    const homeParkZUp: Vec3 = [-0.02, 0.08, 0.42];
    const receiverPanBPos: Vec3 = [
      G.receiverStationZUp[0],
      G.receiverStationZUp[1],
      G.receiverStationZUp[2] + G.trayPanOffsetZ,
    ];
    const trayGripTcp = (trayPos: Vec3): Vec3 => [
      trayPos[0] + G.trayGripOffsetXYZ[0],
      trayPos[1] + G.trayGripOffsetXYZ[1],
      trayPos[2] + G.trayGripOffsetXYZ[2],
    ];
    const panAHandleTcp = (pos: Vec3, tiltRad: number): Vec3 =>
      tiltPointZUp(pos, tiltRad, G.panAHandleLocalXYZ);
    const panBHandleTcp = (pos: Vec3, tiltRad: number): Vec3 =>
      tiltPointZUp(pos, -tiltRad, G.panBHandleLocalXYZ);
    const weighBowlTcp = (pos: Vec3, tiltRad: number): Vec3 =>
      tiltPointZUp(pos, tiltRad, G.weighBowlHandleLocalXYZ);

    const waterG = 400;
    const gingerGTarget = 15;
    const teaGTarget = 9;
    const sugarGTarget = 25;
    const milkGTarget = 180;
    const evapTargetG = 20;
    const retainedSolidsTargetG = 36;
    const spillTargetG = 3;

    const simmeredExtractG = waterG + gingerGTarget - evapTargetG; // 395 g
    const infusionG = simmeredExtractG + teaGTarget; // 404 g
    const strainedYieldG = infusionG - retainedSolidsTargetG - spillTargetG; // 365 g
    const finishedDrinkG = strainedYieldG + milkGTarget + sugarGTarget; // 570 g

    let phase: GingerTeaCobotPhase = "stage-clean-pans";
    let stage =
      "Prepared Two-Pan Ginger Milk Tea station · wash sink, FR10 pan-staging insert, Ohaus scale, Maruzen hob & strainer";

    let tapActive = false;
    let dirtyPanInSink = this.recipe.initialDirtyPan;
    let panCleaned = !dirtyPanInSink;
    let cupPreheatWaterG = 0;

    let trayPosZUp: Vec3 = G.stagingRackShelfZUp;
    let panBPosZUp: Vec3 = [
      G.stagingRackShelfZUp[0],
      G.stagingRackShelfZUp[1],
      G.stagingRackShelfZUp[2] + G.trayPanOffsetZ,
    ];
    let panBTiltRad = 0;
    let insertSeated = true;
    let stagedAtReceiver = false;
    let recoveryAttempt = 0;

    let displayedG = 0;
    let panDeflectionM = 0.0002;
    let gingerG = 0;
    let teaG = 0;
    let sugarG = 0;
    let weighBowlPosZUp: Vec3 = G.scalePanZUp;
    let weighBowlTiltRad = 0;

    let powerKw = 0;
    let coilActive = false;
    let panAPosZUp: Vec3 = this.recipe.initialDirtyPan
      ? G.sinkWashPosZUp
      : G.corkPadPanZUp;
    let panATiltRad = 0;
    let panALidSeated = false;
    let panAMassG = 0;
    let panATempC = 22.0;
    let evaporatedG = 0;
    let pouringRateGS = 0;

    let strainerPosZUp: Vec3 = G.strainerRestZUp;
    let retainedSolidsG = 0;
    let spillG = 0;
    let strainedMassG = 0;
    let lateSeconds = 0;
    let disposition: "pending" | "released" | "held" = "pending";

    let milkAddedG = 0;
    let sugarAddedG = 0;
    let panBMassG = 0;
    let panBTempC = 22.0;
    let servedMassG = 0;
    let servings = 0;
    let cupsPreheated = false;

    let toolZUp: Vec3 = homeParkZUp;
    let wristYawRad = -Math.PI / 2;
    let wristPitchRad = 0.52;
    let wristRollRad = 0;
    let fingerOpeningM = 0.028;
    let holding:
      | "pan-insert-tray"
      | "pan-a"
      | "pan-b"
      | "strainer"
      | "ginger-bowl"
      | "none" = "none";
    let outcome: GingerTeaCobotOutcome | null = null;

    const at = stageAt(GINGER_TEA_STAGES, t);
    if (t <= 0.0001) {
      // Initial frame
    } else if (at.id === "stage-clean-pans") {
      // STAGE 1: Wash initial dirty pan (if 61D) & FAIRINO FR10 kinematic staging of clean pan in rigid tray insert (0..12 s)
      phase = "stage-clean-pans";
      const u = clamp(at.progress, 0, 1);

      if (this.recipe.initialDirtyPan && u < 0.4) {
        const sub = u / 0.4;
        const sinkHandle = panAHandleTcp(G.sinkWashPosZUp, 0);
        if (sub < 0.25) {
          // Approach dirty Pan A handle at wash sink
          const s = sub / 0.25;
          tapActive = true;
          dirtyPanInSink = true;
          panAPosZUp = G.sinkWashPosZUp;
          toolZUp = arcVec3(homeParkZUp, sinkHandle, s, 0.08);
          wristPitchRad = lerp(0.52, 0.55, smoothstep(s));
          fingerOpeningM = lerp(0.028, 0.005, smoothstep(s));
          holding = s > 0.8 ? "pan-a" : "none";
        } else if (sub < 0.65) {
          // Gentle rinse tilt under tap water stream
          const s = (sub - 0.25) / 0.4;
          tapActive = true;
          dirtyPanInSink = true;
          panATiltRad = Math.sin(s * Math.PI * 2) * 0.22;
          panAPosZUp = [
            G.sinkWashPosZUp[0],
            G.sinkWashPosZUp[1],
            G.sinkWashPosZUp[2] + Math.sin(s * Math.PI) * 0.025,
          ];
          toolZUp = panAHandleTcp(panAPosZUp, panATiltRad);
          wristPitchRad = 0.55;
          wristRollRad = -panATiltRad;
          fingerOpeningM = 0.005;
          holding = "pan-a";
        } else {
          // Lift clean Pan A out of sink and place onto cork resting pad in front of hob
          const s = (sub - 0.65) / 0.35;
          tapActive = false;
          dirtyPanInSink = false;
          panCleaned = true;
          panAPosZUp = arcVec3(G.sinkWashPosZUp, G.corkPadPanZUp, s, 0.18);
          toolZUp = panAHandleTcp(panAPosZUp, 0);
          wristPitchRad = 0.52;
          fingerOpeningM =
            s > 0.9 ? lerp(0.005, 0.026, (s - 0.9) / 0.1) : 0.005;
          holding = s < 0.92 ? "pan-a" : "none";
        }
        stage = `Washing initially dirty saucepan at wash-sink before two-pan reservation (${Math.round(sub * 100)}% clean)`;
      } else {
        const startU = this.recipe.initialDirtyPan ? 0.4 : 0.0;
        const sub = clamp((u - startU) / (1 - startU), 0, 1);
        tapActive = false;
        dirtyPanInSink = false;
        panCleaned = true;
        panAPosZUp = G.corkPadPanZUp;
        const fromTcp = this.recipe.initialDirtyPan
          ? panAHandleTcp(G.corkPadPanZUp, 0)
          : homeParkZUp;
        const rackTrayTcp = trayGripTcp(G.stagingRackShelfZUp);

        if (sub < 0.22) {
          // Reach cleanly to rigid tray insert on cooling rack Shelf 9
          const s = sub / 0.22;
          toolZUp = arcVec3(fromTcp, rackTrayTcp, s, 0.14);
          wristPitchRad = lerp(0.52, 0.62, smoothstep(s));
          fingerOpeningM = lerp(0.026, 0.006, smoothstep(s));
          holding = s > 0.85 ? "pan-insert-tray" : "none";
          stage =
            "FR10 approaching rigid 600 × 400 mm pan-staging tray insert on rack shelf";
        } else if (this.recipe.check === "dropped-pan-recovery") {
          const runSub = (sub - 0.22) / 0.78;
          holding = "pan-insert-tray";
          fingerOpeningM = 0.006;
          if (runSub < 0.42) {
            const p = runSub / 0.42;
            trayPosZUp = arcVec3(
              G.stagingRackShelfZUp,
              G.stagingDropFaultZUp,
              p,
              0.12,
            );
            panBPosZUp = [
              trayPosZUp[0],
              trayPosZUp[1],
              trayPosZUp[2] + G.trayPanOffsetZ,
            ];
            insertSeated = p < 0.75;
            panBTiltRad = p >= 0.75 ? lerp(0, 0.34, (p - 0.75) / 0.25) : 0;
            toolZUp = trayGripTcp(trayPosZUp);
            wristPitchRad = 0.62;
            stage =
              p < 0.75
                ? "FR10 transferring 200 mm saucepan in rigid 600 × 400 mm tray insert"
                : "D5 Fault injected: pan-b shifted in insert before receiving-station support; extraction blocked";
          } else {
            const p = (runSub - 0.42) / 0.58;
            recoveryAttempt = 1;
            insertSeated = p > 0.32;
            if (p < 0.32) {
              const s = p / 0.32;
              panBTiltRad = lerp(0.34, 0, smoothstep(s));
              trayPosZUp = arcVec3(
                G.stagingDropFaultZUp,
                G.stagingRackShelfZUp,
                s,
                0.14,
              );
              tapActive = true;
            } else {
              const s = (p - 0.32) / 0.68;
              panBTiltRad = 0;
              trayPosZUp = arcVec3(
                G.stagingRackShelfZUp,
                G.receiverStationZUp,
                s,
                0.18,
              );
            }
            panBPosZUp = [
              trayPosZUp[0],
              trayPosZUp[1],
              trayPosZUp[2] + G.trayPanOffsetZ,
            ];
            stagedAtReceiver = p >= 0.92;
            toolZUp = trayGripTcp(trayPosZUp);
            wristPitchRad = 0.62;
            stage =
              p < 0.32
                ? "D5 Recovery: re-sanitizing displaced pan at wash-sink and re-seating in rigid insert"
                : "D5 Recovery attempt #1: FR10 re-staging clean pan-b to receiving station with verified contact";
          }
        } else {
          const runSub = (sub - 0.22) / 0.78;
          trayPosZUp = arcVec3(
            G.stagingRackShelfZUp,
            G.receiverStationZUp,
            runSub,
            0.18,
          );
          panBPosZUp = [
            trayPosZUp[0],
            trayPosZUp[1],
            trayPosZUp[2] + G.trayPanOffsetZ,
          ];
          stagedAtReceiver = runSub >= 0.9;
          toolZUp = trayGripTcp(trayPosZUp);
          wristPitchRad = 0.62;
          fingerOpeningM =
            runSub > 0.92 ? lerp(0.006, 0.026, (runSub - 0.92) / 0.08) : 0.006;
          holding = runSub < 0.94 ? "pan-insert-tray" : "none";
          stage = `FR10 kinematic preview transferring clean receiving pan-b in rigid tray insert (${Math.round(runSub * 100)}%)`;
        }
      }
    } else if (at.id === "weigh-and-simmer-ginger") {
      // STAGE 2: Weigh 15 g sliced/crushed ginger on Ohaus Ranger 3000 & simmer with water in pan-a on hob (12..24 s)
      phase = "weigh-and-simmer-ginger";
      panCleaned = true;
      dirtyPanInSink = false;
      trayPosZUp = G.receiverStationZUp;
      panBPosZUp = receiverPanBPos;
      stagedAtReceiver = true;
      if (this.recipe.check === "dropped-pan-recovery") recoveryAttempt = 1;

      const u = clamp(at.progress, 0, 1);
      const recvTrayTcp = trayGripTcp(G.receiverStationZUp);
      const panACorkHandle = panAHandleTcp(G.corkPadPanZUp, 0);
      const panAHobHandle = panAHandleTcp(hobCenterZUp, 0);
      const scaleBowlRestTcp = weighBowlTcp(G.scalePanZUp, 0);
      const hobBowlPourLip: Vec3 = [
        hobCenterZUp[0] - 0.02,
        hobCenterZUp[1],
        hobCenterZUp[2] + 0.115,
      ];

      if (u < 0.14) {
        // Release receiver tray and move to Pan A handle on cork pad
        const s = u / 0.14;
        panAPosZUp = G.corkPadPanZUp;
        toolZUp = arcVec3(recvTrayTcp, panACorkHandle, s, 0.14);
        wristPitchRad = lerp(0.62, 0.45, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.005, smoothstep(s));
        holding = s > 0.85 ? "pan-a" : "none";
        stage = "FR10 grasping clean pan-a handle on resting pad";
      } else if (u < 0.28) {
        // Lift Pan A onto induction hob
        const s = (u - 0.14) / 0.14;
        panAPosZUp = arcVec3(G.corkPadPanZUp, hobCenterZUp, s, 0.08);
        panAMassG = waterG;
        toolZUp = panAHandleTcp(panAPosZUp, 0);
        wristPitchRad = 0.45;
        fingerOpeningM =
          s > 0.88 ? lerp(0.005, 0.026, (s - 0.88) / 0.12) : 0.005;
        holding = s < 0.9 ? "pan-a" : "none";
        stage = `Placing pan-a (${waterG} g water) onto induction hob`;
      } else if (u < 0.42) {
        // Move to Ohaus scale weigh bowl while ginger reaches 15 g
        const s = (u - 0.28) / 0.14;
        panAPosZUp = hobCenterZUp;
        panAMassG = waterG;
        gingerG = Number((gingerGTarget * smoothstep(s)).toFixed(1));
        displayedG = gingerG;
        panDeflectionM = 0.0002 + (displayedG / 100) * 0.0012;
        toolZUp = arcVec3(panAHobHandle, scaleBowlRestTcp, s, 0.09);
        wristPitchRad = lerp(0.45, 0.55, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.006, smoothstep(s));
        holding = s > 0.82 ? "ginger-bowl" : "none";
        stage = `Ohaus Ranger 3000 weighing ${gingerG.toFixed(1)} g sliced & crushed ginger`;
      } else if (u < 0.62) {
        // Carry weigh bowl over Pan A on hob, tip ginger in, return bowl to scale
        const s = (u - 0.42) / 0.2;
        panAPosZUp = hobCenterZUp;
        gingerG = gingerGTarget;
        holding = "ginger-bowl";
        fingerOpeningM = 0.006;
        const pourStart = vesselOriginFromLip(
          hobBowlPourLip,
          0,
          G.weighBowlLipLocalXZ,
        );
        if (s < 0.35) {
          weighBowlPosZUp = arcVec3(G.scalePanZUp, pourStart, s / 0.35, 0.07);
          panAMassG = waterG;
        } else if (s < 0.68) {
          const p = smoothstep((s - 0.35) / 0.33);
          weighBowlTiltRad = Math.sin(p * Math.PI) * 0.95;
          weighBowlPosZUp = vesselOriginFromLip(
            hobBowlPourLip,
            weighBowlTiltRad,
            G.weighBowlLipLocalXZ,
          );
          panAMassG = waterG + gingerGTarget * p;
        } else {
          weighBowlTiltRad = 0;
          weighBowlPosZUp = arcVec3(
            pourStart,
            G.scalePanZUp,
            (s - 0.68) / 0.32,
            0.06,
          );
          panAMassG = waterG + gingerGTarget;
        }
        toolZUp = weighBowlTcp(weighBowlPosZUp, weighBowlTiltRad);
        wristPitchRad = 0.55;
        wristRollRad = -weighBowlTiltRad;
        stage = `Charging ${gingerGTarget} g weighed ginger into pan-a on hob`;
      } else {
        // Retract to safe hover while Pan A simmers ginger with lid seated
        const sub = (u - 0.62) / 0.38;
        gingerG = gingerGTarget;
        displayedG = gingerGTarget;
        panAPosZUp = hobCenterZUp;
        panALidSeated = true;
        coilActive = true;
        powerKw =
          this.recipe.hob === "maruzen"
            ? 2.0
            : this.recipe.hob === "vollrath"
              ? 1.8
              : this.recipe.hob === "rinnai-rsb-150pj"
                ? 5.23
                : 1.4;
        panATempC = lerp(24.0, 98.0, smoothstep(sub));
        evaporatedG = lerp(0, evapTargetG, sub);
        panAMassG = waterG + gingerGTarget - evaporatedG;
        const parkU = smoothstep(Math.min(1, sub / 0.3));
        toolZUp = lerpVec3(scaleBowlRestTcp, homeParkZUp, parkU);
        wristPitchRad = lerp(0.55, 0.52, parkU);
        fingerOpeningM = lerp(0.012, 0.028, parkU);
        holding = "none";
        const hobLabel =
          this.recipe.hob === "maruzen"
            ? "Maruzen MIH-02C"
            : this.recipe.hob === "vollrath"
              ? "Vollrath 59500P"
              : this.recipe.hob === "rinnai-rsb-150pj"
                ? "Rinnai RSB-150PJ"
                : "Panasonic KZ-CK1402";
        stage = `Simmering ${waterG} g water + 15 g ginger in pan-a on ${hobLabel} (${panATempC.toFixed(0)} °C · ${evaporatedG.toFixed(1)} g steam loss)`;
      }
    } else if (at.id === "extract-tea") {
      // STAGE 3: Plan 61D 3-min gentle tea simmer on hob (24..36 s)
      phase = "extract-tea";
      panCleaned = true;
      dirtyPanInSink = false;
      trayPosZUp = G.receiverStationZUp;
      panBPosZUp = receiverPanBPos;
      stagedAtReceiver = true;
      gingerG = gingerGTarget;
      evaporatedG = evapTargetG;
      if (this.recipe.check === "dropped-pan-recovery") recoveryAttempt = 1;

      const u = clamp(at.progress, 0, 1);
      const scaleBowlRestTcp = weighBowlTcp(G.scalePanZUp, 0);
      const hobBowlPourLip: Vec3 = [
        hobCenterZUp[0] - 0.02,
        hobCenterZUp[1],
        hobCenterZUp[2] + 0.115,
      ];
      const strainerRestHandleTcp: Vec3 = [
        G.strainerRestZUp[0] + 0.09,
        G.strainerRestZUp[1],
        G.strainerRestZUp[2],
      ];
      const strainerActiveHandleTcp: Vec3 = [
        G.strainerActiveZUp[0] + 0.09,
        G.strainerActiveZUp[1],
        G.strainerActiveZUp[2],
      ];

      teaG = Number((teaGTarget * smoothstep(Math.min(1, u * 4))).toFixed(1));
      displayedG = teaG;
      panDeflectionM = 0.0002 + (displayedG / 100) * 0.001;
      panAMassG = simmeredExtractG + teaG;
      panAPosZUp = hobCenterZUp;
      coilActive = true;
      powerKw =
        this.recipe.hob === "maruzen"
          ? 1.1
          : this.recipe.hob === "vollrath"
            ? 1.0
            : this.recipe.hob === "rinnai-rsb-150pj"
              ? 1.8
              : 0.9;
      panATempC = lerp(98.0, 95.0, u);

      if (u < 0.18) {
        // Reach to weigh bowl with 9 g Assam leaf
        const s = u / 0.18;
        panALidSeated = false;
        toolZUp = arcVec3(homeParkZUp, scaleBowlRestTcp, s, 0.06);
        wristPitchRad = lerp(0.52, 0.55, smoothstep(s));
        fingerOpeningM = lerp(0.028, 0.006, smoothstep(s));
        holding = s > 0.85 ? "ginger-bowl" : "none";
      } else if (u < 0.44) {
        // Pour 9 g Assam tea into Pan A and return weigh bowl to Ohaus scale
        const s = (u - 0.18) / 0.26;
        panALidSeated = false;
        holding = "ginger-bowl";
        fingerOpeningM = 0.006;
        const pourStart = vesselOriginFromLip(
          hobBowlPourLip,
          0,
          G.weighBowlLipLocalXZ,
        );
        if (s < 0.35) {
          weighBowlPosZUp = arcVec3(G.scalePanZUp, pourStart, s / 0.35, 0.07);
        } else if (s < 0.68) {
          const p = smoothstep((s - 0.35) / 0.33);
          weighBowlTiltRad = Math.sin(p * Math.PI) * 0.92;
          weighBowlPosZUp = vesselOriginFromLip(
            hobBowlPourLip,
            weighBowlTiltRad,
            G.weighBowlLipLocalXZ,
          );
        } else {
          weighBowlTiltRad = 0;
          weighBowlPosZUp = arcVec3(
            pourStart,
            G.scalePanZUp,
            (s - 0.68) / 0.32,
            0.06,
          );
        }
        toolZUp = weighBowlTcp(weighBowlPosZUp, weighBowlTiltRad);
        wristPitchRad = 0.55;
        wristRollRad = -weighBowlTiltRad;
      } else if (u < 0.62) {
        // Move to fine mesh strainer handle and seat strainer atop clean Pan B
        const s = (u - 0.44) / 0.18;
        panALidSeated = true;
        toolZUp = arcVec3(scaleBowlRestTcp, strainerRestHandleTcp, s, 0.14);
        wristPitchRad = lerp(0.55, 0.72, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.004, smoothstep(s));
        holding = s > 0.85 ? "strainer" : "none";
      } else if (u < 0.8) {
        // Place fine mesh strainer cleanly atop clean receiving Pan B
        const s = (u - 0.62) / 0.18;
        panALidSeated = true;
        strainerPosZUp = arcVec3(
          G.strainerRestZUp,
          G.strainerActiveZUp,
          s,
          0.08,
        );
        toolZUp = [
          strainerPosZUp[0] + 0.09,
          strainerPosZUp[1],
          strainerPosZUp[2],
        ];
        wristPitchRad = 0.72;
        fingerOpeningM =
          s > 0.88 ? lerp(0.004, 0.026, (s - 0.88) / 0.12) : 0.004;
        holding = s < 0.9 ? "strainer" : "none";
      } else {
        // Move smoothly to Pan A handle on hob ready for immediate straining
        const s = (u - 0.8) / 0.2;
        panALidSeated = s < 0.6;
        strainerPosZUp = G.strainerActiveZUp;
        toolZUp = arcVec3(
          strainerActiveHandleTcp,
          panAHandleTcp(hobCenterZUp, 0),
          s,
          0.12,
        );
        wristPitchRad = lerp(0.72, 0.45, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.005, smoothstep(s));
        holding = s > 0.85 ? "pan-a" : "none";
      }
      stage = `Plan 61D gentle tea simmer: +${teaG.toFixed(1)} g Assam in pan-a on hob (${panATempC.toFixed(0)} °C) · clean pan-b reserved at receiver`;
    } else if (at.id === "strain-and-inspect") {
      // STAGE 4: Immediate straining through fine mesh strainer & extraction deadline inspection (36..48 s)
      phase = "strain-and-inspect";
      panCleaned = true;
      dirtyPanInSink = false;
      trayPosZUp = G.receiverStationZUp;
      panBPosZUp = receiverPanBPos;
      stagedAtReceiver = true;
      strainerPosZUp = G.strainerActiveZUp;
      gingerG = gingerGTarget;
      teaG = teaGTarget;
      evaporatedG = evapTargetG;
      if (this.recipe.check === "dropped-pan-recovery") recoveryAttempt = 1;

      const u = clamp(at.progress, 0, 1);
      if (this.recipe.check === "late-straining-hold") {
        lateSeconds = 90;
        disposition = "held";
      } else {
        lateSeconds = 0;
        disposition = u >= 0.75 ? "released" : "pending";
      }

      const panAPourStart = vesselOriginFromLip(
        G.strainPourLipZUp,
        0,
        G.panALipLocalXZ,
      );
      const maxStrainTilt = 0.82;
      holding = "pan-a";
      fingerOpeningM = 0.005;

      if (u < 0.22) {
        const s = u / 0.22;
        panAPosZUp = arcVec3(hobCenterZUp, panAPourStart, s, 0.07);
        panATiltRad = 0;
        panAMassG = infusionG;
        panBMassG = 0;
      } else if (u < 0.78) {
        const pourU = smoothstep((u - 0.22) / 0.56);
        panATiltRad = lerp(0, maxStrainTilt, pourU);
        panAPosZUp = vesselOriginFromLip(
          G.strainPourLipZUp,
          panATiltRad,
          G.panALipLocalXZ,
        );
        pouringRateGS = pourU > 0.04 && pourU < 0.96 ? 85 : 0;
        strainedMassG = Number((strainedYieldG * pourU).toFixed(1));
        retainedSolidsG = Number((retainedSolidsTargetG * pourU).toFixed(1));
        spillG = Number((spillTargetG * pourU).toFixed(1));
        panAMassG = Math.max(
          0,
          infusionG - strainedMassG - retainedSolidsG - spillG,
        );
        panBMassG = strainedMassG;
      } else {
        // Level Pan A and carry spent Pan A cleanly back to wash sink
        const s = (u - 0.78) / 0.22;
        const levelU = smoothstep(Math.min(1, s * 2.4));
        panATiltRad = lerp(maxStrainTilt, 0, levelU);
        const fromPos = vesselOriginFromLip(
          G.strainPourLipZUp,
          panATiltRad,
          G.panALipLocalXZ,
        );
        panAPosZUp =
          s < 0.36
            ? fromPos
            : arcVec3(panAPourStart, G.sinkWashPosZUp, (s - 0.36) / 0.64, 0.16);
        strainedMassG = strainedYieldG;
        retainedSolidsG = retainedSolidsTargetG;
        spillG = spillTargetG;
        panAMassG = 0;
        panBMassG = strainedYieldG;
        if (s > 0.9) {
          fingerOpeningM = lerp(0.005, 0.026, (s - 0.9) / 0.1);
          holding = "none";
        }
      }
      panBTempC = 82.0;
      toolZUp = panAHandleTcp(panAPosZUp, panATiltRad);
      wristPitchRad = 0.45;
      wristRollRad = -panATiltRad;

      if (this.recipe.check === "late-straining-hold" && u >= 0.85) {
        phase = "failed";
        const reason =
          "Extraction deadline exceeded by 90 s (worker occupied at other station); strained lot held for explicit operator release or discard disposition.";
        stage = reason;
        outcome = { kind: "failed", reason };
      } else {
        stage = `Straining pan-a through fine mesh strainer into clean pan-b (${strainedMassG.toFixed(0)} g extract · ${retainedSolidsG.toFixed(0)} g wet solids)`;
      }
    } else {
      // STAGE 5: Finish & serve — Plan 61D pan-a wash + 300 g cup preheat + pan-b 180 g milk + 25 g sugar to 78 °C (48..60 s)
      const u = clamp(at.progress, 0, 1);
      phase = u >= 1.0 ? "completed" : "finish-and-serve";
      panCleaned = true;
      gingerG = gingerGTarget;
      teaG = teaGTarget;
      evaporatedG = evapTargetG;
      retainedSolidsG = retainedSolidsTargetG;
      spillG = spillTargetG;
      strainedMassG = strainedYieldG;
      disposition = "released";
      trayPosZUp = G.receiverStationZUp;
      panAPosZUp = G.sinkWashPosZUp;
      if (this.recipe.check === "dropped-pan-recovery") recoveryAttempt = 1;

      const addU = smoothstep(Math.min(1, u / 0.45));
      sugarG = Number((sugarGTarget * addU).toFixed(1));
      sugarAddedG = sugarG;
      milkAddedG = Number((milkGTarget * addU).toFixed(1));
      displayedG = sugarG + milkAddedG;
      panDeflectionM = 0.0002 + (displayedG / 500) * 0.0015;

      tapActive = u < 0.35;
      dirtyPanInSink = u < 0.3;
      cupPreheatWaterG = Number(
        (300 * smoothstep(Math.min(1, u / 0.5))).toFixed(0),
      );
      cupsPreheated = u >= 0.55;

      const heatU = clamp((u - 0.28) / 0.4, 0, 1);
      coilActive = u >= 0.28 && u < 0.7;
      powerKw = coilActive
        ? this.recipe.hob === "maruzen"
          ? 1.4
          : this.recipe.hob === "vollrath"
            ? 1.3
            : this.recipe.hob === "rinnai-rsb-150pj"
              ? 2.1
              : 1.1
        : 0;
      panBTempC =
        heatU < 0.5
          ? lerp(55.0, 68.0, heatU * 2)
          : lerp(68.0, 78.0, (heatU - 0.5) * 2);

      const sinkPanAHandle = panAHandleTcp(G.sinkWashPosZUp, 0);
      const strainerActiveHandle: Vec3 = [
        G.strainerActiveZUp[0] + 0.09,
        G.strainerActiveZUp[1],
        G.strainerActiveZUp[2],
      ];
      const strainerRestHandle: Vec3 = [
        G.strainerRestZUp[0] + 0.09,
        G.strainerRestZUp[1],
        G.strainerRestZUp[2],
      ];
      const panBRecvHandle = panBHandleTcp(receiverPanBPos, 0);
      const panBHobHandle = panBHandleTcp(hobCenterZUp, 0);

      if (u < 0.1) {
        // Release Pan A at sink and reach over to remove strainer from Pan B
        const s = u / 0.1;
        strainerPosZUp = G.strainerActiveZUp;
        panBPosZUp = receiverPanBPos;
        panBMassG = strainedYieldG;
        toolZUp = arcVec3(sinkPanAHandle, strainerActiveHandle, s, 0.18);
        wristPitchRad = lerp(0.45, 0.72, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.004, smoothstep(s));
        holding = s > 0.85 ? "strainer" : "none";
        stage = "Clearing fine mesh strainer from pan-b before milk finishing";
      } else if (u < 0.18) {
        // Park strainer back on rest spot
        const s = (u - 0.1) / 0.08;
        strainerPosZUp = arcVec3(
          G.strainerActiveZUp,
          G.strainerRestZUp,
          s,
          0.08,
        );
        panBPosZUp = receiverPanBPos;
        panBMassG = strainedYieldG;
        toolZUp = [
          strainerPosZUp[0] + 0.09,
          strainerPosZUp[1],
          strainerPosZUp[2],
        ];
        wristPitchRad = 0.72;
        fingerOpeningM =
          s > 0.88 ? lerp(0.004, 0.026, (s - 0.88) / 0.12) : 0.004;
        holding = s < 0.9 ? "strainer" : "none";
        stage = "Parking fine mesh strainer with spent ginger & Assam solids";
      } else if (u < 0.26) {
        // Grasp Pan B +X handle at receiver station
        const s = (u - 0.18) / 0.08;
        strainerPosZUp = G.strainerRestZUp;
        panBPosZUp = receiverPanBPos;
        panBMassG = strainedYieldG;
        toolZUp = arcVec3(strainerRestHandle, panBRecvHandle, s, 0.08);
        wristPitchRad = lerp(0.72, 0.45, smoothstep(s));
        fingerOpeningM = lerp(0.026, 0.005, smoothstep(s));
        holding = s > 0.85 ? "pan-b" : "none";
        stage = "FR10 grasping clean pan-b handle for hob finishing";
      } else if (u < 0.36) {
        // Carry Pan B smoothly onto induction hob
        const s = (u - 0.26) / 0.1;
        strainerPosZUp = G.strainerRestZUp;
        panBPosZUp = arcVec3(receiverPanBPos, hobCenterZUp, s, 0.09);
        panBMassG = strainedYieldG + milkAddedG + sugarAddedG;
        toolZUp = panBHandleTcp(panBPosZUp, 0);
        wristPitchRad = 0.45;
        fingerOpeningM = 0.005;
        holding = "pan-b";
        stage = `Transferring pan-b onto induction hob for milk & sugar finish`;
      } else if (u < 0.68) {
        // Hold steady / warm Pan B on hob along 55 -> 68 -> 78 °C
        strainerPosZUp = G.strainerRestZUp;
        panBPosZUp = hobCenterZUp;
        panBMassG = strainedYieldG + milkAddedG + sugarAddedG;
        toolZUp = panBHobHandle;
        wristPitchRad = 0.45;
        fingerOpeningM = 0.005;
        holding = "pan-b";
        stage = `Pan-b milk finishing on hob: +180 g milk + 25 g sugar → ${panBTempC.toFixed(1)} °C (75–80 °C range) · pan-a washed & 300 g cup preheat`;
      } else {
        // Pour 570 g finished Ginger Milk Tea into Cup A then Cup B, then set Pan B on cork pad
        strainerPosZUp = G.strainerRestZUp;
        const pourU = clamp((u - 0.68) / 0.32, 0, 1);
        const cupALip: Vec3 = [
          G.cupACenterXY[0],
          G.cupACenterXY[1],
          G.cupPourZ,
        ];
        const cupBLip: Vec3 = [
          G.cupBCenterXY[0],
          G.cupBCenterXY[1],
          G.cupPourZ,
        ];
        const pourStartPos = vesselOriginFromLip(cupALip, 0, G.panBLipLocalXZ);
        const maxTilt = 0.66;
        holding = "pan-b";
        fingerOpeningM = 0.005;

        if (pourU < 0.22) {
          const s = pourU / 0.22;
          panBPosZUp = arcVec3(hobCenterZUp, pourStartPos, s, 0.07);
          panBTiltRad = 0;
          panBMassG = finishedDrinkG;
          servedMassG = 0;
        } else if (pourU < 0.82) {
          const p = (pourU - 0.22) / 0.6;
          // First half pours into Cup A, glides smoothly to Cup B for second half
          const cupTarget =
            p < 0.45
              ? cupALip
              : p < 0.58
                ? lerpVec3(cupALip, cupBLip, smoothstep((p - 0.45) / 0.13))
                : cupBLip;
          const tiltProfile =
            p < 0.15
              ? smoothstep(p / 0.15)
              : p > 0.88
                ? 1 - smoothstep((p - 0.88) / 0.12)
                : 1;
          panBTiltRad = maxTilt * tiltProfile;
          panBPosZUp = vesselOriginFromLip(
            cupTarget,
            -panBTiltRad,
            G.panBLipLocalXZ,
          );
          servedMassG = Number((finishedDrinkG * smoothstep(p)).toFixed(1));
          panBMassG = Math.max(0, finishedDrinkG - servedMassG);
          pouringRateGS = panBTiltRad > 0.22 ? 95 : 0;
          servings = p >= 0.9 ? 2 : 1;
        } else {
          const s = (pourU - 0.82) / 0.18;
          const cupBStart = vesselOriginFromLip(cupBLip, 0, G.panBLipLocalXZ);
          panBTiltRad = 0;
          panBPosZUp = arcVec3(cupBStart, receiverPanBPos, s, 0.06);
          servedMassG = finishedDrinkG;
          panBMassG = 0;
          servings = 2;
          if (s > 0.85) {
            fingerOpeningM = lerp(0.005, 0.024, (s - 0.85) / 0.15);
            holding = "none";
          }
        }
        toolZUp = panBHandleTcp(panBPosZUp, panBTiltRad);
        wristYawRad = lerp(
          -Math.PI / 2,
          -Math.PI / 2 + 0.24,
          panBTiltRad / maxTilt,
        );
        wristPitchRad = 0.45;
        wristRollRad = panBTiltRad;
        stage =
          u >= 1.0
            ? `Served 2 preheated cups (${finishedDrinkG} g Ginger Milk Tea at 78.0 °C) · both pans & strainer washed and returned`
            : `Pouring ${servedMassG.toFixed(0)} / ${finishedDrinkG} g Ginger Milk Tea (78.0 °C) into 2 preheated cups`;
      }

      if (u >= 1.0) {
        outcome = {
          kind: "completed",
          mode: this.recipe.mode,
          servings: 2,
          servedMassG: finishedDrinkG,
          evaporatedG: evapTargetG,
          retainedSolidsG: retainedSolidsTargetG,
          spillG: spillTargetG,
          finalTempC: 78.0,
          cupPreheatWaterG: 300,
          panStagingRecovered: this.recipe.check === "dropped-pan-recovery",
        };
      }
    }

    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(2)),
      mode: this.recipe.mode,
      hob: this.recipe.hob,
      tea: this.recipe.tea,
      phase,
      stage,
      sink: {
        tapActive,
        dirtyPanInSink,
        panCleaned,
        cupPreheatWaterG,
      },
      panStaging: {
        trayPosZUp,
        panBPosZUp,
        panBTiltRad,
        insertSeated,
        stagedAtReceiver,
        recoveryAttempt,
      },
      scale: {
        displayedG: Number(displayedG.toFixed(1)),
        panDeflectionM,
        gingerG,
        teaG,
        sugarG,
        weighBowlPosZUp,
        weighBowlTiltRad,
      },
      hobStation: {
        powerKw,
        coilActive,
        panAPosZUp,
        panATiltRad,
        panALidSeated,
        panAMassG: Number(panAMassG.toFixed(1)),
        panATempC: Number(panATempC.toFixed(1)),
        evaporatedG: Number(evaporatedG.toFixed(1)),
        pouringRateGS,
      },
      straining: {
        strainerPosZUp,
        retainedSolidsG,
        spillG,
        strainedMassG,
        lateSeconds,
        disposition,
      },
      finishing: {
        milkAddedG,
        sugarAddedG,
        panBMassG: Number(panBMassG.toFixed(1)),
        panBTempC: Number(panBTempC.toFixed(1)),
        servedMassG: Number(servedMassG.toFixed(1)),
        servings,
        cupsPreheated,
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
