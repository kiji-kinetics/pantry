import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  FinancierBakeSimulationEngine,
  MBCO4_SHELF_HEIGHT_M,
  financierBakeTimelineStages,
  type FinancierBakeCheck,
  type FinancierBakeMode,
  type FinancierBakeOutcome,
  type FinancierBakePhase,
  type FinancierBakeRecipeConfig,
  type FinancierBakeSample,
  type FinancierMouldCount,
  type FinancierOvenShelf,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import {
  FINANCIER_BAKE_CHOICES,
  bakeCheckItems,
  bakeModeItems,
  mouldCountFrom,
  mouldCountItems,
} from "./financier-bake-choices";
import {
  FinancierBakeScene,
  type FinancierBakeCameraPreset,
} from "./financier-bake-scene";
import {
  executeFinancierBakeMuJoCo,
  sampleMuJoCoOvenC,
  type FinancierBakeMuJoCoProof,
} from "./financier-bake-mujoco";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import "../oven-workspace.css";
// The station readout uses the pour-over styles, so this view loads them itself.
import type { RecipeFrames } from "../shared/playback-controller";
import { LiveText } from "../shared/live";
import type { LiveSource } from "../shared/live-value";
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

type RecipeViewWords = (typeof RECIPE_VIEW_WORDS)["en"];

const MESSAGES = defineMessages({
  en: {
    name: "Financier bake",
    title: "Financier Bake · Mould Depositing & Maruzen MBCO-4ME",
    steps: {
      deposit: { label: "1 · Deposit 8P", detail: "25 g × 8 · 78%" },
      load: { label: "2 · Tray Load", detail: "400 × 300 mm" },
      bake: { label: "3 · MBCO-4ME Bake", detail: "Bosse & Crust" },
      cool: { label: "4 · Rack Cool", detail: "23.5 g / pc" },
    },
    cameras: {
      depositor: "Ohaus & 8P mould dosing",
      oven: "Maruzen MBCO-4ME chamber",
      cooling: "Tray rack",
    },
    unavailable: "The Financier bake workcell visual is unavailable.",
    label: "Accepted financier bake station state",
    canvasLabel:
      "3D Financier bake workcell with FAIRINO FR10 Cobot, Ohaus Ranger 3000 scale, Matsunaga 8-cavity silicone-coated financier moulds, 400 by 300 mm oven trays with one mould each in a tray rack, and Maruzen MBCO-4ME 4-tray convection oven",
    progress: "Financier bake cycle progress",
    mould: "Matsunaga 8P mould",
    mouldText: (count: number, filled: number, massG: string, steamG: string) =>
      `${count} × 8P (${filled} cavities) · ${massG} g (${steamG} g steam loss)`,
    bosse: "Bosse & Maillard",
    bosseText: (rise: number, crust: number, coreC: string) =>
      `${rise}% central bosse rise · ${crust}% golden crust · core ${coreC} °C`,
    scale: "Ohaus scale",
    scaleText: (g: string, dosing: boolean) =>
      `${g} g ${dosing ? "(dosing)" : "(tared · unloaded)"}`,
    ovenText: (
      tempC: string,
      mode: string,
      shelves: readonly number[],
      mm: string,
    ) =>
      `${tempC} °C · ${mode} · ${shelves.length === 1 ? "Shelf" : "Shelves"} ${shelves.join(", ")} (${mm} mm)`,
    convection: (rpm: number) => `Convection (${rpm} RPM fan)`,
    conventional: "Conventional (0 RPM fan)",
    completed:
      "Financiers baked, inspected, and back in the tray rack for 2–3 min in-mould cooling.",
    recovery:
      "Fault-recovery calibration preset loaded (14 mm tray slip + FR10 cell 1 re-seat). Running recovery cycle.",
    summary: (pieces: number, pieceG: string, steamG: string) =>
      ` (${pieces} financiers @ ${pieceG} g · ${steamG} g steam loss)`,
    ledger: "Financier Dosing & Maruzen MBCO-4ME Bake Ledger",
    cavities: "Matsunaga 8P cavities filled",
    cavitiesText: (filled: number, depositedG: string, portionG: string) =>
      `${filled} cavities (${depositedG} g @ ${portionG} g)`,
    funnel: "Retained batter in funnel",
    evaporation: "Maruzen MBCO-4ME evaporation",
    evaporationText: (g: string) => `${g} g (6.0% loss)`,
    output: "Accepted baked output",
    outputText: (massG: string, coreC: string) =>
      `${massG} g at ${coreC} °C core`,
    mujoco: "MuJoCo 4.0.0 solver",
    mujocoSolving: "Running FR10 transfer & MBCO-4ME thermal physics in WASM…",
    mujocoFailed: "MuJoCo WASM verification unavailable.",
    mujocoVerified: (
      transferS: string,
      posErrMm: string,
      heaterKJ: string,
      samples: number,
    ) =>
      `FR10 transfer ${transferS} s (±${posErrMm} mm · ${samples} steps) · ${heaterKJ} kJ heater`,
    mujocoBundle: "MuJoCo WASM proof",
    mujocoBundleText: (
      bundle: string,
      transferDigest: string,
      ovenDigest: string,
    ) => `Bundle ${bundle}… · FR10 ${transferDigest}… · Oven ${ovenDigest}…`,
    handoff: "Tier 2 → Tier 3 cell handoff calibration",
    calibrate: "Calibrate fault-recovery handoff",
  },
  ja: {
    name: "フィナンシェの焼成",
    title: "フィナンシェの焼成・型への充填と Maruzen MBCO-4ME",
    steps: {
      deposit: { label: "1 · 8P に充填", detail: "25 g × 8 · 78%" },
      load: { label: "2 · 天板を入れる", detail: "400 × 300 mm" },
      bake: { label: "3 · MBCO-4ME で焼成", detail: "膨らみと焼き色" },
      cool: { label: "4 · ラックで冷却", detail: "1個 23.5 g" },
    },
    cameras: {
      depositor: "Ohaus と 8P 型への充填",
      oven: "Maruzen MBCO-4ME の庫内",
      cooling: "天板ラック",
    },
    unavailable: "フィナンシェの焼成ワークセルを表示できません。",
    label: "フィナンシェの焼成ステーションの確定状態",
    canvasLabel:
      "フィナンシェの焼成ワークセルの3D表示: FAIRINO FR10 協働ロボット、Ohaus Ranger 3000 はかり、Matsunaga 8連シリコン加工フィナンシェ型、型を1つずつのせた 400 × 300 mm の天板と天板ラック、Maruzen MBCO-4ME 4段コンベクションオーブン",
    progress: "フィナンシェの焼成の進み具合",
    mould: "Matsunaga 8P 型",
    mouldText: (count, filled, massG, steamG) =>
      `${count} × 8P（${filled}個に充填）· ${massG} g（蒸発 ${steamG} g）`,
    bosse: "膨らみと焼き色",
    bosseText: (rise, crust, coreC) =>
      `中央の膨らみ ${rise}% · 焼き色 ${crust}% · 中心 ${coreC} °C`,
    scale: "Ohaus はかり",
    scaleText: (g, dosing) =>
      `${g} g ${dosing ? "（充填中）" : "（風袋引き済み・空）"}`,
    ovenText: (tempC, mode, shelves, mm) =>
      `${tempC} °C · ${mode} · ${shelves.join("・")}段目（${mm} mm）`,
    convection: (rpm) => `コンベクション（ファン ${rpm} RPM）`,
    conventional: "通常加熱（ファン 0 RPM）",
    completed:
      "フィナンシェを焼成・検査し、型のまま天板ラックに戻して 2〜3 分冷まします。",
    recovery:
      "障害復旧のキャリブレーションを読み込みました（天板 14 mm のずれと FR10 セル1 の再設置）。復旧の工程を実行します。",
    summary: (pieces, pieceG, steamG) =>
      `（${pieces}個 × ${pieceG} g · 蒸発 ${steamG} g）`,
    ledger: "フィナンシェの充填と Maruzen MBCO-4ME 焼成の記録",
    cavities: "Matsunaga 8P の充填済みの穴",
    cavitiesText: (filled, depositedG, portionG) =>
      `${filled}個（${depositedG} g、1個 ${portionG} g）`,
    funnel: "じょうごに残った生地",
    evaporation: "Maruzen MBCO-4ME での蒸発",
    evaporationText: (g) => `${g} g（6.0% の減少）`,
    output: "合格した焼き上がり",
    outputText: (massG, coreC) => `${massG} g · 中心 ${coreC} °C`,
    mujoco: "MuJoCo 4.0.0 物理",
    mujocoSolving: "WASM で FR10 移載と MBCO-4ME の熱物理を計算中…",
    mujocoFailed: "MuJoCo WASM の検証を実行できませんでした。",
    mujocoVerified: (transferS, posErrMm, heaterKJ, samples) =>
      `FR10 移載 ${transferS} 秒（誤差 ${posErrMm} mm · ${samples} サンプル）· 加熱 ${heaterKJ} kJ`,
    mujocoBundle: "MuJoCo WASM 証明",
    mujocoBundleText: (bundle, transferDigest, ovenDigest) =>
      `バンドル ${bundle}… · FR10 ${transferDigest}… · オーブン ${ovenDigest}…`,
    handoff: "Tier 2 → Tier 3 のセル受け渡しのキャリブレーション",
    calibrate: "障害復旧の受け渡しをキャリブレーション",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by stage id. */
const STAGE_NAMES: StageNames = {
  "deposit-moulds": "Ohaus で風袋引きし Matsunaga 8P に充填",
  "load-oven": "天板を Maruzen MBCO-4ME の段に入れる",
  "convection-bake": "MBCO-4ME で焼成・膨らみと焼き色",
  "unload-cool": "検査、取り出し、型のまま天板ラックで冷却",
};

function bakeSteps(m: Messages): readonly RecipeStep[] {
  return [
    { id: "deposit", ...m.steps.deposit },
    { id: "load", ...m.steps.load },
    { id: "bake", ...m.steps.bake },
    { id: "cool", ...m.steps.cool },
  ];
}

const PHASE_INDEX: Readonly<Record<FinancierBakePhase, number>> = {
  "deposit-moulds": 0,
  "load-oven": 1,
  "convection-bake": 2,
  "unload-cool": 3,
  completed: 4,
  failed: -1,
};

function cameras(
  m: Messages,
  words: RecipeViewWords,
): readonly (readonly [FinancierBakeCameraPreset, string])[] {
  return [
    ["station", words.stationView],
    ["depositor", m.cameras.depositor],
    ["oven", m.cameras.oven],
    ["cooling", m.cameras.cooling],
  ];
}

type MuJoCoState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; proof: FinancierBakeMuJoCoProof }>
  | Readonly<{ kind: "error"; message: string }>;

function FinancierBakePhysicsView(
  props: Readonly<{
    frames: LiveSource<RecipeFrames<FinancierBakeSample>>;
    mujoco: MuJoCoState;
  }>,
): React.ReactNode {
  const { frames, mujoco } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const sceneRef = React.useRef<FinancierBakeScene | null>(null);
  const proof = mujoco.kind === "ready" ? mujoco.proof : null;
  const proofRef = React.useRef<FinancierBakeMuJoCoProof | null>(proof);
  proofRef.current = proof;
  React.useEffect(() => {
    sceneRef.current?.setMuJoCoProof(proof);
  }, [proof]);
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => {
        const scene = new FinancierBakeScene(element);
        scene.setMuJoCoProof(proofRef.current);
        sceneRef.current = scene;
        return scene;
      }}
      unavailable={m.unavailable}
      attributes={(sample) => ({
        "data-financier-bake-phase": sample.phase,
        "data-financier-bake-step": String(sample.step),
        "data-mujoco-physics": mujoco.kind,
      })}
      label={m.label}
      canvasLabel={m.canvasLabel}
      camera="station"
      cameras={cameras(m, words)}
    >
      <RecipeStepPills
        frames={frames}
        label={m.progress}
        steps={() => bakeSteps(m)}
        index={(sample) => PHASE_INDEX[sample.phase]}
      />
      <dl className="pour-over-kpi-strip">
        <RecipeStageReadout
          frames={frames}
          attribute="data-financier-bake-stage"
        />
        <dt>{m.mould}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.mouldText(
              sample.mouldTray.mouldCount,
              sample.mouldTray.cavitiesFilled,
              sample.mouldTray.currentMassG.toFixed(1),
              sample.mouldTray.evaporatedG.toFixed(1),
            )
          }
        />
        <dt>{m.bosse}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            m.bosseText(
              Math.round(sample.mouldTray.bosseRise * 100),
              Math.round(Math.min(1, sample.mouldTray.crustBrowning) * 100),
              sample.mouldTray.coreTempC.toFixed(1),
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
              sample.scale.mouldOnScale,
            )
          }
        />
        <dt>Maruzen MBCO-4ME</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) => {
            const mujocoTempC =
              proof !== null && sample.phase === "convection-bake"
                ? sampleMuJoCoOvenC(proof, sample.oven.bakeProgress)
                : null;
            const displayC = mujocoTempC ?? sample.oven.chamberTempC;
            return m.ovenText(
              displayC.toFixed(1),
              ovenModeLabel(m, sample),
              sample.oven.shelves,
              shelfHeightsMm(sample.oven.shelves),
            );
          }}
        />
        <dt>{m.mujoco}</dt>
        <dd data-mujoco-status={mujoco.kind}>
          {mujoco.kind === "loading"
            ? m.mujocoSolving
            : mujoco.kind === "error"
              ? m.mujocoFailed
              : m.mujocoVerified(
                  mujoco.proof.transferDurationS.toFixed(1),
                  mujoco.proof.positionErrorMm.toFixed(1),
                  mujoco.proof.heaterInputKJ.toFixed(1),
                  mujoco.proof.fr10JointSamples.length,
                )}
        </dd>
        {physicsEvidenceVisible() && (
          <>
            <dt>Piston funnel</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample }) =>
                `${sample.depositor.funnelBatterG.toFixed(1)} g retained batter (of 726.0 g batch)`
              }
            />
          </>
        )}
      </dl>
    </RecipeStation>
  );
}

function shelfHeightsMm(shelves: readonly FinancierOvenShelf[]): string {
  return shelves
    .map((shelf) => (MBCO4_SHELF_HEIGHT_M[shelf] * 1000).toFixed(0))
    .join(", ");
}

function ovenModeLabel(m: Messages, sample: FinancierBakeSample): string {
  return sample.oven.mode === "convection"
    ? m.convection(sample.oven.fanRpm)
    : m.conventional;
}

const FINANCIER_BAKE_RUN: RecipeRun<
  FinancierBakeSample,
  FinancierBakeRecipeConfig
> = {
  model: (recipe) => new FinancierBakeSimulationEngine(recipe),
  stages: (recipe) =>
    namedStages(financierBakeTimelineStages(recipe.mouldCount), STAGE_NAMES),
  endS: (recipe) =>
    financierBakeTimelineStages(recipe.mouldCount).at(-1)?.endS ?? 0,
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
};

type CompletedBake = Variant<FinancierBakeOutcome, "completed">;

export function FinancierBakeWorkspace(
  props: Readonly<{
    recipe: FinancierBakeRecipeConfig;
    close(): void;
    applyToSchedule?: (outcome: CompletedBake) => void;
  }>,
): React.ReactNode {
  const [activeRecipe, setActiveRecipe] = React.useState(props.recipe);
  const [mujoco, setMujoco] = React.useState<MuJoCoState>({ kind: "loading" });

  React.useEffect(() => {
    setActiveRecipe(props.recipe);
  }, [props.recipe]);

  React.useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    setMujoco({ kind: "loading" });
    void executeFinancierBakeMuJoCo(activeRecipe, abort.signal).then(
      (proof) => {
        if (!cancelled) setMujoco({ kind: "ready", proof });
      },
      (error: unknown) => {
        if (!cancelled) {
          setMujoco({
            kind: "error",
            message:
              error instanceof Error
                ? error.message
                : MESSAGES[portalLanguage()].mujocoFailed,
          });
        }
      },
    );
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [
    activeRecipe.mode,
    activeRecipe.mouldCount,
    activeRecipe.targetOvenTempC,
    activeRecipe.portionG,
  ]);

  return (
    <RecipePlaybackWorkspace
      recipe={props.recipe}
      close={props.close}
      run={FINANCIER_BAKE_RUN}
      simulationMode="mujoco"
      content={(run) =>
        financierBakeContent(
          run,
          mujoco,
          setActiveRecipe,
          props.applyToSchedule,
        )
      }
    />
  );
}

function financierBakeContent(
  run: RecipeRunView<FinancierBakeSample, FinancierBakeRecipeConfig>,
  mujoco: MuJoCoState,
  onRecipeApplied: (recipe: FinancierBakeRecipeConfig) => void,
  applyToSchedule: ((outcome: CompletedBake) => void) | undefined,
): RecipeContent {
  const { recipe, frames, outcome } = run;
  const m = MESSAGES[portalLanguage()];
  const words = RECIPE_VIEW_WORDS[portalLanguage()];
  function runFaultRecoveryCalibration(): void {
    const next: FinancierBakeRecipeConfig = {
      ...recipe,
      mode: "convection",
      targetOvenTempC: 170,
      check: "carrier-handoff-recovery",
    };
    onRecipeApplied(next);
    run.apply(next, m.recovery, true);
  }
  return {
    title: m.title,
    scene: <FinancierBakePhysicsView frames={frames} mujoco={mujoco} />,
    summary:
      outcome?.kind === "completed" ? (
        <>
          <strong>{outcome.bakedFinanciersG.toFixed(1)} g</strong>
          {m.summary(
            outcome.acceptedPieces,
            outcome.pieceMassG.toFixed(1),
            outcome.evaporatedWaterG.toFixed(1),
          )}
        </>
      ) : null,
    scenario: (
      <FinancierBakeScenarioForm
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
          <dt>{m.cavities}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.cavitiesText(
                sample.mouldTray.cavitiesFilled,
                sample.mouldTray.depositedG.toFixed(1),
                recipe.portionG.toFixed(0),
              )
            }
          />
          <dt>{m.funnel}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              `${sample.depositor.funnelBatterG.toFixed(1)} g`
            }
          />
          <dt>{m.evaporation}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.evaporationText(sample.mouldTray.evaporatedG.toFixed(1))
            }
          />
          <dt>{m.output}</dt>
          <LiveText
            as="dd"
            source={frames}
            text={({ sample }) =>
              m.outputText(
                sample.mouldTray.currentMassG.toFixed(1),
                sample.mouldTray.coreTempC.toFixed(1),
              )
            }
          />
          {mujoco.kind === "ready" && (
            <>
              <dt>{m.mujocoBundle}</dt>
              <dd data-mujoco-bundle={mujoco.proof.executionBundleId}>
                {m.mujocoBundleText(
                  mujoco.proof.executionBundleId.slice(0, 12),
                  mujoco.proof.transferDigest.slice(0, 12),
                  (mujoco.proof.ovenCheckpointDigest ?? "none").slice(0, 12),
                )}
              </dd>
            </>
          )}
          {outcome?.kind === "completed" && (
            <>
              <dt>{m.handoff}</dt>
              <dd data-handoff-preset={outcome.handoffRecovery.preset}>
                {outcome.handoffRecovery.summary}
              </dd>
            </>
          )}
        </dl>
      </>
    ),
    graph: { kind: "financier", part: "bake" },
    actions: (
      <>
        {run.status === "blocked" && (
          <button
            type="button"
            className="factory-primary"
            onClick={runFaultRecoveryCalibration}
          >
            {m.calibrate}
          </button>
        )}
        {outcome?.kind === "completed" && applyToSchedule !== undefined && (
          <button
            type="button"
            className="factory-primary"
            data-handoff-recovery-preset={outcome.handoffRecovery.preset}
            onClick={() => applyToSchedule(outcome)}
          >
            {words.applyToSchedule}
          </button>
        )}
      </>
    ),
  };
}

function FinancierBakeScenarioForm(props: {
  readonly recipe: FinancierBakeRecipeConfig;
  readonly notice: string;
  readonly apply: (next: FinancierBakeRecipeConfig) => void;
}): React.ReactNode {
  const m = useMessages(FINANCIER_BAKE_CHOICES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [mode, setMode] = React.useState<FinancierBakeMode>(props.recipe.mode);
  const [mouldCount, setMouldCount] = React.useState<FinancierMouldCount>(
    props.recipe.mouldCount,
  );
  const [check, setCheck] = React.useState<FinancierBakeCheck>(
    props.recipe.check,
  );
  return (
    <RecipeScenarioForm
      notice={props.notice}
      apply={() =>
        props.apply({
          ...props.recipe,
          mode,
          mouldCount,
          targetOvenTempC: mode === "convection" ? 170 : 180,
          check,
        })
      }
    >
      <RecipeChoice
        label={m.modeLabel}
        items={bakeModeItems(m)}
        value={mode}
        choose={(value) => setMode(value)}
      />
      <RecipeChoice
        label={m.mouldLabel}
        items={mouldCountItems(m)}
        value={String(mouldCount)}
        choose={(value) => setMouldCount(mouldCountFrom(value))}
      />
      <RecipeChoice
        label={words.processCheck}
        items={bakeCheckItems(m, words)}
        value={check}
        choose={(value) => setCheck(value)}
      />
    </RecipeScenarioForm>
  );
}
