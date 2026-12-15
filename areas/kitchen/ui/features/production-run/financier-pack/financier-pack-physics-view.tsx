import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  FinancierPackSimulationEngine,
  financierPackTimelineStages,
  type FinancierBoxStyle,
  type FinancierPackCheck,
  type FinancierPackLoadPreset,
  type FinancierPackOutcome,
  type FinancierPackPhase,
  type FinancierPackRecipeConfig,
  type FinancierPackSample,
} from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import {
  FinancierPackScene,
  type FinancierPackCameraPreset,
} from "./financier-pack-scene";
import "../oven-workspace.css";
// The station readout uses the pour-over styles, so this view loads them itself.
import type { RecipeFrames } from "../shared/playback-controller";
import { LiveText } from "../shared/live";
import type { LiveSource } from "../shared/live-value";
import { RecipeChoice, RecipeScenarioForm } from "../shared/recipe-form";
import {
  RecipeMuJoCoKpiRows,
  RecipeMuJoCoLedgerRows,
  registerMuJoCoStage,
  scaleMuJoCoStage,
  useRecipeMuJoCo,
  type RecipeApplianceStage,
  type RecipeMuJoCoState,
} from "../shared/recipe-mujoco";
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
    name: "Financier pack",
    title: "Financier Pack · Wire-Grid Demoulding & Gift Box",
    steps: {
      demould: { label: "1 · 8P Demould", detail: "Invert & Wash" },
      crumb: { label: "2 · Crumb Check", detail: "23.5 g Sample" },
      pack: { label: "3 · Gift Box", detail: "Ohaus Net Weigh" },
      seal: { label: "4 · Gold Ribbon", detail: "Seal & Release" },
    },
    cameras: {
      demould: "Wire grid & 8P demould",
      crumb: "Ohaus & 23.5 g crumb check",
      giftbox: "Patisserie gift box & ribbon",
    },
    unavailable: "The Financier pack workcell visual is unavailable.",
    label: "Accepted financier pack station state",
    canvasLabel:
      "3D Financier cooling, demoulding and gift-box packing workcell with FAIRINO FR10 Cobot, 16-level cooling rack, wire cooling grid, Matsunaga 8P mould, porcelain crumb-check plate, and Ohaus Ranger 3000 scale",
    progress: "Financier pack cycle progress",
    crumbCheck: "10-min crumb check",
    crumbHalved: (g: string) =>
      `${g} g halved — honeycombed beurre noisette crumb verified`,
    crumbWeighed: (g: string) => `${g} g weighed on Ohaus`,
    crumbPending: "Pending 23.5 g sample",
    giftBox: "Patisserie gift box",
    giftBoxText: (
      packed: number,
      capacity: number,
      netG: string,
      state: string,
    ) => `${packed} / ${capacity} financiers (${netG} g net) · ${state}`,
    sealed: "Gold ribbon sealed & released",
    seating: "Seating lid & ribbon",
    open: "Open fluted ballotin",
    scale: "Ohaus scale",
    scaleText: (g: string, item: string) => `${g} g (${item})`,
    boxNet: "tared gift box net",
    pieceCheck: "piece check",
    tared: "tared · 0.0 g",
    mould: "Matsunaga 8P mould",
    mouldText: (state: string, coreC: string) => `${state} · core ${coreC} °C`,
    washBasin: "Released in manual-care wash basin",
    inverted: "Inverted (financiers demoulded)",
    inMould: "In-mould cooling on wire grid",
    completed:
      "Financiers demoulded, crumb-checked, and sealed in gold-ribbon patisserie gift box.",
    summary: (pieces: number, pieceG: string, crumbG: string) =>
      ` (${pieces} packed @ ${pieceG} g · ${crumbG} g crumb sample)`,
    ledger: "Financier Demoulding, Crumb Check & Pack Ledger",
    demoulded: "Demoulded onto wire grid",
    demouldedText: (count: number) => `${count} financiers @ 23.5 g`,
    sample: "10-minute crumb check sample",
    sampleText: (g: string) => `${g} g (1 piece)`,
    packed: "Packed patisserie gift box",
    packedText: (count: number, netG: string) =>
      `${count} pieces (${netG} g net)`,
    disposition: "Matsunaga 8P mould disposition",
    washStaged: "Staged in manual-care wash basin",
    inUse: "In active use",
    loadLabel: "Accepted baked load",
    loads: {
      twoAccepted:
        "3-load campaign (16 accepted · 376.0 g → 15 packed · 352.5 g)",
      singleLoad:
        "Single Matsunaga 8P load (8 accepted · 188.0 g → 7 packed · 164.5 g)",
    },
    sampleLabel: "Crumb check sample",
    samples: {
      one: "1 × 23.5 g honeycombed crumb sample",
      none: "0 samples (pack all accepted pieces)",
    },
    checks: {
      none: "Normal demould & gift-box release",
      warmDemould: "Warm demoulding (> 55 °C tears bosse crown)",
      underweight: "Ohaus net check-weight shortfall (−23.5 g)",
    },
  },
  ja: {
    name: "フィナンシェの包装",
    title: "フィナンシェの包装・網の上での型外しとギフトボックス",
    steps: {
      demould: { label: "1 · 8P の型外し", detail: "裏返して洗う" },
      crumb: { label: "2 · 断面チェック", detail: "23.5 g の試食分" },
      pack: { label: "3 · ギフトボックス", detail: "Ohaus で正味を計量" },
      seal: { label: "4 · 金のリボン", detail: "封をして出荷" },
    },
    cameras: {
      demould: "網と 8P の型外し",
      crumb: "Ohaus と 23.5 g の断面チェック",
      giftbox: "パティスリーのギフトボックスとリボン",
    },
    unavailable: "フィナンシェの包装ワークセルを表示できません。",
    label: "フィナンシェの包装ステーションの確定状態",
    canvasLabel:
      "フィナンシェの冷却、型外し、ギフトボックス包装のワークセルの3D表示: FAIRINO FR10 協働ロボット、16段の冷却ラック、冷却網、Matsunaga 8P 型、断面チェック用の磁器の皿、Ohaus Ranger 3000 はかり",
    progress: "フィナンシェの包装の進み具合",
    crumbCheck: "10分後の断面チェック",
    crumbHalved: (g) =>
      `${g} g を半分に切り、焦がしバターの気泡のある断面を確認済み`,
    crumbWeighed: (g) => `Ohaus で ${g} g を計量`,
    crumbPending: "23.5 g の試食分を待っています",
    giftBox: "パティスリーのギフトボックス",
    giftBoxText: (packed, capacity, netG, state) =>
      `フィナンシェ ${packed} / ${capacity}個（正味 ${netG} g）· ${state}`,
    sealed: "金のリボンで封をして出荷済み",
    seating: "ふたとリボンを付けています",
    open: "ひだ付きのバロタンが開いています",
    scale: "Ohaus はかり",
    scaleText: (g, item) => `${g} g（${item}）`,
    boxNet: "ギフトボックスの風袋引き後の正味",
    pieceCheck: "1個の確認",
    tared: "風袋引き済み · 0.0 g",
    mould: "Matsunaga 8P 型",
    mouldText: (state, coreC) => `${state} · 中心 ${coreC} °C`,
    washBasin: "手洗いの洗い桶に置きました",
    inverted: "裏返しました（フィナンシェを型から外しました）",
    inMould: "型のまま網の上で冷却中",
    completed:
      "フィナンシェを型から外し、断面を確認し、金のリボンのギフトボックスに封をしました。",
    summary: (pieces, pieceG, crumbG) =>
      `（${pieces}個を包装 · 1個 ${pieceG} g · 断面チェック ${crumbG} g）`,
    ledger: "フィナンシェの型外し、断面チェック、包装の記録",
    demoulded: "網の上に型から外した数",
    demouldedText: (count) => `フィナンシェ ${count}個 · 1個 23.5 g`,
    sample: "10分後の断面チェックの試食分",
    sampleText: (g) => `${g} g（1個）`,
    packed: "包装したギフトボックス",
    packedText: (count, netG) => `${count}個（正味 ${netG} g）`,
    disposition: "Matsunaga 8P 型の扱い",
    washStaged: "手洗いの洗い桶に置いています",
    inUse: "使用中",
    loadLabel: "合格した焼き上がりの量",
    loads: {
      twoAccepted: "3回分の焼成（合格 16個 · 376.0 g → 包装 15個 · 352.5 g）",
      singleLoad:
        "Matsunaga 8P 1回分（合格 8個 · 188.0 g → 包装 7個 · 164.5 g）",
    },
    sampleLabel: "断面チェックの試食分",
    samples: {
      one: "1 × 23.5 g の断面チェック用",
      none: "試食分なし（合格品をすべて包装）",
    },
    checks: {
      none: "通常の型外しとギフトボックスの出荷",
      warmDemould: "温かいうちの型外し（55 °C 超で中央の膨らみが崩れる）",
      underweight: "Ohaus の正味重量の不足（−23.5 g）",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by stage id. */
const STAGE_NAMES: StageNames = {
  "cool-demould": "網で冷まし Matsunaga 8P から型外し",
  "crumb-check": "10分後の断面チェックと Ohaus での計量",
  "pack-giftbox": "パティスリーのギフトボックスに並べて正味を計量",
  "seal-release": "ふた、金のサテンリボン、出荷",
};

function packSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "demould", ...m.steps.demould },
    { id: "crumb", ...m.steps.crumb },
    { id: "pack", ...m.steps.pack },
    { id: "seal", ...m.steps.seal },
  ];
}

const PHASE_INDEX: Readonly<Record<FinancierPackPhase, number>> = {
  "cool-demould": 0,
  "crumb-check": 1,
  "pack-giftbox": 2,
  "seal-release": 3,
  completed: 4,
  failed: -1,
};

function cameras(
  m: Messages,
  stationView: string,
): readonly (readonly [FinancierPackCameraPreset, string])[] {
  return [
    ["station", stationView],
    ["demould", m.cameras.demould],
    ["crumb", m.cameras.crumb],
    ["giftbox", m.cameras.giftbox],
  ];
}

function FinancierPackPhysicsView(
  props: Readonly<{
    frames: LiveSource<RecipeFrames<FinancierPackSample>>;
    mujoco: RecipeMuJoCoState;
  }>,
): React.ReactNode {
  const { frames, mujoco } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => new FinancierPackScene(element)}
      unavailable={m.unavailable}
      attributes={(sample) => ({
        "data-financier-pack-phase": sample.phase,
        "data-financier-pack-step": String(sample.step),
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
        steps={() => packSteps(m)}
        index={(sample) => PHASE_INDEX[sample.phase]}
      />
      <dl className="pour-over-kpi-strip">
        <RecipeStageReadout
          frames={frames}
          attribute="data-financier-pack-stage"
        />
        <dt>{m.crumbCheck}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            sample.crumbCheck.sampleCutOpen
              ? m.crumbHalved(sample.crumbCheck.sampleMassG.toFixed(1))
              : sample.crumbCheck.sampled
                ? m.crumbWeighed(sample.crumbCheck.sampleMassG.toFixed(1))
                : m.crumbPending
          }
        />
        <dt>{m.giftBox}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.giftBoxText(
              sample.giftBox.packedCount,
              sample.giftBox.targetCapacity,
              sample.giftBox.packedNetG.toFixed(1),
              sample.giftBox.released
                ? m.sealed
                : sample.giftBox.lidClosedProgress > 0
                  ? m.seating
                  : m.open,
            )
          }
        />
        <dt>{m.scale}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.scaleText(
              sample.scale.displayedG.toFixed(1),
              sample.scale.itemOnScale === "gift-box"
                ? m.boxNet
                : sample.scale.itemOnScale === "crumb-sample"
                  ? m.pieceCheck
                  : m.tared,
            )
          }
        />
        <dt>{m.mould}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.mouldText(
              sample.coolingGrid.mouldInWashTray
                ? m.washBasin
                : sample.coolingGrid.mouldDemoulded
                  ? m.inverted
                  : m.inMould,
              sample.coolingGrid.coreTempC.toFixed(1),
            )
          }
        />
        <RecipeMuJoCoKpiRows state={mujoco} />
      </dl>
    </RecipeStation>
  );
}

const FINANCIER_PACK_RUN: RecipeRun<
  FinancierPackSample,
  FinancierPackRecipeConfig
> = {
  model: (recipe) => new FinancierPackSimulationEngine(recipe),
  stages: () => namedStages(financierPackTimelineStages(), STAGE_NAMES),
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
  endS: () => 56,
};

type CompletedPack = Variant<FinancierPackOutcome, "completed">;

export function FinancierPackWorkspace(
  props: Readonly<{
    recipe: FinancierPackRecipeConfig;
    close(): void;
    applyToSchedule?: (outcome: CompletedPack) => void;
  }>,
): React.ReactNode {
  const [activeRecipe, setActiveRecipe] = React.useState(props.recipe);
  React.useEffect(() => {
    setActiveRecipe(props.recipe);
  }, [props.recipe]);

  const mujoco = useRecipeMuJoCo(
    "financier-pack",
    `${activeRecipe.loadPreset}:${activeRecipe.crumbSamplePieces}`,
    () => {
      const totalPieces = activeRecipe.loadPreset === "single-load-8" ? 8 : 16;
      const packedPieces = Math.max(
        1,
        totalPieces - activeRecipe.crumbSamplePieces,
      );
      const stages: RecipeApplianceStage[] = [
        scaleMuJoCoStage(
          "box-weigh",
          "Ohaus box",
          "financier-gift-box",
          (packedPieces * 23.5) / 1000,
          28,
          2200,
          0.65,
        ),
      ];
      if (activeRecipe.crumbSamplePieces > 0) {
        stages.push(
          scaleMuJoCoStage(
            "crumb-weigh",
            "Crumb sample",
            "financier-crumb-sample",
            0.0235,
            32,
            2200,
            0.65,
          ),
        );
      }
      stages.push(registerMuJoCoStage());
      return stages;
    },
  );

  return (
    <RecipePlaybackWorkspace
      recipe={props.recipe}
      close={props.close}
      run={FINANCIER_PACK_RUN}
      simulationMode="mujoco"
      content={(run) =>
        financierPackContent(
          run,
          mujoco,
          setActiveRecipe,
          props.applyToSchedule,
        )
      }
    />
  );
}

function financierPackContent(
  run: RecipeRunView<FinancierPackSample, FinancierPackRecipeConfig>,
  mujoco: RecipeMuJoCoState,
  onRecipeApplied: (next: FinancierPackRecipeConfig) => void,
  applyToSchedule: ((outcome: CompletedPack) => void) | undefined,
): RecipeContent {
  const { recipe, frames, outcome } = run;
  const m = MESSAGES[portalLanguage()];
  const words = RECIPE_VIEW_WORDS[portalLanguage()];
  return {
    title: m.title,
    scene: <FinancierPackPhysicsView frames={frames} mujoco={mujoco} />,
    summary:
      outcome?.kind === "completed" ? (
        <>
          <strong>{outcome.packedNetMassG.toFixed(1)} g</strong>
          {m.summary(
            outcome.packedPieces,
            outcome.pieceMassG.toFixed(1),
            outcome.crumbSampleG.toFixed(1),
          )}
        </>
      ) : null,
    scenario: (
      <FinancierPackScenarioForm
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
        <h4>{m.ledger}</h4>
        <dl>
          <dt>{m.demoulded}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.demouldedText(
                sample.giftBox.targetCapacity +
                  (sample.crumbCheck.sampled ? 1 : 0),
              )
            }
          />
          <dt>{m.sample}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.sampleText(sample.crumbCheck.sampleMassG.toFixed(1))
            }
          />
          <dt>{m.packed}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.packedText(
                sample.giftBox.packedCount,
                sample.giftBox.packedNetG.toFixed(1),
              )
            }
          />
          <dt>{m.disposition}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              sample.coolingGrid.mouldInWashTray ? m.washStaged : m.inUse
            }
          />
          <RecipeMuJoCoLedgerRows state={mujoco} />
        </dl>
      </>
    ),
    graph: { kind: "financier", part: "pack" },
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

function FinancierPackScenarioForm(props: {
  readonly recipe: FinancierPackRecipeConfig;
  readonly notice: string;
  readonly apply: (next: FinancierPackRecipeConfig) => void;
}): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [loadPreset, setLoadPreset] = React.useState<FinancierPackLoadPreset>(
    props.recipe.loadPreset,
  );
  const [boxStyle, setBoxStyle] = React.useState<FinancierBoxStyle>(
    props.recipe.boxStyle,
  );
  const [crumbSamplePieces, setCrumbSamplePieces] = React.useState<0 | 1>(
    props.recipe.crumbSamplePieces,
  );
  const [check, setCheck] = React.useState<FinancierPackCheck>(
    props.recipe.check,
  );
  return (
    <RecipeScenarioForm
      notice={props.notice}
      apply={() =>
        props.apply({
          ...props.recipe,
          loadPreset,
          boxStyle,
          crumbSamplePieces,
          check,
        })
      }
    >
      <RecipeChoice
        label={m.loadLabel}
        items={[
          { value: "two-accepted-16", label: m.loads.twoAccepted },
          { value: "single-load-8", label: m.loads.singleLoad },
        ]}
        value={loadPreset}
        choose={(value) => {
          const next =
            value === "single-load-8" ? "single-load-8" : "two-accepted-16";
          setLoadPreset(next);
          setBoxStyle(
            next === "two-accepted-16" ? "atelier-15" : "patisserie-8",
          );
        }}
      />
      <RecipeChoice
        label={m.sampleLabel}
        items={[
          { value: "1", label: m.samples.one },
          { value: "0", label: m.samples.none },
        ]}
        value={String(crumbSamplePieces)}
        choose={(value) => setCrumbSamplePieces(value === "0" ? 0 : 1)}
      />
      <RecipeChoice
        label={words.processCheck}
        items={[
          { value: "none", label: m.checks.none },
          { value: "warm-demould", label: m.checks.warmDemould },
          { value: "underweight-box", label: m.checks.underweight },
        ]}
        value={check}
        choose={(value) =>
          setCheck(
            value === "warm-demould" || value === "underweight-box"
              ? value
              : "none",
          )
        }
      />
    </RecipeScenarioForm>
  );
}
