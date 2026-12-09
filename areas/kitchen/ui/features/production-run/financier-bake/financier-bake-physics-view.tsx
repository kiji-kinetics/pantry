import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import {
  FinancierBakeSimulationEngine,
  financierBakeTimelineStages,
  type FinancierBakeCheck,
  type FinancierBakeMode,
  type FinancierBakeOutcome,
  type FinancierBakePhase,
  type FinancierBakeRecipeConfig,
  type FinancierBakeSample,
  type FinancierMouldCount,
  type FinancierRackSlot,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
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
    title: "Financier Bake · Mould Depositing & Maruzen MBCO-5E",
    steps: {
      deposit: { label: "1 · Deposit 8P", detail: "25 g × 8 · 78%" },
      load: { label: "2 · Rack Load", detail: "600 × 400 mm" },
      bake: { label: "3 · MBCO-5E Bake", detail: "Bosse & Crust" },
      cool: { label: "4 · Grid Cool", detail: "23.5 g / pc" },
    },
    cameras: {
      depositor: "Ohaus & 8P mould dosing",
      oven: "Maruzen MBCO-5E chamber",
      cooling: "In-mould wire grid",
    },
    unavailable: "The Financier bake workcell visual is unavailable.",
    label: "Accepted financier bake station state",
    canvasLabel:
      "3D Financier bake workcell with FAIRINO FR10 Cobot, Ohaus Ranger 3000 scale, Matsunaga 8-cavity silicone-coated financier mould, 600 by 400 mm carrier tray, and Maruzen MBCO-5E 5-tray convection oven",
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
    ovenText: (tempC: string, mode: string, slot: number, mm: string) =>
      `${tempC} °C · ${mode} · Slot ${slot} (${mm} mm)`,
    convection: (rpm: number) => `Convection (${rpm} RPM fan)`,
    conventional: "Conventional (0 RPM fan)",
    completed:
      "Financiers baked, inspected, and staged on wire grid for 2–3 min in-mould cooling.",
    recovery:
      "Fault-recovery calibration preset loaded (14 mm carrier slip + FR10 cell 1 re-seat). Running recovery cycle.",
    summary: (pieces: number, pieceG: string, steamG: string) =>
      ` (${pieces} financiers @ ${pieceG} g · ${steamG} g steam loss)`,
    ledger: "Financier Dosing & Maruzen MBCO-5E Bake Ledger",
    cavities: "Matsunaga 8P cavities filled",
    cavitiesText: (filled: number, depositedG: string, portionG: string) =>
      `${filled} cavities (${depositedG} g @ ${portionG} g)`,
    funnel: "Retained batter in funnel",
    evaporation: "Maruzen MBCO-5E evaporation",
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
    modeLabel: "Maruzen MBCO-5E oven mode",
    modes: {
      convection: "170 °C Convection (1450 RPM fan)",
      conventional: "180 °C Conventional",
    },
    mouldLabel: "Matsunaga 8P mould load",
    moulds: [
      "1 × Matsunaga 8P (8 pcs · 200 g → 188 g)",
      "2 × Matsunaga 8P (16 pcs · 400 g → 376 g)",
      "3 × Matsunaga 8P (24 pcs · 600 g → 564 g)",
    ],
    slotLabel: "Maruzen MBCO-5E rack rail slot",
    slots: [
      "Slot 2 (Z = 269 mm lower-mid rail)",
      "Slot 3 (Z = 357 mm centre rail)",
      "Slot 4 (Z = 445 mm upper-mid rail)",
    ],
    checks: {
      none: "Normal bake & accepted inspection",
      underPreheated: "Delayed oven preheat (< 155 °C admission block)",
      overBaked: "Scorched crust inspection rejection (> 200 °C)",
    },
  },
  ja: {
    name: "フィナンシェの焼成",
    title: "フィナンシェの焼成・型への充填と Maruzen MBCO-5E",
    steps: {
      deposit: { label: "1 · 8P に充填", detail: "25 g × 8 · 78%" },
      load: { label: "2 · ラックに入れる", detail: "600 × 400 mm" },
      bake: { label: "3 · MBCO-5E で焼成", detail: "膨らみと焼き色" },
      cool: { label: "4 · 網で冷却", detail: "1個 23.5 g" },
    },
    cameras: {
      depositor: "Ohaus と 8P 型への充填",
      oven: "Maruzen MBCO-5E の庫内",
      cooling: "型のまま網の上",
    },
    unavailable: "フィナンシェの焼成ワークセルを表示できません。",
    label: "フィナンシェの焼成ステーションの確定状態",
    canvasLabel:
      "フィナンシェの焼成ワークセルの3D表示: FAIRINO FR10 協働ロボット、Ohaus Ranger 3000 はかり、Matsunaga 8連シリコン加工フィナンシェ型、600 × 400 mm のキャリア天板、Maruzen MBCO-5E 5段コンベクションオーブン",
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
    ovenText: (tempC, mode, slot, mm) =>
      `${tempC} °C · ${mode} · ${slot}段目（${mm} mm）`,
    convection: (rpm) => `コンベクション（ファン ${rpm} RPM）`,
    conventional: "通常加熱（ファン 0 RPM）",
    completed:
      "フィナンシェを焼成・検査し、型のまま網の上で 2〜3 分冷ます位置に置きました。",
    recovery:
      "障害復旧のキャリブレーションを読み込みました（キャリア 14 mm のずれと FR10 セル1 の再設置）。復旧の工程を実行します。",
    summary: (pieces, pieceG, steamG) =>
      `（${pieces}個 × ${pieceG} g · 蒸発 ${steamG} g）`,
    ledger: "フィナンシェの充填と Maruzen MBCO-5E 焼成の記録",
    cavities: "Matsunaga 8P の充填済みの穴",
    cavitiesText: (filled, depositedG, portionG) =>
      `${filled}個（${depositedG} g、1個 ${portionG} g）`,
    funnel: "じょうごに残った生地",
    evaporation: "Maruzen MBCO-5E での蒸発",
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
    modeLabel: "Maruzen MBCO-5E の加熱方式",
    modes: {
      convection: "170 °C コンベクション（ファン 1450 RPM）",
      conventional: "180 °C 通常加熱",
    },
    mouldLabel: "Matsunaga 8P 型の数",
    moulds: [
      "1 × Matsunaga 8P（8個 · 200 g → 188 g）",
      "2 × Matsunaga 8P（16個 · 400 g → 376 g）",
      "3 × Matsunaga 8P（24個 · 600 g → 564 g）",
    ],
    slotLabel: "Maruzen MBCO-5E のラックの段",
    slots: [
      "2段目（Z = 269 mm、中段の下）",
      "3段目（Z = 357 mm、中央）",
      "4段目（Z = 445 mm、中段の上）",
    ],
    checks: {
      none: "通常の焼成と検査合格",
      underPreheated: "オーブンの予熱の遅れ（155 °C 未満で投入を止める）",
      overBaked: "焦げた焼き色で検査不合格（200 °C 超）",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages of the run bar, by stage id. */
const STAGE_NAMES: StageNames = {
  "deposit-moulds": "Ohaus で風袋引きし Matsunaga 8P に充填",
  "load-oven": "キャリアで運び Maruzen MBCO-5E のラックに入れる",
  "convection-bake": "MBCO-5E で焼成・膨らみと焼き色",
  "unload-cool": "検査、取り出し、型のまま網で冷却",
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
        <dt>Maruzen MBCO-5E</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) => {
            const bakeU = Math.max(0, Math.min(1, (sample.timeS - 32) / 16));
            const mujocoTempC =
              proof !== null && sample.phase === "convection-bake"
                ? sampleMuJoCoOvenC(proof, bakeU)
                : null;
            const displayC = mujocoTempC ?? sample.oven.chamberTempC;
            return m.ovenText(
              displayC.toFixed(1),
              ovenModeLabel(m, sample),
              sample.oven.rackSlot,
              (sample.oven.rackHeightM * 1000).toFixed(0),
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
  stages: () => namedStages(financierBakeTimelineStages(), STAGE_NAMES),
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
  endS: 60,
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
    activeRecipe.rackSlot,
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

function checkItems(
  m: Messages,
  words: RecipeViewWords,
): readonly Readonly<{ value: FinancierBakeCheck; label: string }>[] {
  return [
    { value: "none", label: m.checks.none },
    { value: "carrier-handoff-recovery", label: words.carrierSlipRecovery },
    { value: "cell-2-restage-recovery", label: words.cellTwoRestage },
    { value: "under-preheated", label: m.checks.underPreheated },
    { value: "over-baked", label: m.checks.overBaked },
  ];
}

function FinancierBakeScenarioForm(props: {
  readonly recipe: FinancierBakeRecipeConfig;
  readonly notice: string;
  readonly apply: (next: FinancierBakeRecipeConfig) => void;
}): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const [mode, setMode] = React.useState<FinancierBakeMode>(props.recipe.mode);
  const [mouldCount, setMouldCount] = React.useState<FinancierMouldCount>(
    props.recipe.mouldCount,
  );
  const [rackSlot, setRackSlot] = React.useState<FinancierRackSlot>(
    props.recipe.rackSlot,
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
          rackSlot,
          targetOvenTempC: mode === "convection" ? 170 : 180,
          check,
        })
      }
    >
      <RecipeChoice
        label={m.modeLabel}
        items={[
          { value: "convection", label: m.modes.convection },
          { value: "conventional", label: m.modes.conventional },
        ]}
        value={mode}
        choose={(value) =>
          setMode(value === "conventional" ? "conventional" : "convection")
        }
      />
      <RecipeChoice
        label={m.mouldLabel}
        items={m.moulds.map((label, index) => ({
          value: String(index + 1),
          label,
        }))}
        value={String(mouldCount)}
        choose={(value) => {
          const v = Number(value);
          setMouldCount(v === 2 ? 2 : v === 3 ? 3 : 1);
        }}
      />
      <RecipeChoice
        label={m.slotLabel}
        items={m.slots.map((label, index) => ({
          value: String(index + 2),
          label,
        }))}
        value={String(rackSlot)}
        choose={(value) => {
          const v = Number(value);
          setRackSlot(v === 2 ? 2 : v === 4 ? 4 : 3);
        }}
      />
      <RecipeChoice
        label={words.processCheck}
        items={checkItems(m, words)}
        value={check}
        choose={(value) =>
          setCheck(
            value === "carrier-handoff-recovery" ||
              value === "cell-2-restage-recovery" ||
              value === "under-preheated" ||
              value === "over-baked"
              ? value
              : "none",
          )
        }
      />
    </RecipeScenarioForm>
  );
}
