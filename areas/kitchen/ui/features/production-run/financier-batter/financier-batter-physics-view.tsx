import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  FinancierBatterSimulationEngine,
  financierBatterTimelineStages,
  type FinancierBatterCheck,
  type FinancierBatterOutcome,
  type FinancierBatterPhase,
  type FinancierBatterRecipeConfig,
  type FinancierBatterSample,
  type FinancierHobModel,
  type FinancierMixerTool,
} from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import {
  FinancierBatterScene,
  type FinancierBatterCameraPreset,
} from "./financier-batter-scene";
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
  hobMuJoCoStage,
  mixerMuJoCoStage,
  RecipeMuJoCoKpiRows,
  RecipeMuJoCoLedgerRows,
  scaleMuJoCoStage,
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
import type { Variant } from "@kiji-kinetics/type-utils";

const MESSAGES = defineMessages({
  en: {
    name: "Financier batter",
    title: "Financier Batter · Beurre Noisette & Hobart HL200",
    steps: {
      noisette: { label: "1 · Noisette", detail: "152 °C · 158 g" },
      charge: { label: "2 · Charge", detail: "395 g + 181 g" },
      paste: { label: "3 · Paste Mix", detail: "Speed 2 · 107 RPM" },
      stream: { label: "4 · Stream Butter", detail: "150 g · warm" },
      emulsify: { label: "5 · Emulsify", detail: "Speed 1 · 726 g" },
    },
    cameras: {
      hob: "Beurre noisette hob",
      mixer: "Hobart HL200 bowl",
      overhead: "Overhead workcell",
    },
    unavailable: "The Financier batter workcell visual is unavailable.",
    label: "Accepted financier batter station state",
    canvasLabel:
      "3D Financier batter workcell with FAIRINO FR10 Cobot, Ohaus Ranger 3000 scale, Maruzen MIH-02C induction hob, and Hobart HL200 20 qt planetary mixer",
    progress: "Financier batter cycle progress",
    noisette: "Beurre noisette",
    noisetteText: (massG: string, tempC: string, steamG: string) =>
      `${massG} g at ${tempC} °C (${steamG} g steam loss)`,
    bowl: "20 qt mixer bowl",
    bowlText: (massG: string, tempC: string, homogenized: number) =>
      `${massG} g at ${tempC} °C · ${homogenized}% homogenized`,
    scale: "Ohaus scale",
    scaleText: (g: string, tared: boolean) =>
      `${g} g ${tared ? "(tared)" : "(verifying)"}`,
    completed: "Financier batter homogenized and ready for mould depositing.",
    summary: (cavities: number) =>
      ` Financier batter · ${cavities} cavities @ 25 g`,
    balance: "Modelled Financier batter mass & thermal balance",
    dryBlend: "Tant-pour-tant dry blend",
    whites: "Tempered egg whites & vanilla",
    butter: "Browned butter (beurre noisette)",
    butterText: (chargedG: string, steamG: string) =>
      `${chargedG} g (${steamG} g steam loss + 8.0 g pan residue)`,
    yield: "Total Hobart HL200 20 qt yield",
    yieldText: (massG: string, tempC: string, homogenized: number) =>
      `${massG} g at ${tempC} °C (${homogenized}% homogenized)`,
    agitator: "Hobart HL200 agitator",
    tools: {
      beater: "BBEATER-HL20 Flat Beater",
      whip: "DWHIP-HL20 Wire Whip",
    },
    checks: {
      none: "Normal run (726 g batter)",
      burntButter: "Burnt butter (> 170 °C)",
      guardInterlock: "Guard interlock trip",
    },
  },
  ja: {
    name: "フィナンシェ生地",
    title: "フィナンシェ生地・焦がしバターと Hobart HL200",
    steps: {
      noisette: { label: "1 · 焦がしバター", detail: "152 °C · 158 g" },
      charge: { label: "2 · 投入", detail: "395 g + 181 g" },
      paste: { label: "3 · ペーストを混ぜる", detail: "速度 2 · 107 RPM" },
      stream: { label: "4 · バターを加える", detail: "温かい 150 g" },
      emulsify: { label: "5 · 乳化", detail: "速度 1 · 726 g" },
    },
    cameras: {
      hob: "焦がしバターのコンロ",
      mixer: "Hobart HL200 のボウル",
      overhead: "ワークセルを真上から",
    },
    unavailable: "フィナンシェ生地のワークセルを表示できません。",
    label: "フィナンシェ生地のステーションの確定状態",
    canvasLabel:
      "フィナンシェ生地のワークセルの3D表示: FAIRINO FR10 協働ロボット、Ohaus Ranger 3000 はかり、Maruzen MIH-02C IH コンロ、Hobart HL200 20 qt 縦型ミキサー",
    progress: "フィナンシェ生地の進み具合",
    noisette: "焦がしバター",
    noisetteText: (massG, tempC, steamG) =>
      `${massG} g · ${tempC} °C（蒸発 ${steamG} g）`,
    bowl: "20 qt ミキサーのボウル",
    bowlText: (massG, tempC, homogenized) =>
      `${massG} g · ${tempC} °C · 均一化 ${homogenized}%`,
    scale: "Ohaus はかり",
    scaleText: (g, tared) =>
      `${g} g ${tared ? "（風袋引き済み）" : "（確認中）"}`,
    completed: "フィナンシェ生地が均一になり、型に充填できます。",
    summary: (cavities) => ` フィナンシェ生地 · 1穴 25 g で ${cavities}穴分`,
    balance: "フィナンシェ生地の重さと温度のモデル値",
    dryBlend: "タンプルタンの粉",
    whites: "温度を戻した卵白とバニラ",
    butter: "焦がしバター（ブール・ノワゼット）",
    butterText: (chargedG, steamG) =>
      `${chargedG} g（蒸発 ${steamG} g + 鍋に残る 8.0 g）`,
    yield: "Hobart HL200 20 qt の合計の出来高",
    yieldText: (massG, tempC, homogenized) =>
      `${massG} g · ${tempC} °C（均一化 ${homogenized}%）`,
    agitator: "Hobart HL200 のアタッチメント",
    tools: {
      beater: "BBEATER-HL20 平面ビーター",
      whip: "DWHIP-HL20 ワイヤーホイップ",
    },
    checks: {
      none: "通常の実行（生地 726 g）",
      burntButter: "バターの焦げすぎ（170 °C 超）",
      guardInterlock: "ガードのインターロックの作動",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by stage id. */
const STAGE_NAMES: StageNames = {
  "brown-butter": "はかりの風袋引きと 152 °C の焦がしバター",
  "charge-dry-whites": "アーモンドと砂糖 395 g、卵白 181 g を投入",
  "mix-paste": "ガードを閉じ、ボウルを上げ、速度 2 でペーストを混ぜる",
  "temper-butter": "温かい焦がしバター 150 g を少しずつ加える",
  homogenize: "速度 1 でリボン状に混ぜ、生地を出す",
};

function batterSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "noisette", ...m.steps.noisette },
    { id: "charge", ...m.steps.charge },
    { id: "paste", ...m.steps.paste },
    { id: "stream", ...m.steps.stream },
    { id: "emulsify", ...m.steps.emulsify },
  ];
}

const PHASE_INDEX: Readonly<Record<FinancierBatterPhase, number>> = {
  "brown-butter": 0,
  "charge-dry-whites": 1,
  "mix-paste": 2,
  "temper-butter": 3,
  homogenize: 4,
  completed: 5,
  failed: -1,
};

function cameras(
  m: Messages,
  stationView: string,
): readonly (readonly [FinancierBatterCameraPreset, string])[] {
  return [
    ["station", stationView],
    ["hob", m.cameras.hob],
    ["mixer", m.cameras.mixer],
    ["overhead", m.cameras.overhead],
  ];
}

function FinancierBatterPhysicsView(
  props: Readonly<{
    hob: FinancierHobModel;
    tool: FinancierMixerTool;
    frames: LiveSource<RecipeFrames<FinancierBatterSample>>;
    mujoco: RecipeMuJoCoState;
  }>,
): React.ReactNode {
  const { hob, tool, frames, mujoco } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const hobTitle = inductionHobTitle(hob);
  const toolTitle =
    tool === "beater"
      ? "Hobart BBEATER-HL20 Flat Beater"
      : "Hobart DWHIP-HL20 Wire Whip";
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => new FinancierBatterScene(element, hob, tool)}
      sceneKey={`${hob}:${tool}`}
      unavailable={m.unavailable}
      attributes={(sample) => ({
        "data-financier-batter-phase": sample.phase,
        "data-financier-batter-step": String(sample.step),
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
        steps={() => batterSteps(m)}
        index={(sample) => PHASE_INDEX[sample.phase]}
      />
      <dl className="pour-over-kpi-strip">
        <RecipeStageReadout
          frames={frames}
          attribute="data-financier-batter-stage"
        />
        <dt>{m.noisette}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.noisetteText(
              sample.induction.butterMassG.toFixed(1),
              sample.induction.butterTempC.toFixed(1),
              sample.induction.evaporatedG.toFixed(1),
            )
          }
        />
        <dt>{m.bowl}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.bowlText(
              sample.mixer.bowlMassG.toFixed(1),
              sample.mixer.batterTempC.toFixed(1),
              Math.round(sample.mixer.emulsification * 100),
            )
          }
        />
        <dt>{m.scale}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.scaleText(sample.scale.displayedG.toFixed(1), sample.scale.tared)
          }
        />
        <RecipeMuJoCoKpiRows state={mujoco} />
      </dl>
      {physicsEvidenceVisible() && (
        <details>
          <summary>Equipment &amp; thermal details</summary>
          <dl>
            <dt>Induction hob</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${hobTitle} · ${sample.induction.powerKw.toFixed(1)} kW`
              }
            />
            <dt>Hobart HL200</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${
                  sample.mixer.speedSetting === 0
                    ? "Stopped"
                    : `Speed ${sample.mixer.speedSetting} (${sample.mixer.rpm} RPM)`
                } · ${toolTitle}`
              }
            />
          </dl>
        </details>
      )}
    </RecipeStation>
  );
}

const FINANCIER_BATTER_RUN: RecipeRun<
  FinancierBatterSample,
  FinancierBatterRecipeConfig
> = {
  model: (recipe) => new FinancierBatterSimulationEngine(recipe),
  stages: () => namedStages(financierBatterTimelineStages(), STAGE_NAMES),
  outcomeNotice: (outcome) =>
    outcome.kind === "failed"
      ? outcome.reason
      : MESSAGES[portalLanguage()].completed,
  get resetNotice() {
    return RECIPE_VIEW_WORDS[portalLanguage()].workcellReset;
  },
  get notice() {
    return RECIPE_VIEW_WORDS[portalLanguage()].workcellPrepared;
  },
  endS: () => 60,
};

export function FinancierBatterWorkspace(
  props: Readonly<{
    recipe: FinancierBatterRecipeConfig;
    close(): void;
    applyToSchedule?: (
      outcome: Variant<FinancierBatterOutcome, "completed">,
    ) => void;
  }>,
): React.ReactNode {
  const [activeRecipe, setActiveRecipe] = React.useState(props.recipe);
  React.useEffect(() => {
    setActiveRecipe(props.recipe);
  }, [props.recipe]);

  const mujoco = useRecipeMuJoCo(
    "financier-batter",
    `${activeRecipe.hob}:${activeRecipe.tool}`,
    () => [
      scaleMuJoCoStage("scale", "Ohaus", "financier-batter-batch", 0.726),
      hobMuJoCoStage(
        activeRecipe.hob,
        "beurre-noisette",
        0.158,
        80,
        4,
        20,
        2100,
        0.91,
      ),
      mixerMuJoCoStage(
        "financier-batter",
        0.726,
        activeRecipe.tool === "whip" ? 3 : 2,
      ),
    ],
  );

  return (
    <RecipePlaybackWorkspace
      recipe={props.recipe}
      close={props.close}
      run={FINANCIER_BATTER_RUN}
      simulationMode="mujoco"
      content={(run) =>
        financierBatterContent(
          run,
          mujoco,
          setActiveRecipe,
          props.applyToSchedule,
        )
      }
    />
  );
}

function financierBatterContent(
  run: RecipeRunView<FinancierBatterSample, FinancierBatterRecipeConfig>,
  mujoco: RecipeMuJoCoState,
  onRecipeApplied: (next: FinancierBatterRecipeConfig) => void,
  applyToSchedule:
    | ((outcome: Variant<FinancierBatterOutcome, "completed">) => void)
    | undefined,
): RecipeContent {
  const { recipe, frames, outcome } = run;
  const m = MESSAGES[portalLanguage()];
  const words = RECIPE_VIEW_WORDS[portalLanguage()];
  return {
    title: m.title,
    scene: (
      <FinancierBatterPhysicsView
        hob={recipe.hob}
        tool={recipe.tool}
        frames={frames}
        mujoco={mujoco}
      />
    ),
    summary:
      outcome?.kind === "completed" ? (
        <>
          <strong>{outcome.totalBatterG.toFixed(1)} g</strong>
          {m.summary(outcome.mouldCavitiesYield)}
        </>
      ) : null,
    scenario: (
      <FinancierBatterScenarioForm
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
          <dt>{m.dryBlend}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) => `${sample.mixer.dryChargedG.toFixed(1)} g`}
          />
          <dt>{m.whites}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) => `${sample.mixer.whitesChargedG.toFixed(1)} g`}
          />
          <dt>{m.butter}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.butterText(
                sample.mixer.butterChargedG.toFixed(1),
                sample.induction.evaporatedG.toFixed(1),
              )
            }
          />
          <dt>{m.yield}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.yieldText(
                sample.mixer.bowlMassG.toFixed(1),
                sample.mixer.batterTempC.toFixed(1),
                Math.round(sample.mixer.emulsification * 100),
              )
            }
          />
          <RecipeMuJoCoLedgerRows state={mujoco} />
        </dl>
      </>
    ),
    graph: { kind: "financier", part: "batter" },
    actions: outcome?.kind === "completed" && applyToSchedule !== undefined && (
      <button
        type="button"
        className="factory-primary"
        onClick={() => applyToSchedule(outcome)}
      >
        {words.applyToSchedule}
      </button>
    ),
  };
}

function FinancierBatterScenarioForm(props: {
  readonly recipe: FinancierBatterRecipeConfig;
  readonly notice: string;
  readonly apply: (next: FinancierBatterRecipeConfig) => void;
}): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [hob, setHob] = React.useState<FinancierHobModel>(props.recipe.hob);
  const [tool, setTool] = React.useState<FinancierMixerTool>(props.recipe.tool);
  const [check, setCheck] = React.useState<FinancierBatterCheck>(
    props.recipe.check,
  );
  return (
    <RecipeScenarioForm
      notice={props.notice}
      apply={() => props.apply({ ...props.recipe, hob, tool, check })}
    >
      <RecipeChoice
        label={words.inductionHob}
        items={inductionHobItems()}
        value={hob}
        choose={(value) => setHob(inductionHob(value))}
      />
      <RecipeChoice
        label={m.agitator}
        items={[
          { value: "beater", label: m.tools.beater },
          { value: "whip", label: m.tools.whip },
        ]}
        value={tool}
        choose={(value) => setTool(value === "whip" ? "whip" : "beater")}
      />
      <RecipeChoice
        label={words.processCheck}
        items={[
          { value: "none", label: m.checks.none },
          { value: "burnt-butter", label: m.checks.burntButter },
          { value: "guard-interlock", label: m.checks.guardInterlock },
        ]}
        value={check}
        choose={(value) =>
          setCheck(
            value === "burnt-butter" || value === "guard-interlock"
              ? value
              : "none",
          )
        }
      />
    </RecipeScenarioForm>
  );
}
