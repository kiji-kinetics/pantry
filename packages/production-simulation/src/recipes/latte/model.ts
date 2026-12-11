import type { EspressoMachine } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import {
  RecipePlayback,
  arcVec3,
  clamp,
  cobotSample,
  lerp,
  lerpVec3,
  smoothstep,
  stageAt,
  stageSpan,
  tiltPointZUp,
  tipBackedTcp,
} from "../recipe-playback";
import { LATTE_STAGES } from "./stages.ts";

export type LatteProcessCheck =
  "none" | "overheated-milk" | "low-steam-pressure";

export type LatteRecipeConfig = Readonly<{
  revision: 1;
  appliance: EspressoMachine;
  milkG: number;
  targetMilkC: number;
  check: LatteProcessCheck;
}>;

export type LattePhase =
  | "place-cup"
  | "espresso-shot"
  | "transfer-cup"
  | "grasp-pitcher"
  | "steam-stretch"
  | "steam-whirlpool"
  | "pour-latte"
  | "return-pitcher"
  | "completed"
  | "failed";

export type LatteOutcome =
  | Readonly<{
      kind: "completed";
      espressoG: number;
      steamedMilkG: number;
      condensedSteamG: number;
      totalBeverageG: number;
      finalCupTempC: number;
      peakMilkTempC: number;
      microfoamExpansion: number;
    }>
  | Readonly<{
      kind: "failed";
      reason: string;
    }>;

export type LatteSample = Readonly<{
  step: number;
  timeS: number;
  appliance: EspressoMachine;
  phase: LattePhase;
  stage: string;
  espresso: Readonly<{
    brewPressureBar: number;
    shotElapsedS: number;
    shotDurationS: number;
    coffeeBoilerC: number;
    steamBoilerC: number;
    steamPressureBar: number;
    steamValveOpen: boolean;
    wandAngleDeg: number;
  }>;
  cup: Readonly<{
    /** Z-up station coordinates `[mx, my, mz]`. */
    posZUp: readonly [number, number, number];
    espressoMassG: number;
    milkMassG: number;
    totalMassG: number;
    temperatureC: number;
    cremaCoverage: number;
    latteArtProgress: number;
  }>;
  pitcher: Readonly<{
    /** Z-up station coordinates `[mx, my, mz]`. */
    posZUp: readonly [number, number, number];
    /** Pitch tilt in radians around Z for steaming and pouring (`+tilt` tips `-X` spout down). */
    tiltRad: number;
    /** Roll angle in radians for lateral rosetta oscillation. */
    wobbleRad: number;
    milkMassG: number;
    temperatureC: number;
    foamExpansion: number;
    vortexRadPerS: number;
    pouringRateGS: number;
  }>;
  cobot: Readonly<{
    /** Z-up end-effector pad-center target `[mx, my, mz]`. */
    toolZUp: readonly [number, number, number];
    wristYawRad: number;
    wristPitchRad: number;
    wristRollRad: number;
    fingerOpeningM: number;
    holding: "cup" | "pitcher" | "none";
  }>;
  outcome: LatteOutcome | null;
}>;

type Vec3 = readonly [number, number, number];

/**
 * Shared Z-up barista station geometry calibrated to La Marzocco Linea Classic S,
 * Victoria Arduino Eagle One, porcelain latte bowl, 600 mL milk pitcher, and FAIRINO FR10.
 */
export const LATTE_GEOMETRY = {
  robotBaseZUp: [-0.56, -0.66, -0.03] as Vec3,
  gripperTipOffsetM: 0.127,
  pitcherHandleLocalXYZ: [0.058, 0, 0.006] as Vec3,
  pitcherSpoutLocalXZ: [-0.044, 0.053] as readonly [number, number],
  cupYawRad: Math.PI * 0.44,
  pitcherYawRad: Math.PI * 0.5,
} as const;

export type LatteTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

export function latteTimelineStages(): readonly LatteTimelineStage[] {
  return [
    {
      id: "espresso",
      label: "1 · Place cup & 9-bar shot",
      ...stageSpan(LATTE_STAGES, "place-cup", "transfer-cup"),
    },
    {
      id: "stretch",
      label: "2 · Pitcher grasp & steam stretch",
      ...stageSpan(LATTE_STAGES, "grasp-pitcher", "steam-stretch"),
    },
    {
      id: "whirlpool",
      label: "3 · Whirlpool microfoam roll",
      ...stageSpan(LATTE_STAGES, "steam-whirlpool", "steam-whirlpool"),
    },
    {
      id: "pour",
      label: "4 · Rosetta free-pour latte art",
      ...stageSpan(LATTE_STAGES, "pour-latte", "pour-latte"),
    },
    {
      id: "serve",
      label: "5 · Return pitcher & serve latte",
      ...stageSpan(LATTE_STAGES, "return-pitcher", "return-pitcher"),
    },
  ];
}

/**
 * Deterministic thermodynamic & kinematic simulation engine for the FAIRINO FR10
 * Caffe Latte station (9-bar espresso extraction + 1.35-bar steam wand aeration
 * & whirlpool texturing + rosetta free-pour latte art).
 */
export class LatteSimulationEngine {
  private stepCount = 0;
  private readonly playback = new RecipePlayback<LatteSample>(
    this.sampleAt.bind(this),
  );
  private readonly dt = 0.04;
  private milkTempC = 4.0;
  private pitcherMilkG: number;
  private condensedSteamG = 0;
  private foamExpansion = 1.0;
  private vortexRadPerS = 0;
  private cupEspressoG = 0;
  private cupMilkG = 0;
  private cupTempC = 22.0;
  private peakMilkTempC = 4.0;
  private latteArtProgress = 0;

  constructor(private readonly recipe: LatteRecipeConfig) {
    this.pitcherMilkG = recipe.milkG;
  }

  initialSample(): LatteSample {
    return this.computeSample(0);
  }

  stepBatch(steps: number): readonly LatteSample[] {
    return this.playback.stepBatch(steps);
  }

  private sampleAt(step: number): LatteSample {
    this.stepCount = step;
    return this.computeSample(step * this.dt);
  }

  private computeSample(t: number): LatteSample {
    const G = LATTE_GEOMETRY;
    const isLinea = this.recipe.appliance === "linea";
    const dripCupZUp: Vec3 = isLinea
      ? [-0.12, -0.195, 0.228]
      : [-0.094, -0.17, 0.171];
    const coasterCupZUp: Vec3 = isLinea
      ? [-0.12, -0.375, 0.228]
      : [-0.094, -0.35, 0.171];
    const rinserPitcherZUp: Vec3 = isLinea
      ? [0.28, -0.355, 0.249]
      : [0.25, -0.335, 0.192];
    const wandSteamZUp: Vec3 = isLinea
      ? [0.323, -0.288, 0.248]
      : [0.299, -0.271, 0.2];
    const brewButtonSurfaceZUp: Vec3 = isLinea
      ? [-0.08, -0.248, 0.415]
      : [-0.071, -0.216, 0.345];
    const brewButtonTcp = tipBackedTcp(
      brewButtonSurfaceZUp,
      G.cupYawRad,
      0,
      0.018,
    );
    const hoverZUp: Vec3 = isLinea
      ? [-0.18, -0.36, 0.32]
      : [-0.16, -0.33, 0.27];

    const cupTcp = (cupPos: Vec3): Vec3 => [
      cupPos[0],
      cupPos[1],
      cupPos[2] + 0.002,
    ];
    const pitcherHandleTcp = (pitcherPos: Vec3, tiltRad: number): Vec3 =>
      tiltPointZUp(pitcherPos, -tiltRad, G.pitcherHandleLocalXYZ);

    let phase: LattePhase = "place-cup";
    let stage =
      "Prepared station · porcelain latte bowl & chilled milk pitcher";
    let brewPressureBar = 0;
    let shotElapsedS = 0;
    const shotDurationS = LATTE_STAGES.seconds["espresso-shot"];
    const at = stageAt(LATTE_STAGES, t);
    let coffeeBoilerC = 93.0;
    let steamBoilerC =
      this.recipe.check === "low-steam-pressure" ? 107.5 : 126.0;
    let steamPressureBar =
      this.recipe.check === "low-steam-pressure" ? 0.42 : 1.38;
    let steamValveOpen = false;
    let wandAngleDeg = 0;

    let cupPosZUp: Vec3 = coasterCupZUp;
    let pitcherPosZUp: Vec3 = rinserPitcherZUp;
    let pitcherTiltRad = 0;
    let pitcherWobbleRad = 0;
    let pouringRateGS = 0;

    let toolZUp: Vec3 = cupTcp(coasterCupZUp);
    let wristYawRad = G.cupYawRad;
    let wristPitchRad = 0.08;
    let wristRollRad = 0;
    let fingerOpeningM = 0.028;
    let holding: "cup" | "pitcher" | "none" = "cup";
    let outcome: LatteOutcome | null = null;

    if (t <= 0.0001) {
      this.milkTempC = 4.0;
      this.pitcherMilkG = this.recipe.milkG;
      this.condensedSteamG = 0;
      this.foamExpansion = 1.0;
      this.vortexRadPerS = 0;
      this.cupEspressoG = 0;
      this.cupMilkG = 0;
      this.cupTempC = 22.0;
      this.peakMilkTempC = 4.0;
      this.latteArtProgress = 0;
    } else if (at.id === "place-cup") {
      // 1a. Place porcelain latte bowl onto left group drip grate (0..2.4 s)
      phase = "place-cup";
      cupPosZUp = arcVec3(coasterCupZUp, dripCupZUp, at.progress, 0.018);
      toolZUp = cupTcp(cupPosZUp);
      wristYawRad = G.cupYawRad;
      holding = "cup";
      fingerOpeningM = 0.028;
      stage = "FR10 placing 240 mL porcelain latte bowl on drip grate";
    } else if (at.id === "espresso-shot") {
      // 1b. 16-second 9-bar double espresso extraction (2.4..18.4 s)
      phase = "espresso-shot";
      cupPosZUp = dripCupZUp;
      shotElapsedS = clamp(at.elapsedS, 0, shotDurationS);
      brewPressureBar =
        shotElapsedS < 1.2
          ? lerp(0, 9.0, shotElapsedS / 1.2)
          : shotElapsedS > shotDurationS - 0.6
            ? lerp(9.0, 0, (shotElapsedS - (shotDurationS - 0.6)) / 0.6)
            : 9.0;
      this.cupEspressoG = clamp((shotElapsedS / shotDurationS) * 36.0, 0, 36.0);
      this.cupTempC = lerp(22.0, 64.0, shotElapsedS / shotDurationS);
      coffeeBoilerC =
        93.0 - Math.sin((shotElapsedS / shotDurationS) * Math.PI) * 0.45;

      const cupReleaseBack: Vec3 = [
        dripCupZUp[0] - 0.02,
        dripCupZUp[1] - 0.07,
        dripCupZUp[2] + 0.05,
      ];
      wristYawRad = G.cupYawRad;

      if (shotElapsedS < 0.7) {
        const s = shotElapsedS / 0.7;
        toolZUp =
          s < 0.4
            ? lerpVec3(cupTcp(dripCupZUp), cupReleaseBack, smoothstep(s / 0.4))
            : lerpVec3(
                cupReleaseBack,
                brewButtonTcp,
                smoothstep((s - 0.4) / 0.6),
              );
        fingerOpeningM =
          s < 0.4
            ? lerp(0.028, 0.036, s / 0.4)
            : lerp(0.036, 0.004, (s - 0.4) / 0.6);
        holding = "none";
        stage = "Cup seated · pressing left group brew button";
      } else if (shotElapsedS < 2.0) {
        const u = smoothstep((shotElapsedS - 0.7) / 1.3);
        toolZUp = lerpVec3(brewButtonTcp, hoverZUp, u);
        fingerOpeningM = lerp(0.004, 0.036, u);
        holding = "none";
        stage = `9-bar double espresso extraction (${shotElapsedS.toFixed(1)} s / ${shotDurationS} s)`;
      } else if (shotElapsedS < shotDurationS - 1.2) {
        toolZUp = hoverZUp;
        fingerOpeningM = 0.036;
        holding = "none";
        stage = `9-bar double espresso extraction (${shotElapsedS.toFixed(1)} s / ${shotDurationS} s)`;
      } else {
        const u = smoothstep((shotElapsedS - (shotDurationS - 1.2)) / 1.2);
        toolZUp = lerpVec3(hoverZUp, cupTcp(dripCupZUp), u);
        fingerOpeningM = lerp(0.036, 0.028, u);
        holding = u > 0.85 ? "cup" : "none";
        stage = "Completing 36 g espresso base · grasping latte bowl";
      }
    } else if (at.id === "transfer-cup") {
      // 1c. Transfer espresso bowl to front brass coaster (18.4..20.6 s)
      phase = "transfer-cup";
      shotElapsedS = shotDurationS;
      this.cupEspressoG = 36.0;
      cupPosZUp = arcVec3(dripCupZUp, coasterCupZUp, at.progress, 0.018);
      toolZUp = cupTcp(cupPosZUp);
      wristYawRad = G.cupYawRad;
      holding = "cup";
      fingerOpeningM = 0.028;
      stage = "FR10 transferring 36 g espresso bowl to front service coaster";
    } else if (at.id === "grasp-pitcher") {
      // 2a. Move across bar, grasp 600 mL stainless milk pitcher +X strap handle, and position at right steam wand (20.6..23.2 s)
      phase = "grasp-pitcher";
      shotElapsedS = shotDurationS;
      cupPosZUp = coasterCupZUp;
      const sub = at.progress;
      const rinserHandleTcp = pitcherHandleTcp(rinserPitcherZUp, 0);
      const rinserApproachTcp: Vec3 = [
        rinserHandleTcp[0],
        rinserHandleTcp[1] - 0.06,
        rinserHandleTcp[2] + 0.05,
      ];

      if (sub < 0.42) {
        const s = sub / 0.42;
        toolZUp = arcVec3(cupTcp(coasterCupZUp), rinserApproachTcp, s, 0.08);
        wristYawRad = lerp(G.cupYawRad, G.pitcherYawRad, smoothstep(s));
        wristPitchRad = lerp(0.08, 0, smoothstep(s));
        fingerOpeningM = 0.034;
        holding = "none";
        stage = "FR10 moving to grasp 600 mL stainless milk pitcher (4.0 °C)";
      } else if (sub < 0.6) {
        const s = smoothstep((sub - 0.42) / 0.18);
        toolZUp = lerpVec3(rinserApproachTcp, rinserHandleTcp, s);
        wristYawRad = G.pitcherYawRad;
        wristPitchRad = 0;
        fingerOpeningM = lerp(0.034, 0.004, s);
        holding = s > 0.8 ? "pitcher" : "none";
        stage = "Clamping onto stainless pitcher strap handle";
      } else {
        const s = (sub - 0.6) / 0.4;
        pitcherPosZUp = arcVec3(rinserPitcherZUp, wandSteamZUp, s, 0.03);
        pitcherTiltRad = lerp(0, 0.14, smoothstep(s));
        wandAngleDeg = lerp(0, 22, smoothstep(s));
        toolZUp = pitcherHandleTcp(pitcherPosZUp, pitcherTiltRad);
        wristYawRad = G.pitcherYawRad;
        wristPitchRad = lerp(0, 0.18, smoothstep(s));
        wristRollRad = -pitcherTiltRad;
        fingerOpeningM = 0.004;
        holding = "pitcher";
        stage = "Submerging right steam wand tip below chilled milk meniscus";
      }
    } else if (at.id === "steam-stretch") {
      // 2b. Steam stretch / paper-tearing microfoam aeration (23.2..31.0 s)
      phase = "steam-stretch";
      shotElapsedS = shotDurationS;
      cupPosZUp = coasterCupZUp;
      steamValveOpen = true;
      wandAngleDeg = 22;
      const stretchProgress = clamp(at.progress, 0, 1);
      pitcherPosZUp = [
        wandSteamZUp[0],
        wandSteamZUp[1],
        wandSteamZUp[2] - stretchProgress * 0.008,
      ];
      pitcherTiltRad = lerp(0.14, 0.18, smoothstep(stretchProgress));
      toolZUp = pitcherHandleTcp(pitcherPosZUp, pitcherTiltRad);
      wristYawRad = G.pitcherYawRad;
      wristPitchRad = 0.18;
      wristRollRad = -pitcherTiltRad;
      holding = "pitcher";
      fingerOpeningM = 0.004;

      const targetStretchC =
        this.recipe.check === "low-steam-pressure" ? 21.0 : 37.5;
      this.milkTempC = lerp(4.0, targetStretchC, stretchProgress);
      this.peakMilkTempC = Math.max(this.peakMilkTempC, this.milkTempC);
      this.condensedSteamG = stretchProgress * 4.2;
      this.foamExpansion =
        this.recipe.check === "low-steam-pressure"
          ? lerp(1.0, 1.06, stretchProgress)
          : this.recipe.check === "overheated-milk"
            ? lerp(1.0, 1.48, stretchProgress)
            : lerp(1.0, 1.28, stretchProgress);
      this.vortexRadPerS = lerp(2.0, 9.5, stretchProgress);
      steamBoilerC =
        this.recipe.check === "low-steam-pressure"
          ? 106.2
          : 126.0 - stretchProgress * 0.6;
      steamPressureBar =
        this.recipe.check === "low-steam-pressure"
          ? 0.38
          : 1.38 - stretchProgress * 0.06;
      stage = `Steam aeration stretch · entraining microfoam (${this.milkTempC.toFixed(1)} °C · ${Math.round((this.foamExpansion - 1) * 100)}% expansion)`;
    } else if (at.id === "steam-whirlpool") {
      // 3. Whirlpool texturing roll to target sweetness temperature (31.0..41.0 s)
      phase = "steam-whirlpool";
      shotElapsedS = shotDurationS;
      cupPosZUp = coasterCupZUp;
      const rollProgress = clamp(at.progress, 0, 1);
      steamValveOpen = rollProgress < 0.88;
      wandAngleDeg =
        rollProgress < 0.88 ? 22 : lerp(22, 0, (rollProgress - 0.88) / 0.12);

      const liftU = smoothstep(Math.min(1, rollProgress / 0.15));
      pitcherPosZUp = [
        wandSteamZUp[0],
        wandSteamZUp[1],
        lerp(wandSteamZUp[2] - 0.008, wandSteamZUp[2] + 0.006, liftU),
      ];
      pitcherTiltRad = lerp(0.18, 0.22, liftU);
      toolZUp = pitcherHandleTcp(pitcherPosZUp, pitcherTiltRad);
      wristYawRad = G.pitcherYawRad;
      wristPitchRad = 0.18;
      wristRollRad = -pitcherTiltRad;
      holding = "pitcher";
      fingerOpeningM = 0.004;

      const finalTargetC =
        this.recipe.check === "overheated-milk"
          ? 74.5
          : this.recipe.check === "low-steam-pressure"
            ? 38.0
            : this.recipe.targetMilkC;
      const startRollC =
        this.recipe.check === "low-steam-pressure" ? 21.0 : 37.5;
      this.milkTempC = lerp(startRollC, finalTargetC, smoothstep(rollProgress));
      this.peakMilkTempC = Math.max(this.peakMilkTempC, this.milkTempC);
      this.condensedSteamG = 4.2 + rollProgress * 5.4;
      this.vortexRadPerS = steamValveOpen
        ? 16.5
        : lerp(16.5, 4.0, (rollProgress - 0.88) / 0.12);

      if (this.recipe.check === "low-steam-pressure" && rollProgress > 0.72) {
        phase = "failed";
        steamValveOpen = false;
        const reason =
          "Steam boiler pressure dropped to 0.35 bar (milk reached only 36.2 °C; minimum 58 °C required for service).";
        stage = reason;
        outcome = { kind: "failed", reason };
      } else {
        stage = `Whirlpool microfoam texturing roll (${this.milkTempC.toFixed(1)} °C / ${finalTargetC.toFixed(0)} °C)`;
      }
    } else if (at.id === "pour-latte") {
      // 4. Free-pour Rosetta latte art into the 36 g espresso bowl (41.0..53.0 s)
      phase = "pour-latte";
      shotElapsedS = shotDurationS;
      cupPosZUp = coasterCupZUp;
      wandAngleDeg = 0;
      steamValveOpen = false;
      const pourWindow = at.progress;

      const highPourZUp: Vec3 = [
        coasterCupZUp[0] + 0.072,
        coasterCupZUp[1],
        coasterCupZUp[2] + 0.088,
      ];
      const lowArtPourZUp: Vec3 = [
        coasterCupZUp[0] + 0.062,
        coasterCupZUp[1],
        coasterCupZUp[2] + 0.056,
      ];

      if (pourWindow < 0.18) {
        const s = pourWindow / 0.18;
        const startPos: Vec3 = [
          wandSteamZUp[0],
          wandSteamZUp[1],
          wandSteamZUp[2] + 0.006,
        ];
        pitcherPosZUp = arcVec3(startPos, highPourZUp, s, 0.045);
        pitcherTiltRad = lerp(0.22, 0.54, smoothstep(s));
        pouringRateGS = 0;
        this.vortexRadPerS = lerp(4.0, 2.0, smoothstep(s));
        stage =
          "Swirling microfoam & positioning pitcher spout over espresso crema";
      } else if (pourWindow < 0.54) {
        const u = clamp((pourWindow - 0.18) / 0.36, 0, 1);
        pitcherPosZUp = lerpVec3(highPourZUp, lowArtPourZUp, smoothstep(u));
        pitcherTiltRad = lerp(0.54, 0.82, smoothstep(u));
        pouringRateGS = 18.5;
        const pouredFraction = u * 0.48;
        this.cupMilkG = this.recipe.milkG * pouredFraction;
        this.pitcherMilkG = Math.max(
          0,
          this.recipe.milkG + this.condensedSteamG - this.cupMilkG,
        );
        this.latteArtProgress = u * 0.22;
        stage = `High canvas pour · sinking steamed milk under espresso crema (${(36 + this.cupMilkG).toFixed(0)} g)`;
      } else {
        const u = clamp((pourWindow - 0.54) / 0.46, 0, 1);
        const pullThrough = u > 0.78 ? smoothstep((u - 0.78) / 0.22) : 0;
        pitcherPosZUp = [
          lowArtPourZUp[0] - pullThrough * 0.024,
          lowArtPourZUp[1] + Math.sin(t * 12.0) * (1 - pullThrough) * 0.005,
          lowArtPourZUp[2] + pullThrough * 0.024,
        ];
        pitcherTiltRad = lerp(0.82, 1.04, smoothstep(u));
        pitcherWobbleRad = Math.sin(t * 12.0) * (1 - pullThrough) * 0.1;
        pouringRateGS = lerp(19.5, 8.0, pullThrough);
        const pouredFraction = 0.48 + u * 0.52;
        this.cupMilkG = this.recipe.milkG * pouredFraction;
        this.pitcherMilkG = Math.max(
          0,
          (this.recipe.milkG + this.condensedSteamG) * (1 - pouredFraction),
        );
        this.latteArtProgress = clamp(0.22 + u * 0.78, 0, 1);
        stage =
          pullThrough > 0.1
            ? "Pulling fine milk stream through Rosetta leaves to form heart stem"
            : "Pitcher spout lowered · oscillating wrist for Rosetta microfoam leaves";
      }

      this.cupTempC =
        (36 * 61.0 + this.cupMilkG * (this.milkTempC - 1.2)) /
        Math.max(36, 36 + this.cupMilkG);
      toolZUp = pitcherHandleTcp(pitcherPosZUp, pitcherTiltRad);
      wristYawRad = G.pitcherYawRad;
      wristPitchRad =
        pourWindow < 0.18 ? lerp(0.18, 0, smoothstep(pourWindow / 0.18)) : 0;
      wristRollRad = -pitcherTiltRad;
      holding = "pitcher";
      fingerOpeningM = 0.004;
    } else {
      // 5. Return empty stainless pitcher to counter rinser & retract Cobot (53.0..56.0 s)
      const rawU = clamp(at.progress, 0, 1);
      shotElapsedS = shotDurationS;
      cupPosZUp = coasterCupZUp;
      const pourEndZUp: Vec3 = [
        coasterCupZUp[0] + 0.038,
        coasterCupZUp[1],
        coasterCupZUp[2] + 0.08,
      ];
      const placeU = smoothstep(clamp(rawU / 0.56, 0, 1));
      pitcherPosZUp = arcVec3(
        pourEndZUp,
        rinserPitcherZUp,
        clamp(rawU / 0.56, 0, 1),
        0.04,
      );
      pitcherTiltRad = lerp(1.04, 0, placeU);
      pouringRateGS = 0;
      this.cupEspressoG = 36.0;
      this.cupMilkG = this.recipe.milkG;
      this.pitcherMilkG = 0;
      this.latteArtProgress = 1.0;
      this.cupTempC =
        (36 * 61.0 + this.recipe.milkG * (this.milkTempC - 1.5)) /
        (36 + this.recipe.milkG);

      const rinserHandleTcp = pitcherHandleTcp(rinserPitcherZUp, 0);
      const homeParkZUp: Vec3 = [-0.28, -0.37, 0.3];

      if (rawU <= 0.56) {
        toolZUp = pitcherHandleTcp(pitcherPosZUp, pitcherTiltRad);
        wristYawRad = G.pitcherYawRad;
        wristPitchRad = 0;
        wristRollRad = -pitcherTiltRad;
        holding = rawU < 0.5 ? "pitcher" : "none";
        fingerOpeningM =
          rawU > 0.48 ? lerp(0.004, 0.034, (rawU - 0.48) / 0.08) : 0.004;
      } else {
        const retractU = (rawU - 0.56) / 0.44;
        toolZUp = arcVec3(rinserHandleTcp, homeParkZUp, retractU, 0.08);
        wristYawRad = lerp(G.pitcherYawRad, G.cupYawRad, smoothstep(retractU));
        wristPitchRad = lerp(0, 0.08, smoothstep(retractU));
        wristRollRad = 0;
        holding = "none";
        fingerOpeningM = 0.034;
      }

      if (t >= LATTE_STAGES.endS - 1e-6) {
        if (this.recipe.check === "overheated-milk") {
          phase = "failed";
          const reason =
            "Milk overheated to 74.5 °C during steaming (lactose scorched and microfoam separated above 70 °C limit).";
          stage = reason;
          outcome = { kind: "failed", reason };
        } else {
          phase = "completed";
          stage = "Caffe Latte served · Rosetta microfoam art on front coaster";
          outcome = {
            kind: "completed",
            espressoG: 36.0,
            steamedMilkG: this.recipe.milkG,
            condensedSteamG: Number(this.condensedSteamG.toFixed(1)),
            totalBeverageG: 36.0 + this.recipe.milkG,
            finalCupTempC: Number(this.cupTempC.toFixed(1)),
            peakMilkTempC: Number(this.peakMilkTempC.toFixed(1)),
            microfoamExpansion: Number(this.foamExpansion.toFixed(2)),
          };
        }
      } else {
        phase = "return-pitcher";
        stage = "Returning stainless milk pitcher to counter rinser pad";
      }
    }

    return {
      step: this.stepCount,
      timeS: Number(t.toFixed(3)),
      appliance: this.recipe.appliance,
      phase,
      stage,
      espresso: {
        brewPressureBar: Number(brewPressureBar.toFixed(2)),
        shotElapsedS: Number(shotElapsedS.toFixed(2)),
        shotDurationS,
        coffeeBoilerC: Number(coffeeBoilerC.toFixed(1)),
        steamBoilerC: Number(steamBoilerC.toFixed(1)),
        steamPressureBar: Number(steamPressureBar.toFixed(2)),
        steamValveOpen,
        wandAngleDeg: Number(wandAngleDeg.toFixed(1)),
      },
      cup: {
        posZUp: cupPosZUp,
        espressoMassG: Number(this.cupEspressoG.toFixed(1)),
        milkMassG: Number(this.cupMilkG.toFixed(1)),
        totalMassG: Number((this.cupEspressoG + this.cupMilkG).toFixed(1)),
        temperatureC: Number(this.cupTempC.toFixed(1)),
        cremaCoverage: clamp(this.cupEspressoG / 12, 0, 1),
        latteArtProgress: Number(this.latteArtProgress.toFixed(3)),
      },
      pitcher: {
        posZUp: pitcherPosZUp,
        tiltRad: Number(pitcherTiltRad.toFixed(4)),
        wobbleRad: Number(pitcherWobbleRad.toFixed(4)),
        milkMassG: Number(this.pitcherMilkG.toFixed(1)),
        temperatureC: Number(this.milkTempC.toFixed(1)),
        foamExpansion: Number(this.foamExpansion.toFixed(2)),
        vortexRadPerS: Number(this.vortexRadPerS.toFixed(2)),
        pouringRateGS: Number(pouringRateGS.toFixed(1)),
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
