import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  GingerTeaSimulationEngine,
  gingerTeaTimelineStages,
  type GingerTeaCheck,
  type GingerTeaCobotPhase,
  type GingerTeaCobotRecipeConfig,
  type GingerTeaCobotSample,
  type GingerTeaHobModel,
  type GingerTeaLeaf,
  type GingerTeaWorkflowMode,
} from "@kiji-kinetics/production-simulation/recipes/ginger-tea/model";
import { GingerTeaScene, type GingerTeaCameraPreset } from "./ginger-tea-scene";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import "../oven-workspace.css";
// The station readout uses the pour-over styles, so this view loads them itself.
import type { RecipeFrames } from "../shared/playback-controller";
import { LiveText } from "../shared/live";
import type { LiveSource } from "../shared/live-value";
import {
  inductionHobItems,
  inductionHob,
  inductionHobTitle,
} from "../shared/induction-hob";
import { RecipeChoice, RecipeScenarioForm } from "../shared/recipe-form";
import {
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

type Frames = LiveSource<RecipeFrames<GingerTeaCobotSample>>;

const PHASE_INDEX: Readonly<Record<GingerTeaCobotPhase, number>> = {
  "stage-clean-pans": 0,
  "weigh-and-simmer-ginger": 1,
  "extract-tea": 2,
  "strain-and-inspect": 3,
  "finish-and-serve": 4,
  completed: 5,
  failed: -1,
};

const MESSAGES = defineMessages({
  en: {
    name: "Ginger Tea",
    titles: {
      milkTea:
        "Two-Pan Ginger Milk Tea · FR10 Pan-B Staging & 78 °C Milk Finishing",
      blackTea:
        "Ginger Black Tea · FR10 Clean-Pan Staging & Heat-Off Extraction",
    },
    blackSteps: {
      stage: { label: "1 · FR10 Pan Stage", detail: "Clean pan & pot" },
      simmer: { label: "2 · Ginger Simmer", detail: "450 g + 15 g" },
      steep: { label: "3 · Heat-Off Steep", detail: "8 g off-hob rest" },
      strain: { label: "4 · Strain & Review", detail: "415 g extract" },
      serve: { label: "5 · Sugar & Serve", detail: "435 g · 2 cups" },
    },
    milkSteps: {
      stage: { label: "1 · Wash & FR10 Stage", detail: "Pan-b in insert" },
      simmer: { label: "2 · Ginger Simmer", detail: "400 g + 15 g" },
      extract: { label: "3 · Assam Simmer", detail: "9 g · 3 min" },
      strain: { label: "4 · Strain to Pan-B", detail: "365 g extract" },
      finish: { label: "5 · Milk 78 °C & Serve", detail: "570 g · 2 cups" },
    },
    cameras: {
      panStaging: "FR10 pan-staging insert",
      hobStraining: "Hob & strainer",
      sinkService: "Wash sink & service",
    },
    unavailable: "The Ginger Tea workcell visual is unavailable.",
    label: "Accepted ginger tea station state",
    canvasLabel:
      "3D Ginger Tea and Two-Pan Ginger Milk Tea workcell with FAIRINO FR10 Cobot, rigid pan-staging insert, wash sink, Ohaus Ranger 3000 scale, Maruzen MIH-02C induction hob, heatproof rest, and fine mesh strainer",
    progress: "Ginger tea cycle progress",
    panStaging: "FR10 Pan Staging",
    staged: "Staged at receiving station",
    inFlight: "In-flight in rigid tray insert",
    displaced: "Insert displaced (recovery active)",
    recovery: (attempt: number) => ` · recovery #${attempt}`,
    hob: "Hob & Pan-A",
    hobText: (hob: string, massG: string, tempC: string, steamG: string) =>
      `${hob} · ${massG} g at ${tempC} °C (${steamG} g steam loss)`,
    straining: "Straining & Service",
    strainText: (
      strainedG: string,
      disposition: string,
      servedG: string,
      servings: number,
      tempC: string,
    ) =>
      `${strainedG} g strained (${disposition}) · ${servedG} g served (${servings} cups at ${tempC} °C)`,
    completed: (servings: number, servedG: number, tempC: string) =>
      `Served ${servings} cups (${servedG} g at ${tempC} °C).`,
    prepared: "Ginger Tea MuJoCo pan-staging workcell prepared at t = 0.00 s.",
    cups: (servings: number) => `${servings} cups`,
    open: " (",
    servedAt: (tempC: string) => `) served at ${tempC} °C`,
    balance: "Modelled Ginger Tea mass, pan custody & thermal balance",
    procedure: "Workflow procedure",
    milkProcedure:
      "Two-Pan Ginger Milk Tea (pan-a simmer → pan-b strain & 75–80 °C milk finish)",
    staging: "FR10 MuJoCo pan staging (`persistent-pan-staging/1`)",
    stagedPan: "200 mm clean pan staged in rigid 600 × 400 mm tray insert",
    inFlightStaging: "In-flight staging",
    recovered: " (recovered after displaced-pan fault)",
    extraction: "Extraction & fine-mesh straining",
    extractionText: (strainedG: string, solidsG: string, spillG: string) =>
      `${strainedG} g strained · ${solidsG} g wet solids · ${spillG} g spill`,
    finishing: "Finishing & service",
    finishingText: (
      servedG: string,
      servings: number,
      tempC: string,
      preheatG: number,
    ) =>
      `${servedG} g (${servings} cups) at ${tempC} °C · ${preheatG} g cup preheat water`,
    modeLabel: "Tea workflow mode",
    normalRun: "Normal run (FR10 pan-b staging + on-time straining + service)",
  },
  ja: {
    name: "ジンジャーティー",
    titles: {
      milkTea:
        "2つの鍋のジンジャーミルクティー · FR10 で鍋B を受け渡し、78 °C でミルク仕上げ",
      blackTea: "ジンジャー紅茶 · FR10 できれいな鍋を受け渡し、火を止めて抽出",
    },
    blackSteps: {
      stage: { label: "1 · FR10 で鍋を置く", detail: "きれいな鍋とポット" },
      simmer: { label: "2 · しょうがを煮る", detail: "450 g + 15 g" },
      steep: { label: "3 · 火を止めて蒸らす", detail: "8 g · コンロの外" },
      strain: { label: "4 · こして確認", detail: "抽出液 415 g" },
      serve: { label: "5 · 砂糖を入れて提供", detail: "435 g · 2杯" },
    },
    milkSteps: {
      stage: { label: "1 · 洗って FR10 で置く", detail: "鍋B をインサートに" },
      simmer: { label: "2 · しょうがを煮る", detail: "400 g + 15 g" },
      extract: { label: "3 · アッサムを煮出す", detail: "9 g · 3 分" },
      strain: { label: "4 · 鍋B にこす", detail: "抽出液 365 g" },
      finish: { label: "5 · ミルク 78 °C で提供", detail: "570 g · 2杯" },
    },
    cameras: {
      panStaging: "FR10 の鍋受け渡しインサート",
      hobStraining: "コンロとこし器",
      sinkService: "洗い場と提供",
    },
    unavailable: "ジンジャーティーのワークセルを表示できません。",
    label: "ジンジャーティーのステーションの確定状態",
    canvasLabel:
      "ジンジャーティーと2つの鍋のジンジャーミルクティーのワークセルの3D表示: FAIRINO FR10 協働ロボット、硬い鍋受け渡しインサート、洗い場、Ohaus Ranger 3000 はかり、Maruzen MIH-02C IH コンロ、耐熱台、目の細かいこし器",
    progress: "ジンジャーティーの進み具合",
    panStaging: "FR10 の鍋の受け渡し",
    staged: "受け取り位置に置きました",
    inFlight: "硬い天板インサートで運んでいます",
    displaced: "インサートがずれました（復旧中）",
    recovery: (attempt) => ` · 復旧 ${attempt}回目`,
    hob: "コンロと鍋A",
    hobText: (hob, massG, tempC, steamG) =>
      `${hob} · ${massG} g · ${tempC} °C（蒸発 ${steamG} g）`,
    straining: "こしと提供",
    strainText: (strainedG, disposition, servedG, servings, tempC) =>
      `${strainedG} g をこしました（${disposition}）· ${servedG} g を提供（${servings}杯、${tempC} °C）`,
    completed: (servings, servedG, tempC) =>
      `${servings}杯を提供しました（${servedG} g、${tempC} °C）。`,
    prepared:
      "ジンジャーティーの MuJoCo 鍋受け渡しワークセルを t = 0.00 秒で準備しました。",
    cups: (servings) => `${servings}杯`,
    open: "（",
    servedAt: (tempC) => `）を ${tempC} °C で提供`,
    balance: "ジンジャーティーの重さ、鍋の受け渡し、温度のモデル値",
    procedure: "ワークフローの手順",
    milkProcedure:
      "2つの鍋のジンジャーミルクティー（鍋A で煮出し → 鍋B にこして 75〜80 °C でミルク仕上げ）",
    staging: "FR10 の MuJoCo 鍋受け渡し（`persistent-pan-staging/1`）",
    stagedPan:
      "200 mm のきれいな鍋を硬い 600 × 400 mm の天板インサートに置きました",
    inFlightStaging: "受け渡し中",
    recovered: "（鍋のずれの障害から復旧）",
    extraction: "抽出と目の細かいこし器",
    extractionText: (strainedG, solidsG, spillG) =>
      `${strainedG} g をこしました · 濡れた固形分 ${solidsG} g · こぼれ ${spillG} g`,
    finishing: "仕上げと提供",
    finishingText: (servedG, servings, tempC, preheatG) =>
      `${servedG} g（${servings}杯）· ${tempC} °C · カップを温めるお湯 ${preheatG} g`,
    modeLabel: "紅茶のワークフロー",
    normalRun: "通常の実行（FR10 で鍋B の受け渡し + 時間どおりにこす + 提供）",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by mode and stage id. */
const STAGE_NAMES: Readonly<Record<GingerTeaWorkflowMode, StageNames>> = {
  "black-tea": {
    "stage-clean-pans": "FR10 MuJoCo できれいな鍋と受け取り台を置く",
    "weigh-and-simmer-ginger": "しょうが 15 g と水 450 g をコンロで煮る",
    "extract-tea": "火を止めてアッサム/CTC を蒸らし、コンロの外で置く",
    "strain-and-inspect": "すぐに目の細かいこし器でこし、期限を確認",
    "finish-and-serve": "黒糖 20 g を溶かし、435 g を提供して洗う",
  },
  "two-pan-milk-tea": {
    "stage-clean-pans": "汚れた鍋を洗い、FR10 で硬いインサートに鍋B を置く",
    "weigh-and-simmer-ginger": "しょうが 15 g と水 400 g を鍋A で煮る",
    "extract-tea": "アッサム 9 g を鍋A で3分弱火で煮出す",
    "strain-and-inspect": "鍋A からきれいな鍋B にこし、期限を確認",
    "finish-and-serve":
      "ミルク 180 g と砂糖 25 g で 78 °C にし、カップを 300 g のお湯で温める",
  },
};

function blackTeaSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "stage", ...m.blackSteps.stage },
    { id: "simmer", ...m.blackSteps.simmer },
    { id: "steep", ...m.blackSteps.steep },
    { id: "strain", ...m.blackSteps.strain },
    { id: "serve", ...m.blackSteps.serve },
  ];
}

function milkTeaSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "stage", ...m.milkSteps.stage },
    { id: "simmer", ...m.milkSteps.simmer },
    { id: "extract", ...m.milkSteps.extract },
    { id: "strain", ...m.milkSteps.strain },
    { id: "finish", ...m.milkSteps.finish },
  ];
}

function cameras(
  m: Messages,
  stationView: string,
): readonly (readonly [GingerTeaCameraPreset, string])[] {
  return [
    ["station", stationView],
    ["pan-staging", m.cameras.panStaging],
    ["hob-straining", m.cameras.hobStraining],
    ["sink-service", m.cameras.sinkService],
  ];
}

function GingerTeaPhysicsView(
  props: Readonly<{ hob: GingerTeaHobModel; frames: Frames }>,
): React.ReactNode {
  const { hob, frames } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const hobTitle = inductionHobTitle(hob);
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => new GingerTeaScene(element, hob)}
      sceneKey={hob}
      unavailable={m.unavailable}
      attributes={(sample) => ({
        "data-ginger-tea-phase": sample.phase,
        "data-ginger-tea-step": String(sample.step),
      })}
      label={m.label}
      canvasLabel={m.canvasLabel}
      camera="station"
      cameras={cameras(m, words.stationView)}
    >
      <RecipeStepPills
        frames={frames}
        label={m.progress}
        steps={(sample) =>
          sample.mode === "black-tea" ? blackTeaSteps(m) : milkTeaSteps(m)
        }
        index={(sample) => PHASE_INDEX[sample.phase]}
      />
      <dl className="pour-over-kpi-strip">
        <RecipeStageReadout frames={frames} attribute="data-ginger-tea-stage" />
        <dt>{m.panStaging}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            `${
              sample.panStaging.stagedAtReceiver
                ? m.staged
                : sample.panStaging.insertSeated
                  ? m.inFlight
                  : m.displaced
            }${
              sample.panStaging.recoveryAttempt > 0
                ? m.recovery(sample.panStaging.recoveryAttempt)
                : ""
            }`
          }
        />
        <dt>{m.hob}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.hobText(
              hobTitle,
              sample.hobStation.panAMassG.toFixed(0),
              sample.hobStation.panATempC.toFixed(1),
              sample.hobStation.evaporatedG.toFixed(1),
            )
          }
        />
        <dt>{m.straining}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.strainText(
              sample.straining.strainedMassG.toFixed(0),
              sample.straining.disposition,
              sample.finishing.servedMassG.toFixed(0),
              sample.finishing.servings,
              sample.finishing.panBTempC.toFixed(1),
            )
          }
        />
      </dl>
      {physicsEvidenceVisible() && (
        <details>
          <summary>Equipment, wash &amp; mass-balance details</summary>
          <dl>
            <dt>Ohaus Ranger 3000</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${sample.scale.displayedG.toFixed(1)} g displayed · ${sample.scale.gingerG.toFixed(1)} g ginger · ${sample.scale.teaG.toFixed(1)} g tea · ${sample.scale.sugarG.toFixed(1)} g sugar`
              }
            />
            <dt>Wash sink &amp; cup preheat</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${sample.sink.panCleaned ? "Pans clean" : "Washing dirty pan"} · ${sample.sink.cupPreheatWaterG} g cup-preheat water`
              }
            />
          </dl>
        </details>
      )}
    </RecipeStation>
  );
}

const GINGER_TEA_RUN: RecipeRun<
  GingerTeaCobotSample,
  GingerTeaCobotRecipeConfig
> = {
  model: (recipe) => new GingerTeaSimulationEngine(recipe),
  stages: (recipe) =>
    namedStages(gingerTeaTimelineStages(recipe.mode), STAGE_NAMES[recipe.mode]),
  outcomeNotice: (outcome) =>
    outcome.kind === "failed"
      ? outcome.reason
      : MESSAGES[portalLanguage()].completed(
          outcome.servings,
          outcome.servedMassG,
          outcome.finalTempC.toFixed(1),
        ),
  get resetNotice() {
    return RECIPE_VIEW_WORDS[portalLanguage()].workcellReset;
  },
  get notice() {
    return MESSAGES[portalLanguage()].prepared;
  },
  endS: 60,
};

export function GingerTeaWorkspace(
  props: Readonly<{ recipe: GingerTeaCobotRecipeConfig; close(): void }>,
): React.ReactNode {
  return (
    <RecipePlaybackWorkspace
      recipe={props.recipe}
      close={props.close}
      run={GINGER_TEA_RUN}
      content={gingerTeaContent}
    />
  );
}

function gingerTeaContent(
  run: RecipeRunView<GingerTeaCobotSample, GingerTeaCobotRecipeConfig>,
): RecipeContent {
  const { recipe, frames, outcome } = run;
  const m = MESSAGES[portalLanguage()];
  const words = RECIPE_VIEW_WORDS[portalLanguage()];
  return {
    title:
      recipe.mode === "two-pan-milk-tea" ? m.titles.milkTea : m.titles.blackTea,
    scene: <GingerTeaPhysicsView hob={recipe.hob} frames={frames} />,
    summary:
      outcome?.kind === "completed" ? (
        <>
          <strong>{m.cups(outcome.servings)}</strong>
          {m.open}
          <strong>{outcome.servedMassG.toFixed(0)} g</strong>
          {m.servedAt(outcome.finalTempC.toFixed(0))}
        </>
      ) : null,
    scenario: (
      <GingerTeaScenarioForm
        recipe={recipe}
        notice={run.notice}
        apply={(next) => run.apply(next, words.scenarioApplied(m.name))}
      />
    ),
    results: (
      <>
        <h4>{m.balance}</h4>
        <dl>
          <dt>{m.procedure}</dt>
          <dd>
            {recipe.mode === "two-pan-milk-tea"
              ? m.milkProcedure
              : words.blackTeaMode}
          </dd>
          <dt>{m.staging}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              `${
                sample.panStaging.stagedAtReceiver
                  ? m.stagedPan
                  : m.inFlightStaging
              }${sample.panStaging.recoveryAttempt > 0 ? m.recovered : ""}`
            }
          />
          <dt>{m.extraction}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.extractionText(
                sample.straining.strainedMassG.toFixed(1),
                sample.straining.retainedSolidsG.toFixed(1),
                sample.straining.spillG.toFixed(1),
              )
            }
          />
          <dt>{m.finishing}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.finishingText(
                sample.finishing.servedMassG.toFixed(1),
                sample.finishing.servings,
                sample.finishing.panBTempC.toFixed(1),
                sample.sink.cupPreheatWaterG,
              )
            }
          />
        </dl>
      </>
    ),
    graph: { kind: "ginger-tea", mode: recipe.mode },
  };
}

function GingerTeaScenarioForm(props: {
  readonly recipe: GingerTeaCobotRecipeConfig;
  readonly notice: string;
  readonly apply: (next: GingerTeaCobotRecipeConfig) => void;
}): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [mode, setMode] = React.useState<GingerTeaWorkflowMode>(
    props.recipe.mode,
  );
  const [hob, setHob] = React.useState<GingerTeaHobModel>(props.recipe.hob);
  const [tea, setTea] = React.useState<GingerTeaLeaf>(props.recipe.tea);
  const [check, setCheck] = React.useState<GingerTeaCheck>(props.recipe.check);

  return (
    <RecipeScenarioForm
      notice={props.notice}
      apply={() => props.apply({ ...props.recipe, mode, hob, tea, check })}
    >
      <RecipeChoice
        label={m.modeLabel}
        items={[
          { value: "two-pan-milk-tea", label: words.milkTeaMode },
          { value: "black-tea", label: words.blackTeaMode },
        ]}
        value={mode}
        choose={(value) =>
          setMode(value === "black-tea" ? "black-tea" : "two-pan-milk-tea")
        }
      />
      <RecipeChoice
        label={words.inductionHobModel}
        items={inductionHobItems()}
        value={hob}
        choose={(value) => setHob(inductionHob(value))}
      />
      <RecipeChoice
        label={words.teaLeaf}
        items={[
          { value: "assam", label: words.assamLeaf },
          { value: "ctc", label: words.ctcTea },
        ]}
        value={tea}
        choose={(value) => setTea(value === "ctc" ? "ctc" : "assam")}
      />
      <RecipeChoice
        label={words.panStagingCheck}
        items={[
          { value: "none", label: m.normalRun },
          { value: "dropped-pan-recovery", label: words.droppedPanRecovery },
          { value: "late-straining-hold", label: words.lateStrainingHold },
        ]}
        value={check}
        choose={(value) =>
          setCheck(
            value === "late-straining-hold" || value === "dropped-pan-recovery"
              ? value
              : "none",
          )
        }
      />
    </RecipeScenarioForm>
  );
}
