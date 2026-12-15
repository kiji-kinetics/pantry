import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  BlackSesameCobotSimulationEngine,
  blackSesameTimelineStages,
  type BlackSesameCheck,
  type BlackSesameCobotPhase,
  type BlackSesameCobotRecipeConfig,
  type BlackSesameCobotSample,
  type BlackSesameHobModel,
  type BlackSesameRoastMode,
} from "@kiji-kinetics/production-simulation/recipes/black-sesame/model";
import {
  BlackSesameScene,
  type BlackSesameCameraPreset,
} from "./black-sesame-scene";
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
import {
  blenderMuJoCoStage,
  grinderMuJoCoStage,
  hobMuJoCoStage,
  RecipeMuJoCoKpiRows,
  RecipeMuJoCoLedgerRows,
  useRecipeMuJoCo,
  type RecipeMuJoCoState,
} from "../shared/recipe-mujoco";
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

const MESSAGES = defineMessages({
  en: {
    name: "Black Sesame Milk",
    title: "Black Sesame Milk · WSG60, Vitamix Quiet One & Severin SM 3587",
    steps: {
      grind: { label: "1 · WSG60 Grind", detail: "4 × 55 g · 220 g" },
      slurry: { label: "2 · Sweet Slurry", detail: "542 g · 96 °C" },
      blend: { label: "3 · Quiet One Blend", detail: "760 g Ohaus tare" },
      coldCarrier: { label: "4 · Cold Carrier", detail: "2 × 380 g · 3.0 °C" },
      severin: { label: "5 · Severin Service", detail: "76 g + 210 g · 65 °C" },
    },
    cameras: {
      refrigerator: "Hoshizaki cold carrier",
      service: "Severin SM 3587 service",
    },
    unavailable: "The Black Sesame Milk workcell visual is unavailable.",
    label: "Accepted black sesame milk station state",
    canvasLabel:
      "3D Black Sesame Milk workcell with FAIRINO FR10 Cobot, Waring WSG60 spice grinder, Maruzen MIH-02C induction hob, Vitamix The Quiet One blender, Ohaus Ranger 3000 scale, Hoshizaki RT-120SNJ refrigerator, and Severin SM 3587 milk mixer",
    progress: "Black sesame milk cycle progress",
    grinderText: (
      milledG: string,
      load: number,
      containerG: string,
      homogenized: number,
    ) =>
      `${milledG} g milled (load ${load}/4) · ${containerG} g in Advance container (${homogenized}% homogenized)`,
    cold: "Cold carrier & Hoshizaki",
    coldText: (aG: string, bG: string, tempC: string, refrigerated: boolean) =>
      `bottle-a ${aG} g · bottle-b ${bG} g at ${tempC} °C ${refrigerated ? "(refrigerated)" : "(staging)"}`,
    severinText: (
      concentrateG: string,
      milkG: string,
      servedG: string,
      tempC: string,
    ) =>
      `${concentrateG} g concentrate + ${milkG} g milk · ${servedG} g served at ${tempC} °C`,
    completed:
      "Black Sesame Milk concentrate refrigerated in Hoshizaki RT-120SNJ and 286 g heated drink served.",
    prepared: "Black Sesame Milk workcell prepared at t = 0.00 s.",
    concentrate: " concentrate · ",
    servedAt: (tempC: string) => ` served at ${tempC} °C`,
    balance: "Modelled Black Sesame Milk mass & cold-storage balance",
    milled: "Waring WSG60 milled black sesame",
    slurry: "Cooked sweet rice-flour slurry",
    slurryText: (steamG: string) =>
      `530.0 g (${steamG} g steam loss + 10.0 g residue/spill)`,
    standardized: "Ohaus Ranger 3000 standardized concentrate",
    standardizedText: (massG: string, topUpG: string) =>
      `${massG} g (+${topUpG} g water top-up)`,
    coldContainer: "Hoshizaki RT-120SNJ cold-container carrier",
    coldContainerText: (aG: string, bG: string, tempC: string) =>
      `bottle-a ${aG} g · bottle-b ${bG} g at ${tempC} °C`,
    heated: "Severin SM 3587 heated drink",
    heatedText: (servedG: string, tempC: string) =>
      `${servedG} g served at ${tempC} °C (76 g concentrate + 210 g milk)`,
    preRoasted: "Pre-roasted seeds (skip oven refresh)",
    checks: {
      none: "Normal run (760 g concentrate + 286 g served drink)",
      overweight: "Unreconciled overweight concentrate (762 g > 760 g)",
      interlock: "Vitamix Quiet One acoustic enclosure door interlock trip",
    },
  },
  ja: {
    name: "黒ごまミルク",
    title: "黒ごまミルク · WSG60、Vitamix Quiet One、Severin SM 3587",
    steps: {
      grind: { label: "1 · WSG60 で挽く", detail: "4 × 55 g · 220 g" },
      slurry: { label: "2 · 甘いスラリー", detail: "542 g · 96 °C" },
      blend: { label: "3 · Quiet One で混ぜる", detail: "Ohaus で 760 g" },
      coldCarrier: { label: "4 · 冷蔵キャリア", detail: "2 × 380 g · 3.0 °C" },
      severin: { label: "5 · Severin で提供", detail: "76 g + 210 g · 65 °C" },
    },
    cameras: {
      refrigerator: "Hoshizaki の冷蔵キャリア",
      service: "Severin SM 3587 での提供",
    },
    unavailable: "黒ごまミルクのワークセルを表示できません。",
    label: "黒ごまミルクのステーションの確定状態",
    canvasLabel:
      "黒ごまミルクのワークセルの3D表示: FAIRINO FR10 協働ロボット、Waring WSG60 スパイスグラインダー、Maruzen MIH-02C IH コンロ、Vitamix The Quiet One ブレンダー、Ohaus Ranger 3000 はかり、Hoshizaki RT-120SNJ 冷蔵庫、Severin SM 3587 ミルクミキサー",
    progress: "黒ごまミルクの進み具合",
    grinderText: (milledG, load, containerG, homogenized) =>
      `${milledG} g を挽きました（${load}/4 回目）· Advance 容器に ${containerG} g（均一化 ${homogenized}%）`,
    cold: "冷蔵キャリアと Hoshizaki",
    coldText: (aG, bG, tempC, refrigerated) =>
      `ボトルA ${aG} g · ボトルB ${bG} g · ${tempC} °C ${refrigerated ? "（冷蔵中）" : "（準備中）"}`,
    severinText: (concentrateG, milkG, servedG, tempC) =>
      `濃縮液 ${concentrateG} g + ミルク ${milkG} g · ${tempC} °C で ${servedG} g を提供`,
    completed:
      "黒ごまミルクの濃縮液を Hoshizaki RT-120SNJ で冷蔵し、温かいドリンク 286 g を提供しました。",
    prepared: "黒ごまミルクのワークセルを t = 0.00 秒で準備しました。",
    concentrate: " 濃縮液 · ",
    servedAt: (tempC) => ` を ${tempC} °C で提供`,
    balance: "黒ごまミルクの重さと冷蔵のモデル値",
    milled: "Waring WSG60 で挽いた黒ごま",
    slurry: "炊いた甘い米粉のスラリー",
    slurryText: (steamG) => `530.0 g（蒸発 ${steamG} g + 残り・こぼれ 10.0 g）`,
    standardized: "Ohaus Ranger 3000 で調整した濃縮液",
    standardizedText: (massG, topUpG) => `${massG} g（水を +${topUpG} g 追加）`,
    coldContainer: "Hoshizaki RT-120SNJ の冷蔵容器キャリア",
    coldContainerText: (aG, bG, tempC) =>
      `ボトルA ${aG} g · ボトルB ${bG} g · ${tempC} °C`,
    heated: "Severin SM 3587 の温かいドリンク",
    heatedText: (servedG, tempC) =>
      `${tempC} °C で ${servedG} g を提供（濃縮液 76 g + ミルク 210 g）`,
    preRoasted: "焙煎済みのごま（オーブンでの香り戻しをしない）",
    checks: {
      none: "通常の実行（濃縮液 760 g + 提供 286 g）",
      overweight: "濃縮液の重さの超過を調整しない（762 g > 760 g）",
      interlock: "Vitamix Quiet One の防音カバーの扉のインターロックが作動",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by stage id. */
const STAGE_NAMES: StageNames = {
  "grind-sesame": "Waring WSG60 でごま 4 × 55 g を挽く",
  "cook-slurry": "米粉の甘いスラリー 542 g を炊く",
  "blend-standardize": "Vitamix Quiet One で混ぜ、Ohaus で 760 g に調整",
  "cold-carrier-transfer": "FR10 で冷蔵キャリアを Hoshizaki 3 °C へ運ぶ",
  "heated-mixer-service": "Severin SM 3587 で 76 g とミルク 210 g を提供",
};

function sesameSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "grind", ...m.steps.grind },
    { id: "slurry", ...m.steps.slurry },
    { id: "blend", ...m.steps.blend },
    { id: "cold-carrier", ...m.steps.coldCarrier },
    { id: "severin", ...m.steps.severin },
  ];
}

const PHASE_INDEX: Readonly<Record<BlackSesameCobotPhase, number>> = {
  "grind-sesame": 0,
  "cook-slurry": 1,
  "blend-standardize": 2,
  "cold-carrier-transfer": 3,
  "heated-mixer-service": 4,
  completed: 5,
  failed: -1,
};

function cameras(
  m: Messages,
  stationView: string,
): readonly (readonly [BlackSesameCameraPreset, string])[] {
  return [
    ["station", stationView],
    ["grinder-blender", "WSG60 & Vitamix"],
    ["refrigerator", m.cameras.refrigerator],
    ["service", m.cameras.service],
  ];
}

function BlackSesamePhysicsView(
  props: Readonly<{
    hob: BlackSesameHobModel;
    frames: LiveSource<RecipeFrames<BlackSesameCobotSample>>;
    mujoco: RecipeMuJoCoState;
  }>,
): React.ReactNode {
  const { hob, frames, mujoco } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const hobTitle = inductionHobTitle(hob);
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => new BlackSesameScene(element, hob)}
      sceneKey={hob}
      unavailable={m.unavailable}
      attributes={(sample) => ({
        "data-black-sesame-phase": sample.phase,
        "data-black-sesame-step": String(sample.step),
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
        steps={() => sesameSteps(m)}
        index={(sample) => PHASE_INDEX[sample.phase]}
      />
      <dl className="pour-over-kpi-strip">
        <RecipeStageReadout
          frames={frames}
          attribute="data-black-sesame-stage"
        />
        <dt>WSG60 &amp; Vitamix</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.grinderText(
              sample.grinder.sesameGroundG.toFixed(0),
              sample.grinder.loadIndex,
              sample.blender.containerMassG.toFixed(1),
              Math.round(sample.blender.homogenization * 100),
            )
          }
        />
        <dt>{m.cold}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.coldText(
              sample.coldCarrier.bottleAMassG.toFixed(0),
              sample.coldCarrier.bottleBMassG.toFixed(0),
              sample.coldCarrier.cabinetTempC.toFixed(1),
              sample.coldCarrier.storedInRefrigerator,
            )
          }
        />
        <dt>Severin SM 3587</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.severinText(
              sample.milkMixer.concentrateDosedG.toFixed(0),
              sample.milkMixer.milkDosedG.toFixed(0),
              sample.milkMixer.servedCupG.toFixed(0),
              sample.milkMixer.drinkTempC.toFixed(1),
            )
          }
        />
        <RecipeMuJoCoKpiRows state={mujoco} />
      </dl>
      {physicsEvidenceVisible() && (
        <details>
          <summary>Equipment &amp; mass-balance details</summary>
          <dl>
            <dt>Induction slurry hob</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${hobTitle} · ${sample.induction.slurryMassG.toFixed(1)} g at ${sample.induction.slurryTempC.toFixed(1)} °C (${sample.induction.evaporatedG.toFixed(1)} g steam loss)`
              }
            />
            <dt>Ohaus Ranger 3000</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${sample.scale.displayedG.toFixed(1)} g displayed (+${sample.scale.waterTopUpG.toFixed(1)} g water top-up)`
              }
            />
          </dl>
        </details>
      )}
    </RecipeStation>
  );
}

const BLACK_SESAME_RUN: RecipeRun<
  BlackSesameCobotSample,
  BlackSesameCobotRecipeConfig
> = {
  model: (recipe) => new BlackSesameCobotSimulationEngine(recipe),
  stages: () => namedStages(blackSesameTimelineStages(), STAGE_NAMES),
  outcomeNotice: (outcome) =>
    outcome.kind === "failed"
      ? outcome.reason
      : MESSAGES[portalLanguage()].completed,
  get resetNotice() {
    return RECIPE_VIEW_WORDS[portalLanguage()].workcellReset;
  },
  get notice() {
    return MESSAGES[portalLanguage()].prepared;
  },
  endS: () => 60,
};

export function BlackSesameWorkspace(
  props: Readonly<{ recipe: BlackSesameCobotRecipeConfig; close(): void }>,
): React.ReactNode {
  const [activeRecipe, setActiveRecipe] = React.useState(props.recipe);
  React.useEffect(() => {
    setActiveRecipe(props.recipe);
  }, [props.recipe]);

  const mujoco = useRecipeMuJoCo(
    "black-sesame",
    `${activeRecipe.hob}:${activeRecipe.sesameG}:${activeRecipe.roast}`,
    () => [
      grinderMuJoCoStage(
        "WSG60",
        "waring-wsg60",
        "black-sesame-seeds",
        Math.max(0.055, activeRecipe.sesameG / 1000),
      ),
      hobMuJoCoStage(
        activeRecipe.hob,
        "sesame-slurry",
        0.542,
        75,
        4,
        24,
        3900,
        1.04,
      ),
      blenderMuJoCoStage("sesame-concentrate", 0.76),
    ],
  );

  return (
    <RecipePlaybackWorkspace
      recipe={props.recipe}
      close={props.close}
      run={BLACK_SESAME_RUN}
      simulationMode="mujoco"
      content={(run) => blackSesameContent(run, mujoco, setActiveRecipe)}
    />
  );
}

function blackSesameContent(
  run: RecipeRunView<BlackSesameCobotSample, BlackSesameCobotRecipeConfig>,
  mujoco: RecipeMuJoCoState,
  onRecipeApplied: (next: BlackSesameCobotRecipeConfig) => void,
): RecipeContent {
  const { recipe, frames, outcome } = run;
  const m = MESSAGES[portalLanguage()];
  const words = RECIPE_VIEW_WORDS[portalLanguage()];
  return {
    title: m.title,
    scene: (
      <BlackSesamePhysicsView
        hob={recipe.hob}
        frames={frames}
        mujoco={mujoco}
      />
    ),
    summary:
      outcome?.kind === "completed" ? (
        <>
          <strong>{outcome.standardizedConcentrateG.toFixed(0)} g</strong>
          {m.concentrate}
          <strong>{outcome.servedDrinkG.toFixed(0)} g</strong>
          {m.servedAt(outcome.servedDrinkTempC.toFixed(0))}
        </>
      ) : null,
    scenario: (
      <BlackSesameScenarioForm
        recipe={recipe}
        notice={run.notice}
        apply={(next) => {
          onRecipeApplied(next);
          run.apply(next, words.scenarioApplied(m.name));
        }}
      />
    ),
    results: (
      <>
        <h4>{m.balance}</h4>
        <dl>
          <dt>{m.milled}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              `${sample.grinder.sesameGroundG.toFixed(1)} g (4 × 55 g)`
            }
          />
          <dt>{m.slurry}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.slurryText(sample.induction.evaporatedG.toFixed(1))
            }
          />
          <dt>{m.standardized}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.standardizedText(
                sample.scale.standardizedMassG.toFixed(1),
                sample.scale.waterTopUpG.toFixed(1),
              )
            }
          />
          <dt>{m.coldContainer}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.coldContainerText(
                sample.coldCarrier.bottleAMassG.toFixed(1),
                sample.coldCarrier.bottleBMassG.toFixed(1),
                sample.coldCarrier.cabinetTempC.toFixed(1),
              )
            }
          />
          <dt>{m.heated}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.heatedText(
                sample.milkMixer.servedCupG.toFixed(1),
                sample.milkMixer.drinkTempC.toFixed(1),
              )
            }
          />
          <RecipeMuJoCoLedgerRows state={mujoco} />
        </dl>
      </>
    ),
    graph: { kind: "black-sesame" },
  };
}

function BlackSesameScenarioForm(props: {
  readonly recipe: BlackSesameCobotRecipeConfig;
  readonly notice: string;
  readonly apply: (next: BlackSesameCobotRecipeConfig) => void;
}): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [hob, setHob] = React.useState<BlackSesameHobModel>(props.recipe.hob);
  const [roast, setRoast] = React.useState<BlackSesameRoastMode>(
    props.recipe.roast,
  );
  const [check, setCheck] = React.useState<BlackSesameCheck>(
    props.recipe.check,
  );
  return (
    <RecipeScenarioForm
      notice={props.notice}
      apply={() => props.apply({ ...props.recipe, hob, roast, check })}
    >
      <RecipeChoice
        label={words.inductionHob}
        items={inductionHobItems()}
        value={hob}
        choose={(value) => setHob(inductionHob(value))}
      />
      <RecipeChoice
        label={words.sesameRoastMode}
        items={[
          { value: "skip", label: m.preRoasted },
          { value: "refresh", label: words.roastRefresh },
        ]}
        value={roast}
        choose={(value) => setRoast(value === "refresh" ? "refresh" : "skip")}
      />
      <RecipeChoice
        label={words.processCheck}
        items={[
          { value: "none", label: m.checks.none },
          { value: "overweight-unreconciled", label: m.checks.overweight },
          { value: "enclosure-interlock", label: m.checks.interlock },
        ]}
        value={check}
        choose={(value) =>
          setCheck(
            value === "overweight-unreconciled" ||
              value === "enclosure-interlock"
              ? value
              : "none",
          )
        }
      />
    </RecipeScenarioForm>
  );
}
