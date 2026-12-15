import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  LatteSimulationEngine,
  latteTimelineStages,
  type LattePhase,
  type LatteRecipeConfig,
  type LatteSample,
} from "@kiji-kinetics/production-simulation/recipes/latte/model";
import { LatteScene, type LatteCameraPreset } from "./latte-scene";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import "../oven-workspace.css";
// The station readout uses the pour-over styles, so this view loads them itself.
import type { RecipeFrames } from "../shared/playback-controller";
import { LiveText } from "../shared/live";
import type { LiveSource } from "../shared/live-value";
import {
  espressoMuJoCoStage,
  grinderMuJoCoStage,
  RecipeMuJoCoKpiRows,
  RecipeMuJoCoLedgerRows,
  useRecipeMuJoCo,
  type RecipeMuJoCoState,
} from "../shared/recipe-mujoco";
import {
  RecipeMeter,
  RecipeStageReadout,
  RecipeStation,
  RecipeStepPills,
  type RecipeStep,
} from "../shared/recipe-station";
import {
  RecipePlaybackWorkspace,
  type RecipeContent,
  type RecipeRun,
  type RecipeRunView,
} from "../shared/recipe-workspace";

const MESSAGES = defineMessages({
  en: {
    title: (machine: string) => `Caffe Latte · ${machine} & FAIRINO FR10`,
    steps: {
      espresso: { label: "1 · Espresso", detail: "9 bar · 36 g" },
      stretch: { label: "2 · Stretch", detail: "1.4 bar · 37 °C" },
      whirlpool: { label: "3 · Whirlpool", detail: "Roll · 63 °C" },
      pour: { label: "4 · Rosetta", detail: "Free-pour art" },
      serve: { label: "5 · Serve", detail: "Pitcher back" },
    },
    cameras: {
      steam: "Steam wand close-up",
      pour: "Latte pour close-up",
      overhead: "Overhead latte art",
    },
    unavailable: "The latte station visual is unavailable.",
    label: "Accepted caffe latte station state",
    canvasLabel:
      "3D FAIRINO FR10 Cobot and La Marzocco Linea Classic S milk steaming and Rosetta latte art station",
    progress: "Latte cycle progress",
    pitcher: "Pitcher milk",
    pitcherText: (milkG: string, tempC: string, foam: number) =>
      `${milkG} g at ${tempC} °C · ${foam}% microfoam`,
    bowl: "Latte bowl",
    bowlText: (
      totalG: string,
      espressoG: string,
      milkG: string,
      tempC: string,
    ) =>
      `${totalG} g (${espressoG} g espresso + ${milkG} g milk) at ${tempC} °C`,
    art: "Rosetta art",
    artText: (pattern: number) => `${pattern}% pattern`,
    yieldText: (totalG: string, tempC: string) => `${totalG} g at ${tempC} °C`,
    foamText: (expansion: number) => `${expansion}% volume expansion`,
    completed: "Caffe Latte completed with Rosetta microfoam art.",
    reset: "Station reset to t = 0.00 s.",
    prepared: "Station prepared at t = 0.00 s.",
    summary: (totalG: string, tempC: string) =>
      ` Caffe Latte served · ${totalG} g at ${tempC} °C`,
    scenario: (espressoG: number, milkG: number, milkC: number) =>
      `FAIRINO FR10 Cobot operating the dual-boiler espresso and steam station: ${espressoG} g 9-bar double espresso base, ${milkG} g chilled milk steamed to ${milkC} °C with whirlpool microfoam texturing, and a free-pour Rosetta latte art finish.`,
    balance: "Modelled latte mass & thermal balance",
    espressoBase: "Espresso base (9 bar)",
    steamedMilk: "Steamed microfoam milk",
    totalYield: "Total Caffe Latte yield",
    expansion: "Microfoam expansion",
  },
  ja: {
    title: (machine) => `カフェラテ · ${machine} と FAIRINO FR10`,
    steps: {
      espresso: { label: "1 · エスプレッソ", detail: "9 bar · 36 g" },
      stretch: { label: "2 · スチーミング", detail: "1.4 bar · 37 °C" },
      whirlpool: { label: "3 · 渦を作る", detail: "ロール · 63 °C" },
      pour: { label: "4 · ロゼッタ", detail: "フリーポア" },
      serve: { label: "5 · 提供", detail: "ピッチャーを戻す" },
    },
    cameras: {
      steam: "スチームノズルを近くで",
      pour: "ラテを注ぐところを近くで",
      overhead: "ラテアートを真上から",
    },
    unavailable: "ラテのステーションを表示できません。",
    label: "カフェラテのステーションの確定状態",
    canvasLabel:
      "FAIRINO FR10 協働ロボットと La Marzocco Linea Classic S によるミルクのスチーミングとロゼッタのラテアートのステーションの3D表示",
    progress: "ラテの進み具合",
    pitcher: "ピッチャーのミルク",
    pitcherText: (milkG, tempC, foam) =>
      `${milkG} g · ${tempC} °C · マイクロフォーム ${foam}%`,
    bowl: "ラテボウル",
    bowlText: (totalG, espressoG, milkG, tempC) =>
      `${totalG} g（エスプレッソ ${espressoG} g + ミルク ${milkG} g）· ${tempC} °C`,
    art: "ロゼッタ",
    artText: (pattern) => `模様 ${pattern}%`,
    yieldText: (totalG, tempC) => `${totalG} g · ${tempC} °C`,
    foamText: (expansion) => `体積 ${expansion}% 増`,
    completed: "ロゼッタのマイクロフォームのアートでカフェラテが完成しました。",
    reset: "ステーションを t = 0.00 秒に戻しました。",
    prepared: "ステーションを t = 0.00 秒で準備しました。",
    summary: (totalG, tempC) =>
      `杯のカフェラテを提供 · ${totalG} g · ${tempC} °C`,
    scenario: (espressoG, milkG, milkC) =>
      `FAIRINO FR10 協働ロボットがダブルボイラーのエスプレッソとスチームのステーションを操作します。9 bar のダブルエスプレッソ ${espressoG} g に、冷たいミルク ${milkG} g を ${milkC} °C までスチーミングして渦でマイクロフォームを作り、フリーポアのロゼッタで仕上げます。`,
    balance: "ラテの重さと温度のモデル値",
    espressoBase: "エスプレッソ（9 bar）",
    steamedMilk: "スチーミングしたマイクロフォームのミルク",
    totalYield: "カフェラテの合計の出来高",
    expansion: "マイクロフォームの膨らみ",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by stage id. */
const STAGE_NAMES: StageNames = {
  espresso: "カップを置いて 9 bar で抽出",
  stretch: "ピッチャーを持ってスチーミング",
  whirlpool: "渦でマイクロフォームを作る",
  pour: "ロゼッタのフリーポアのラテアート",
  serve: "ピッチャーを戻してラテを提供",
};

function latteSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "espresso", ...m.steps.espresso },
    { id: "stretch", ...m.steps.stretch },
    { id: "whirlpool", ...m.steps.whirlpool },
    { id: "pour", ...m.steps.pour },
    { id: "serve", ...m.steps.serve },
  ];
}

/** The messages of the Portal's language, for the readouts outside React. */
function messages(): Messages {
  return MESSAGES[portalLanguage()];
}

const PHASE_INDEX: Readonly<Record<LattePhase, number>> = {
  "place-cup": 0,
  "espresso-shot": 0,
  "transfer-cup": 0,
  "grasp-pitcher": 1,
  "steam-stretch": 1,
  "steam-whirlpool": 2,
  "pour-latte": 3,
  "return-pitcher": 4,
  completed: 5,
  failed: -1,
};

/** The double espresso under the milk, in grams. */
const ESPRESSO_BASE_G = 36;
/** The milk in the pitcher before the steam, in °C. */
const CHILLED_MILK_C = 4;

function cameras(
  m: Messages,
  stationView: string,
): readonly (readonly [LatteCameraPreset, string])[] {
  return [
    ["station", stationView],
    ["steam", m.cameras.steam],
    ["pour", m.cameras.pour],
    ["overhead", m.cameras.overhead],
  ];
}

function LattePhysicsView(
  props: Readonly<{
    appliance: "linea" | "eagle-one";
    /** The milk of the recipe and its target, for the bars of the readings. */
    milkG: number;
    targetMilkC: number;
    frames: LiveSource<RecipeFrames<LatteSample>>;
    mujoco: RecipeMuJoCoState;
  }>,
): React.ReactNode {
  const { appliance, frames, mujoco } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => new LatteScene(element, appliance)}
      sceneKey={appliance}
      unavailable={m.unavailable}
      attributes={(sample) => ({
        "data-latte-phase": sample.phase,
        "data-latte-step": String(sample.step),
        "data-mujoco-physics": mujoco.kind,
      })}
      label={m.label}
      canvasLabel={m.canvasLabel}
      camera="station"
      cameras={cameras(m, words.stationView)}
    >
      <RecipeStepPills
        frames={frames}
        label={m.progress}
        steps={() => latteSteps(m)}
        index={(sample) => PHASE_INDEX[sample.phase]}
      />
      <dl className="pour-over-kpi-strip">
        <RecipeStageReadout frames={frames} attribute="data-latte-stage" />
        <dt>{m.pitcher}</dt>
        <LiveText as="dd" source={frames} text={pitcherText} />
        <RecipeMeter
          frames={frames}
          share={(sample) =>
            (sample.pitcher.temperatureC - CHILLED_MILK_C) /
            (props.targetMilkC - CHILLED_MILK_C)
          }
        />
        <dt>{m.bowl}</dt>
        <LiveText as="dd" source={frames} text={bowlText} />
        <RecipeMeter
          frames={frames}
          share={(sample) =>
            sample.cup.totalMassG / (ESPRESSO_BASE_G + props.milkG)
          }
        />
        <dt>{m.art}</dt>
        <LiveText as="dd" source={frames} text={artText} />
        <RecipeMeter
          frames={frames}
          share={(sample) => sample.cup.latteArtProgress}
        />
        <RecipeMuJoCoKpiRows state={mujoco} />
      </dl>
      {physicsEvidenceVisible() && (
        <details>
          <summary>Equipment &amp; thermal details</summary>
          <dl>
            <dt>Machine</dt>
            <dd>
              {appliance === "linea"
                ? "La Marzocco Linea Classic S"
                : "Victoria Arduino Eagle One"}
            </dd>
            <dt>Steam boiler</dt>
            <LiveText as="dd" source={frames} text={boilerText} />
          </dl>
        </details>
      )}
    </RecipeStation>
  );
}

function pitcherText({ sample }: RecipeFrames<LatteSample>): string {
  return messages().pitcherText(
    sample.pitcher.milkMassG.toFixed(1),
    sample.pitcher.temperatureC.toFixed(1),
    Math.round((sample.pitcher.foamExpansion - 1) * 100),
  );
}

function bowlText({ sample }: RecipeFrames<LatteSample>): string {
  return messages().bowlText(
    sample.cup.totalMassG.toFixed(1),
    sample.cup.espressoMassG.toFixed(0),
    sample.cup.milkMassG.toFixed(0),
    sample.cup.temperatureC.toFixed(1),
  );
}

function artText({ sample }: RecipeFrames<LatteSample>): string {
  return messages().artText(Math.round(sample.cup.latteArtProgress * 100));
}

function boilerText({ sample }: RecipeFrames<LatteSample>): string {
  return `${sample.espresso.steamPressureBar.toFixed(2)} bar · ${sample.espresso.steamBoilerC.toFixed(1)} °C ${sample.espresso.steamValveOpen ? "(open)" : "(closed)"}`;
}

function espressoText({ sample }: RecipeFrames<LatteSample>): string {
  return `${sample.cup.espressoMassG.toFixed(1)} g`;
}

function milkText({ sample }: RecipeFrames<LatteSample>): string {
  return `${sample.cup.milkMassG.toFixed(1)} g`;
}

function yieldText({ sample }: RecipeFrames<LatteSample>): string {
  return messages().yieldText(
    sample.cup.totalMassG.toFixed(1),
    sample.cup.temperatureC.toFixed(1),
  );
}

function foamText({ sample }: RecipeFrames<LatteSample>): string {
  return messages().foamText(
    Math.round((sample.pitcher.foamExpansion - 1) * 100),
  );
}

const LATTE_RUN: RecipeRun<LatteSample, LatteRecipeConfig> = {
  model: (recipe) => new LatteSimulationEngine(recipe),
  stages: () => namedStages(latteTimelineStages(), STAGE_NAMES),
  outcomeNotice: (outcome) =>
    outcome.kind === "failed" ? outcome.reason : messages().completed,
  get resetNotice() {
    return messages().reset;
  },
  get notice() {
    return messages().prepared;
  },
  endS: () => 56,
};

/** The latte recipe has no scenario form: the recipe author sets it. */
export function LatteWorkspace(
  props: Readonly<{ recipe: LatteRecipeConfig; close(): void }>,
): React.ReactNode {
  const mujoco = useRecipeMuJoCo(
    "latte",
    `${props.recipe.appliance}:${props.recipe.milkG}:${props.recipe.targetMilkC}`,
    () => [
      grinderMuJoCoStage(
        "DF64",
        "miicoffee-df64-gen2",
        "latte-espresso-dose",
        0.018,
      ),
      espressoMuJoCoStage(props.recipe.appliance, "latte-espresso-shot", 0.036),
    ],
  );

  return (
    <RecipePlaybackWorkspace
      recipe={props.recipe}
      close={props.close}
      run={LATTE_RUN}
      simulationMode="mujoco"
      content={(run) => latteContent(run, mujoco)}
    />
  );
}

function latteContent(
  run: RecipeRunView<LatteSample, LatteRecipeConfig>,
  mujoco: RecipeMuJoCoState,
): RecipeContent {
  const { recipe, frames, outcome } = run;
  const m = messages();
  return {
    title: m.title(
      recipe.appliance === "linea" ? "Linea Classic S" : "Eagle One",
    ),
    scene: (
      <LattePhysicsView
        appliance={recipe.appliance}
        milkG={recipe.milkG}
        targetMilkC={recipe.targetMilkC}
        frames={frames}
        mujoco={mujoco}
      />
    ),
    summary:
      outcome?.kind === "completed" ? (
        <>
          <strong>1</strong>
          {m.summary(
            outcome.totalBeverageG.toFixed(1),
            outcome.finalCupTempC.toFixed(1),
          )}
        </>
      ) : null,
    scenario: (
      <>
        <p>{m.scenario(ESPRESSO_BASE_G, recipe.milkG, recipe.targetMilkC)}</p>
        <p role="status">{run.notice}</p>
      </>
    ),
    results: (
      <>
        <h4>{m.balance}</h4>
        <dl>
          <dt>{m.espressoBase}</dt>
          <LiveText as="dd" source={frames} text={espressoText} />
          <dt>{m.steamedMilk}</dt>
          <LiveText as="dd" source={frames} text={milkText} />
          <dt>{m.totalYield}</dt>
          <LiveText as="dd" source={frames} text={yieldText} />
          <dt>{m.expansion}</dt>
          <LiveText as="dd" source={frames} text={foamText} />
          <RecipeMuJoCoLedgerRows state={mujoco} />
        </dl>
      </>
    ),
    graph: { kind: "latte", milkG: recipe.milkG },
  };
}
