import React from "react";
import {
  ORIGINAL_ANIMATION,
  modelTime,
  runEnd,
  steppedRun,
  warpedStages,
  type AnimationPlan,
  type AnimationPlanBuilder,
} from "../recipe-clock";
import {
  CafeShiftSimulationEngine,
  cafeShiftGrinderLabel,
  cafeShiftTimelineStages,
  type CafeShiftAppliance,
  type CafeShiftCheck,
  type CafeShiftGrinder,
  type CafeShiftOutcome,
  type CafeShiftPhase,
  type CafeShiftRecipeConfig,
  type CafeShiftSample,
  type CafeShiftStaffing,
} from "@kiji-kinetics/production-simulation/recipes/cafe-shift/model";
import { CafeShiftScene, type CafeShiftCameraPreset } from "./cafe-shift-scene";
import { recipeFrames, type RecipeFrames } from "../shared/playback-controller";
import {
  espressoMuJoCoStage,
  executeRecipeMuJoCo,
  grinderMuJoCoStage,
  ovenMuJoCoStage,
  RecipeMuJoCoKpiRows,
  RecipeMuJoCoLedgerRows,
  type RecipeApplianceStage,
  type RecipeMuJoCoState,
} from "../shared/recipe-mujoco";
import { stepRecipeRun, type RecipeRunStatus } from "../shared/recipe-run";
import { Live, LiveText } from "../shared/live";
import { deriveLive, LiveValue, type LiveSource } from "../shared/live-value";
import { RecipeChoice, RecipeScenarioForm } from "../shared/recipe-form";
import {
  RecipeStation,
  RecipeStepPills,
  type RecipeStep,
} from "../shared/recipe-station";
import {
  recipeWorkspaceView,
  RecipeRunControl,
  RecipeWorkspaceLayout,
  type RecipeWorkspaceView,
} from "../shared/recipe-workspace";
import "../oven-workspace.css";
// The station readout uses the pour-over styles, so this view loads them itself.
import type { Variant } from "@kiji-kinetics/type-utils";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { namedStages, type StageNames } from "../stage-names";

type Item = Readonly<{ value: string; label: string }>;

const MESSAGES = defineMessages({
  en: {
    steps: [
      { label: "1 · Batter", detail: "Mix & Shot 1" },
      { label: "2 · 8P Dose", detail: "Mould & Shot 2" },
      { label: "3 · 170 °C Bake", detail: "Oven & Bar" },
      { label: "4 · Demould & Pack", detail: "Sample & Seal" },
    ],
    camera: {
      overview: "Café shift overview",
      bakery: "Financier patisserie line",
      espressoBar: (machine: string) => `Espresso bar (${machine})`,
      packing: "Cooling rack & gift box",
    },
    unavailable: "The combined café shift workcell visual is unavailable.",
    stationLabel: "Accepted combined café shift state",
    canvasLabel: (machine: string) =>
      `3D combined café shift workspace with Head Baker #1, Hobart HL200 mixer, Maruzen MIH-02C hob, Maruzen MBCO-4ME oven, 16-level cooling rack, Ohaus Ranger 3000 scale, gold-ribbon gift box, Lead Barista #2, Hoshizaki IM-35P undercounter ice maker, and ${machine}`,
    stepsLabel: "Café shift stages",
    patisserieBaker: "Patisserie baker",
    espressoBarista: "Espresso barista",
    espressoBar: "Espresso bar",
    financiers: "Financiers",
    shiftClock: "Shift clock",
    barLine: (
      served: string,
      orders: string,
      boiler: string,
      pressure: string,
      grinder: string,
      ice: string,
    ) =>
      `${served} g (${orders} cups) · ${boiler} °C · ${pressure} bar · ${grinder} · IM-35P ${ice}`,
    iceStock: (kg: string, watts: number) => `${kg} kg ice (${watts} W)`,
    financierLine: (
      packed: number,
      net: string,
      sample: number,
      rejected: number,
      batter: string,
    ) =>
      `${packed} packed (${net} g) · ${sample} sample${
        rejected > 0 ? ` · ${rejected} rejected` : ""
      } · ${batter} g batter`,
    clockLine: (clock: number, staffing: string) => `${clock} s · ${staffing}`,
    twoWorkersWait: "2 Workers (0 s wait)",
    oneWorkerWait: (wait: number) => `1 worker (${wait} s wait)`,
    prepared: (
      machine: string,
      loads: number,
      orders: number,
      staffing: CafeShiftStaffing,
    ) =>
      `Prepared ${machine} · ${loads} load(s) · ${orders} espresso orders (${staffing}).`,
    title: (loads: number, orders: number, machine: string) =>
      `Financiers (${loads} load${loads > 1 ? "s" : ""}) & Espresso (${orders} orders · ${machine})`,
    completeShift: "Complete shift",
    summaryEspresso: (grams: string) => `${grams} g espresso`,
    summaryPacked: (packed: number) => `${packed} packed financiers`,
    summaryRest: (
      net: string,
      sample: string,
      rejected: number,
      clock: number,
    ) =>
      ` (${net} g net · ${sample} g sample${
        rejected > 0 ? ` · ${rejected} rejected` : ""
      } · ${clock} s clock)`,
    ledger: "Combined Café Shift Ledger",
    servedEspresso: "Served espresso",
    servedLine: (
      grams: string,
      served: number,
      orders: number,
      machine: string,
    ) => `${grams} g (${served}/${orders} orders on ${machine})`,
    grinder: "Single-dose grinder",
    groundLine: (grinder: string, grams: string) =>
      `${grinder} (${grams} g ground)`,
    iceMaker: "Undercounter ice maker",
    iceLine: (kg: string, mode: string, watts: number) =>
      `Hoshizaki IM-35P (${kg} kg stock · ${mode} · ${watts} W)`,
    iceMode: {
      "jet-spray-freezing": "jet-spray-freezing",
      "hot-gas-harvest": "hot-gas-harvest",
      "bin-full-standby": "bin-full-standby",
      "door-open-scoop": "door-open-scoop",
    } satisfies Record<CafeShiftSample["iceMakerMode"], string>,
    extractionWaste: "Interrupted extraction waste",
    discarded: (grams: string) => `${grams} g discarded`,
    packedFinanciers: "Packed financiers",
    packedLine: (pieces: number, grams: string) =>
      `${pieces} pieces (${grams} g net in gold-ribbon ballotin)`,
    crumbSample: "Crumb check sample",
    crumbLine: (pieces: number, grams: string) =>
      `${pieces} piece (${grams} g on Ohaus Ranger 3000)`,
    rejectedFinanciers: "Rejected financiers",
    rejectedLine: (pieces: number, grams: string) =>
      `${pieces} pieces (${grams} g disposed)`,
    retainedBatter: "Retained batter inventory",
    retainedLine: (grams: string) => `${grams} g of 726.0 g batch`,
    contention: "Logical shift clock & contention",
    contentionLine: (clock: number, wait: number) =>
      `${clock} s (${wait} s worker contention wait)`,
    comparison: "Completed shift comparison",
    completedRuns: (count: number) => `Completed shift runs (${count})`,
    runLine: (
      machine: string,
      grinder: string,
      loads: number,
      orders: number,
      twoWorkers: boolean,
      espresso: string,
      packed: number,
      rejected: number,
      clock: number,
    ) =>
      `${machine} · ${grinder} · ${loads}L/${orders}E · ${twoWorkers ? "2 Workers" : "1 Worker"}: ${espresso} g espresso, ${packed} packed, ${rejected} rejected (${clock} s)`,
    pauseProduction: "Pause production",
    applyToSchedule: "Apply to Tier 3 schedule",
    clockBefore: " (",
    clockAfter: " s shift clock)",
    form: "Cafe shift scenario controls",
    espressoMachine: "Espresso machine",
    financierLoads: "Financier loads",
    espressoOrders: "Espresso orders",
    staffing: "Shift staffing",
    check: "Quality & fault journey",
    checkTrigger: "Quality and fault journey",
    grinderItems: [
      {
        value: "miicoffee-df64-gen2",
        label: "MiiCoffee DF64 II (Gen 2 · 64 mm flat)",
      },
      { value: "option-o-lagom-casa", label: "Option-O Lagom Casa" },
      { value: "timemore-bricks-01s", label: "Timemore Bricks 01S" },
      { value: "fellow-opus-2", label: "Fellow Opus 2" },
    ] as readonly Item[],
    loadItems: [
      { value: "1", label: "1 load · 8 cavities (7 packed + 1 sample)" },
      { value: "2", label: "2 loads · 16 cavities (15 packed + 1 sample)" },
      { value: "3", label: "3 loads · 24 cavities (23 packed + 1 sample)" },
    ] as readonly Item[],
    orderItems: [
      { value: "2", label: "2 orders (72.0 g served espresso)" },
      { value: "4", label: "4 orders (144.0 g served espresso)" },
    ] as readonly Item[],
    staffingItems: [
      { value: "two-workers", label: "Two workers · Baker #1 + Barista #2" },
      {
        value: "single-worker",
        label: "Single shared worker (contention wait)",
      },
    ] as readonly Item[],
    checkItems: [
      { value: "none", label: "Uninterrupted shift · accept all loads" },
      {
        value: "reject-second-load",
        label: "Reject second load (7 packed · 8 rejected · 72.0 g espresso)",
      },
      {
        value: "interrupted-extraction",
        label:
          "Interrupted extraction on Order 2 (18.0 g discarded & recovered)",
      },
    ] as readonly Item[],
  },
  ja: {
    steps: [
      { label: "1 · 生地", detail: "混合とショット1" },
      { label: "2 · 8P 充填", detail: "型とショット2" },
      { label: "3 · 170 °C 焼成", detail: "オーブンとバー" },
      { label: "4 · 型抜きと包装", detail: "サンプルと封" },
    ],
    camera: {
      overview: "カフェのシフト全体",
      bakery: "フィナンシェの製菓ライン",
      espressoBar: (machine) => `エスプレッソバー (${machine})`,
      packing: "冷却ラックとギフトボックス",
    },
    unavailable: "カフェの合同シフトのワークセル表示は利用できません。",
    stationLabel: "カフェの合同シフトの確定した状態",
    canvasLabel: (machine) =>
      `カフェの合同シフトの3Dワークスペース: ヘッドベーカー #1、Hobart HL200 ミキサー、Maruzen MIH-02C IH コンロ、Maruzen MBCO-4ME オーブン、16段の冷却ラック、Ohaus Ranger 3000 はかり、金リボンのギフトボックス、リードバリスタ #2、Hoshizaki IM-35P アンダーカウンター製氷機、${machine}`,
    stepsLabel: "カフェのシフトの工程",
    patisserieBaker: "製菓担当",
    espressoBarista: "エスプレッソのバリスタ",
    espressoBar: "エスプレッソバー",
    financiers: "フィナンシェ",
    shiftClock: "シフト時計",
    barLine: (served, orders, boiler, pressure, grinder, ice) =>
      `${served} g (${orders}杯) · ${boiler} °C · ${pressure} bar · ${grinder} · IM-35P ${ice}`,
    iceStock: (kg, watts) => `氷 ${kg} kg (${watts} W)`,
    financierLine: (packed, net, sample, rejected, batter) =>
      `包装済み ${packed}個 (${net} g) · サンプル ${sample}個${
        rejected > 0 ? ` · 不合格 ${rejected}個` : ""
      } · 生地 ${batter} g`,
    clockLine: (clock, staffing) => `${clock} s · ${staffing}`,
    twoWorkersWait: "作業者2人 (待ち 0 s)",
    oneWorkerWait: (wait) => `作業者1人 (待ち ${wait} s)`,
    prepared: (machine, loads, orders, staffing) =>
      `${machine} · ${loads}回分 · エスプレッソの注文${orders}件 (${
        staffing === "two-workers" ? "作業者2人" : "作業者1人"
      }) を準備しました。`,
    title: (loads, orders, machine) =>
      `フィナンシェ (${loads}回分) とエスプレッソ (注文${orders}件 · ${machine})`,
    completeShift: "シフトを完了",
    summaryEspresso: (grams) => `エスプレッソ ${grams} g`,
    summaryPacked: (packed) => `包装済みフィナンシェ ${packed}個`,
    summaryRest: (net, sample, rejected, clock) =>
      ` (正味 ${net} g · サンプル ${sample} g${
        rejected > 0 ? ` · 不合格 ${rejected}個` : ""
      } · シフト時計 ${clock} s)`,
    ledger: "カフェの合同シフトの記録",
    servedEspresso: "提供したエスプレッソ",
    servedLine: (grams, served, orders, machine) =>
      `${grams} g (${machine} で注文 ${served}/${orders}件)`,
    grinder: "シングルドーズグラインダー",
    groundLine: (grinder, grams) => `${grinder} (挽いた量 ${grams} g)`,
    iceMaker: "アンダーカウンター製氷機",
    iceLine: (kg, mode, watts) =>
      `Hoshizaki IM-35P (貯氷 ${kg} kg · ${mode} · ${watts} W)`,
    iceMode: {
      "jet-spray-freezing": "噴射式で製氷中",
      "hot-gas-harvest": "ホットガスで離氷中",
      "bin-full-standby": "貯氷満杯で待機中",
      "door-open-scoop": "扉を開けて氷をすくい中",
    },
    extractionWaste: "中断した抽出のロス",
    discarded: (grams) => `廃棄 ${grams} g`,
    packedFinanciers: "包装済みのフィナンシェ",
    packedLine: (pieces, grams) =>
      `${pieces}個 (金リボンのバロタンに正味 ${grams} g)`,
    crumbSample: "断面確認のサンプル",
    crumbLine: (pieces, grams) =>
      `${pieces}個 (Ohaus Ranger 3000 で ${grams} g)`,
    rejectedFinanciers: "不合格のフィナンシェ",
    rejectedLine: (pieces, grams) => `${pieces}個 (廃棄 ${grams} g)`,
    retainedBatter: "残った生地の在庫",
    retainedLine: (grams) => `バッチ 726.0 g のうち ${grams} g`,
    contention: "シフト時計と作業者の競合",
    contentionLine: (clock, wait) =>
      `${clock} s (作業者の競合による待ち ${wait} s)`,
    comparison: "完了したシフトの比較",
    completedRuns: (count) => `完了したシフトの実行 (${count}件)`,
    runLine: (
      machine,
      grinder,
      loads,
      orders,
      twoWorkers,
      espresso,
      packed,
      rejected,
      clock,
    ) =>
      `${machine} · ${grinder} · ${loads}L/${orders}E · ${twoWorkers ? "作業者2人" : "作業者1人"}: エスプレッソ ${espresso} g、包装 ${packed}個、不合格 ${rejected}個 (${clock} s)`,
    pauseProduction: "製造を一時停止",
    applyToSchedule: "Tier 3 の予定に適用",
    clockBefore: " (シフト時計 ",
    clockAfter: " s)",
    form: "カフェのシフトのシナリオ設定",
    espressoMachine: "エスプレッソマシン",
    financierLoads: "フィナンシェの焼成回数",
    espressoOrders: "エスプレッソの注文",
    staffing: "シフトの人員",
    check: "品質と不具合の想定",
    checkTrigger: "品質と不具合の想定",
    grinderItems: [
      {
        value: "miicoffee-df64-gen2",
        label: "MiiCoffee DF64 II (Gen 2 · 64 mm フラット刃)",
      },
      { value: "option-o-lagom-casa", label: "Option-O Lagom Casa" },
      { value: "timemore-bricks-01s", label: "Timemore Bricks 01S" },
      { value: "fellow-opus-2", label: "Fellow Opus 2" },
    ],
    loadItems: [
      { value: "1", label: "1回分 · 8個取り (包装7個 + サンプル1個)" },
      { value: "2", label: "2回分 · 16個取り (包装15個 + サンプル1個)" },
      { value: "3", label: "3回分 · 24個取り (包装23個 + サンプル1個)" },
    ],
    orderItems: [
      { value: "2", label: "注文2件 (提供するエスプレッソ 72.0 g)" },
      { value: "4", label: "注文4件 (提供するエスプレッソ 144.0 g)" },
    ],
    staffingItems: [
      { value: "two-workers", label: "作業者2人 · ベーカー #1 + バリスタ #2" },
      { value: "single-worker", label: "作業者1人で共有 (競合の待ちあり)" },
    ],
    checkItems: [
      { value: "none", label: "中断なしのシフト · すべて合格" },
      {
        value: "reject-second-load",
        label: "2回目を不合格 (包装7個 · 不合格8個 · エスプレッソ 72.0 g)",
      },
      {
        value: "interrupted-extraction",
        label: "注文2で抽出を中断 (18.0 g を廃棄して抽出し直し)",
      },
    ],
  },
});

type ViewProps = Readonly<{
  frames: LiveSource<RecipeFrames<CafeShiftSample>>;
  mujoco: RecipeMuJoCoState;
}>;

/** The Japanese names of the run's stages; the model names them in English. */
function stageNames(cavities: number): StageNames {
  return {
    "batter-and-order-1":
      "焦がしバター・HL200 で混合・エスプレッソ注文1 (36.0 g)",
    "deposit-and-order-2": `Matsunaga 8P に充填 (${cavities}個)・エスプレッソ注文2`,
    "bake-and-bar-service":
      "Maruzen MBCO-4ME で 170 °C 焼成・バーでコースターを提供",
    "bake-review-and-demould":
      "焼き上がりの品質確認・16段ラックで冷却・網の上で型抜き",
    "crumb-check-and-pack":
      "Ohaus で 23.5 g の断面サンプル・金リボンのバロタンに包装",
  };
}

const SHIFT_STEP_IDS = [
  "batter-and-order-1",
  "deposit-and-order-2",
  "bake-and-bar-service",
  "crumb-check-and-pack",
] as const;

/** The step pills of the station, in the Portal's language. */
function shiftSteps(messages: (typeof MESSAGES)["en"]): readonly RecipeStep[] {
  return SHIFT_STEP_IDS.map((id, index) => ({
    id,
    label: messages.steps[index]?.label ?? id,
    detail: messages.steps[index]?.detail ?? "",
  }));
}

const PHASE_INDEX: Readonly<Record<CafeShiftPhase, number>> = {
  "batter-and-order-1": 0,
  "deposit-and-order-2": 1,
  "bake-and-bar-service": 2,
  "bake-review-and-demould": 3,
  "crumb-check-and-pack": 3,
  completed: 4,
  failed: -1,
};

function CafeShiftPhysicsView(props: ViewProps): React.ReactNode {
  const { frames, mujoco } = props;
  const messages = useMessages(MESSAGES);
  // The appliance belongs to the scenario: it changes with a new run.
  const sample = frames.get().sample;
  const machineLabel =
    sample.appliance === "linea"
      ? "La Marzocco Linea Classic S"
      : "Victoria Arduino Eagle One";
  const cameras: readonly (readonly [
    CafeShiftCameraPreset,
    React.ReactNode,
  ])[] = [
    ["overview", messages.camera.overview],
    ["bakery", messages.camera.bakery],
    [
      "espresso-bar",
      messages.camera.espressoBar(
        sample.appliance === "linea" ? "Linea" : "Eagle One",
      ),
    ],
    ["packing", messages.camera.packing],
  ];
  return (
    <RecipeStation
      frames={frames}
      scene={(element) => new CafeShiftScene(element)}
      unavailable={messages.unavailable}
      attributes={(next) => ({
        "data-cafe-shift-phase": next.phase,
        "data-cafe-shift-step": String(next.step),
        "data-cafe-shift-grinder": next.grinder,
        "data-mujoco-physics": mujoco.kind,
      })}
      label={messages.stationLabel}
      canvasLabel={messages.canvasLabel(machineLabel)}
      camera="overview"
      cameras={cameras}
    >
      <RecipeStepPills
        frames={frames}
        label={messages.stepsLabel}
        steps={() => shiftSteps(messages)}
        index={(next) => PHASE_INDEX[next.phase]}
      />
      <dl>
        <dt>{messages.patisserieBaker}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) => `${sample.bakerStatus}`}
        />
        <dt>{messages.espressoBarista}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) => `${sample.baristaStatus}`}
        />
        <dt>{messages.espressoBar}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            messages.barLine(
              sample.servedEspressoG.toFixed(1),
              `${sample.servedOrders}/${sample.espressoOrders}`,
              sample.coffeeBoilerC.toFixed(0),
              sample.brewPressureBar.toFixed(1),
              `${cafeShiftGrinderLabel(sample.grinder)} (${sample.grinderRpm} RPM)`,
              messages.iceStock(
                sample.iceBinStockKg.toFixed(2),
                sample.iceMakerPowerW,
              ),
            )
          }
        />
        <dt>{messages.financiers}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            messages.financierLine(
              sample.packedFinanciers,
              sample.packedNetMassG.toFixed(1),
              sample.crumbSamplePieces,
              sample.rejectedFinanciers,
              sample.retainedBatterG.toFixed(0),
            )
          }
        />
        <dt>{messages.shiftClock}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample }) =>
            messages.clockLine(
              sample.logicalClockS,
              sample.staffing === "two-workers"
                ? messages.twoWorkersWait
                : messages.oneWorkerWait(sample.workerContentionWaitS),
            )
          }
        />
        <RecipeMuJoCoKpiRows state={mujoco} />
      </dl>
    </RecipeStation>
  );
}

type WorkspaceProps = Readonly<{
  recipe: CafeShiftRecipeConfig;
  close(): void;
  applyToSchedule?(outcome: Variant<CafeShiftOutcome, "completed">): void;
}>;

type CompletedShift = Variant<CafeShiftOutcome, "completed">;

/** The completed runs with this outcome, once for each scenario. */
function withCompletedRun(
  runs: readonly CompletedShift[],
  outcome: CafeShiftOutcome | null,
): readonly CompletedShift[] {
  return outcome !== null &&
    outcome.kind === "completed" &&
    !runs.some(
      (r) =>
        r.appliance === outcome.appliance &&
        r.grinder === outcome.grinder &&
        r.staffing === outcome.staffing &&
        r.financierLoads === outcome.financierLoads &&
        r.espressoOrders === outcome.espressoOrders &&
        r.check === outcome.check,
    )
    ? [...runs, outcome]
    : runs;
}

type WorkspaceState = RecipeWorkspaceView &
  Readonly<{
    config: CafeShiftRecipeConfig;
    status: RecipeRunStatus;
    outcome: CafeShiftOutcome | null;
    completedRuns: readonly CompletedShift[];
    notice: string;
    mujoco: RecipeMuJoCoState;
  }>;

function cafeShiftMuJoCoStages(
  config: CafeShiftRecipeConfig,
): readonly RecipeApplianceStage[] {
  const grinder = config.grinder ?? "miicoffee-df64-gen2";
  const batterMassKg = Math.max(0.2, (config.financierLoads * 8 * 25) / 1000);
  return [
    grinderMuJoCoStage(
      cafeShiftGrinderLabel(grinder).split(" ")[0] ?? "Grinder",
      grinder,
      "shift-espresso-dose",
      0.018,
    ),
    espressoMuJoCoStage(config.appliance, "shift-espresso-shot", 0.036),
    ovenMuJoCoStage("shift-financier-loads", batterMassKg),
  ];
}

export class CafeShiftWorkspace extends React.Component<
  WorkspaceProps,
  WorkspaceState
> {
  private engine: CafeShiftSimulationEngine;
  private animation: AnimationPlan = ORIGINAL_ANIMATION;
  /** The run's clock while the animation follows a draft. */
  private runS = 0;
  private timer: number | null = null;
  private mujocoAbort: AbortController | null = null;
  /** The frames of the run. They live outside React state. */
  private readonly frames: LiveValue<RecipeFrames<CafeShiftSample>>;

  constructor(props: WorkspaceProps) {
    super(props);
    this.engine = new CafeShiftSimulationEngine(props.recipe);
    this.frames = new LiveValue(recipeFrames(this.resetRun()));
    this.state = {
      ...recipeWorkspaceView(),
      config: this.engine.config,
      status: "review",
      outcome: null,
      completedRuns: [],
      notice: "",
      mujoco: { kind: "loading" },
    };
  }

  componentDidMount(): void {
    this.runMuJoCo(this.engine.config);
  }

  componentWillUnmount(): void {
    this.stopTimer();
    this.mujocoAbort?.abort();
  }

  private runMuJoCo(config: CafeShiftRecipeConfig): void {
    this.mujocoAbort?.abort();
    const abort = new AbortController();
    this.mujocoAbort = abort;
    this.setState({ mujoco: { kind: "loading" } });
    void executeRecipeMuJoCo(
      "cafe-shift",
      cafeShiftMuJoCoStages(config),
      abort.signal,
    ).then(
      (proof) => {
        if (!abort.signal.aborted) {
          this.setState({ mujoco: { kind: "ready", proof } });
        }
      },
      (error: unknown) => {
        if (!abort.signal.aborted) {
          this.setState({
            mujoco: {
              kind: "error",
              message: error instanceof Error ? error.message : String(error),
            },
          });
        }
      },
    );
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private startOrResume(): void {
    const status = this.state.status;
    if (status !== "review" && status !== "paused") return;
    this.play();
  }

  private play(): void {
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, { kind: "start" }),
      notice: "",
    }));
    this.stopTimer();
    this.timer = window.setInterval(() => {
      this.advance(4);
    }, 50);
  }

  private pause(): void {
    this.stopTimer();
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, { kind: "pause" }),
    }));
  }

  /** Run again: a new run of the shift, from its prepared state. */
  private restart(): void {
    this.stopTimer();
    this.frames.set(recipeFrames(this.resetRun()));
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, { kind: "reset" }),
      outcome: null,
    }));
    this.play();
  }

  private advance(steps: number): void {
    const batch: CafeShiftSample[] = [];
    let latest = this.frames.get().sample;
    for (let i = 0; i < steps; i++) {
      latest = this.stepRun();
      batch.push(latest);
      if (this.engine.outcome !== null) break;
    }
    this.frames.set({ sample: latest, samples: batch, history: [latest] });
    const outcome = this.engine.outcome;
    if (outcome !== null) {
      this.stopTimer();
      this.setState((prev) => ({
        status: stepRecipeRun(prev.status, {
          kind: "outcome",
          completed: outcome.kind === "completed",
        }),
        outcome,
        completedRuns: withCompletedRun(prev.completedRuns, outcome),
      }));
    }
  }

  private completeImmediately(): void {
    this.stopTimer();
    let latest = this.frames.get().sample;
    if (this.engine.outcome !== null) {
      latest = this.resetRun();
    }
    let guard = 0;
    while (this.engine.outcome === null && guard < 3000) {
      latest = this.stepRun();
      guard += 1;
    }
    const outcome = this.engine.outcome;
    this.frames.set(recipeFrames(latest));
    this.setState((prev) => {
      // A complete run is a new run that plays to its end at once.
      const fresh = stepRecipeRun(prev.status, { kind: "reset" });
      return {
        status:
          outcome === null
            ? fresh
            : stepRecipeRun(fresh, {
                kind: "outcome",
                completed: outcome.kind === "completed",
              }),
        outcome,
        completedRuns: withCompletedRun(prev.completedRuns, outcome),
      };
    });
  }

  private resetRun(): CafeShiftSample {
    this.runS = 0;
    return this.engine.reset();
  }

  private stepRun(): CafeShiftSample {
    if (this.animation.kind !== "warped") return this.engine.step(0.05);
    return this.seekRun(
      steppedRun(
        this.runS,
        0.05,
        runEnd(this.animation, this.engine.totalDurationS),
      ),
    );
  }

  private seekRun(targetS: number): CafeShiftSample {
    if (this.animation.kind !== "warped") return this.engine.seek(targetS);
    this.runS = targetS;
    return {
      ...this.engine.seek(modelTime(this.animation, targetS)),
      timeSeconds: targetS,
    };
  }

  /** A draft ran: the next start plays it, as far as this animation can. */
  private planned(build: AnimationPlanBuilder): void {
    this.stopTimer();
    this.animation = build(cafeShiftTimelineStages(this.engine.config));
    this.frames.set(recipeFrames(this.resetRun()));
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, { kind: "reset" }),
      outcome: null,
    }));
  }

  private scrubToTime(targetS: number): void {
    this.stopTimer();
    const sample = this.seekRun(targetS);
    this.frames.set(recipeFrames(sample));
    const outcome = this.engine.outcome;
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, {
        kind: "seek",
        rewinds: true,
        ended:
          outcome === null
            ? null
            : outcome.kind === "completed"
              ? "completed"
              : "blocked",
        atStart: targetS <= 0,
      }),
      outcome,
    }));
  }

  private applyScenario(next: CafeShiftRecipeConfig): void {
    this.stopTimer();
    this.animation = ORIGINAL_ANIMATION;
    this.engine = new CafeShiftSimulationEngine(next);
    this.frames.set(recipeFrames(this.resetRun()));
    // A new recipe always starts a new run.
    this.setState((prev) => ({
      config: this.engine.config,
      status: stepRecipeRun(prev.status, { kind: "reset" }),
      outcome: null,
      notice: MESSAGES[portalLanguage()].prepared(
        this.engine.config.appliance === "linea"
          ? "Linea Classic S"
          : "Eagle One",
        this.engine.config.financierLoads,
        this.engine.config.espressoOrders,
        this.engine.config.staffing,
      ),
    }));
    this.runMuJoCo(this.engine.config);
  }

  render(): React.ReactNode {
    const { config, status, outcome, completedRuns, notice, mujoco } =
      this.state;
    const { frames } = this;
    const messages = MESSAGES[portalLanguage()];
    const stages = warpedStages(
      namedStages(
        cafeShiftTimelineStages(config),
        stageNames(config.financierLoads * 8),
      ),
      this.animation,
    );
    const maxRecordedS = runEnd(this.animation, this.engine.totalDurationS);
    const clock = deriveLive(frames, (f) => ({
      timeS: f.sample.timeSeconds,
      reachedS: maxRecordedS,
    }));
    const machineTitle =
      config.appliance === "linea"
        ? "Linea Classic S"
        : "Victoria Arduino Eagle One";

    return (
      <RecipeWorkspaceLayout
        view={this.state}
        change={(view) => this.setState(view)}
        close={this.props.close}
        status={status}
        clock={clock}
        stages={stages}
        seek={this.scrubToTime.bind(this)}
        animation={this.animation}
        scene={<CafeShiftPhysicsView frames={frames} mujoco={mujoco} />}
        title={messages.title(
          config.financierLoads,
          config.espressoOrders,
          machineTitle,
        )}
        pills={
          <button type="button" onClick={this.completeImmediately.bind(this)}>
            {messages.completeShift}
          </button>
        }
        summary={
          outcome?.kind === "completed" ? (
            <>
              <strong>
                {messages.summaryEspresso(outcome.servedEspressoG.toFixed(1))}
              </strong>{" "}
              ·{" "}
              <strong>
                {messages.summaryPacked(outcome.packedFinanciers)}
              </strong>
              {messages.summaryRest(
                outcome.packedNetMassG.toFixed(1),
                outcome.crumbSampleMassG.toFixed(1),
                outcome.rejectedFinanciers,
                outcome.logicalClockS,
              )}
            </>
          ) : null
        }
        scenario={
          <CafeShiftScenarioForm
            recipe={config}
            notice={notice}
            apply={this.applyScenario.bind(this)}
          />
        }
        results={
          <>
            <h4>{messages.ledger}</h4>
            <dl>
              <dt>{messages.servedEspresso}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.servedLine(
                    sample.servedEspressoG.toFixed(1),
                    sample.servedOrders,
                    sample.espressoOrders,
                    machineTitle,
                  )
                }
              />
              <dt>{messages.grinder}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.groundLine(
                    cafeShiftGrinderLabel(sample.grinder),
                    sample.groundDoseG.toFixed(1),
                  )
                }
              />
              <dt>{messages.iceMaker}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.iceLine(
                    sample.iceBinStockKg.toFixed(2),
                    messages.iceMode[sample.iceMakerMode],
                    sample.iceMakerPowerW,
                  )
                }
              />
              <Live
                source={frames}
                select={(f) => f.sample.discardedEspressoG > 0}
              >
                {(discarded) =>
                  discarded && (
                    <>
                      <dt>{messages.extractionWaste}</dt>
                      <LiveText
                        as="dd"
                        source={frames}
                        text={({ sample }) =>
                          messages.discarded(
                            sample.discardedEspressoG.toFixed(1),
                          )
                        }
                      />
                    </>
                  )
                }
              </Live>
              <dt>{messages.packedFinanciers}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.packedLine(
                    sample.packedFinanciers,
                    sample.packedNetMassG.toFixed(1),
                  )
                }
              />
              <dt>{messages.crumbSample}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.crumbLine(
                    sample.crumbSamplePieces,
                    sample.crumbSampleMassG.toFixed(1),
                  )
                }
              />
              <dt>{messages.rejectedFinanciers}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.rejectedLine(
                    sample.rejectedFinanciers,
                    sample.rejectedMassG.toFixed(1),
                  )
                }
              />
              <dt>{messages.retainedBatter}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.retainedLine(sample.retainedBatterG.toFixed(1))
                }
              />
              <dt>{messages.contention}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  messages.contentionLine(
                    sample.logicalClockS,
                    sample.workerContentionWaitS,
                  )
                }
              />
              <RecipeMuJoCoLedgerRows state={mujoco} />
            </dl>
            {completedRuns.length > 0 && (
              <section aria-label={messages.comparison}>
                <h4>{messages.completedRuns(completedRuns.length)}</h4>
                <ul>
                  {completedRuns.map((r, i) => (
                    <li key={i}>
                      {messages.runLine(
                        r.appliance === "linea" ? "Linea" : "Eagle One",
                        cafeShiftGrinderLabel(r.grinder),
                        r.financierLoads,
                        r.espressoOrders,
                        r.staffing === "two-workers",
                        r.servedEspressoG.toFixed(1),
                        r.packedFinanciers,
                        r.rejectedFinanciers,
                        r.logicalClockS,
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        }
        simulationMode="mujoco"
        graph={{
          kind: "cafe-shift",
          appliance: config.appliance,
          financierLoads: config.financierLoads,
          espressoOrders: config.espressoOrders,
        }}
        planned={this.planned.bind(this)}
        prepared={status === "review"}
        outcome={outcome?.kind ?? null}
        footer={{
          horizonS: maxRecordedS,
          control: (
            <RecipeRunControl
              status={status}
              start={this.startOrResume.bind(this)}
              pause={this.pause.bind(this)}
              restart={this.restart.bind(this)}
              pauseLabel={messages.pauseProduction}
            />
          ),
          actions: outcome?.kind === "completed" &&
            this.props.applyToSchedule !== undefined && (
              <button
                type="button"
                className="factory-primary"
                onClick={() => this.props.applyToSchedule?.(outcome)}
              >
                {messages.applyToSchedule}
              </button>
            ),
          clockNote: (
            <>
              {messages.clockBefore}
              <LiveText source={frames} text={logicalClock} />
              {messages.clockAfter}
            </>
          ),
        }}
      />
    );
  }
}

const APPLIANCE_ITEMS = [
  { value: "linea", label: "La Marzocco Linea Classic S" },
  { value: "eagle-one", label: "Victoria Arduino Eagle One" },
];

function CafeShiftScenarioForm(props: {
  readonly recipe: CafeShiftRecipeConfig;
  readonly notice: string;
  readonly apply: (next: CafeShiftRecipeConfig) => void;
}): React.ReactNode {
  const [appliance, setAppliance] = React.useState<CafeShiftAppliance>(
    props.recipe.appliance,
  );
  const [grinder, setGrinder] = React.useState<CafeShiftGrinder>(
    props.recipe.grinder ?? "miicoffee-df64-gen2",
  );
  const [financierLoads, setFinancierLoads] = React.useState<1 | 2 | 3>(
    props.recipe.financierLoads,
  );
  const [espressoOrders, setEspressoOrders] = React.useState<2 | 4>(
    props.recipe.espressoOrders,
  );
  const [staffing, setStaffing] = React.useState<CafeShiftStaffing>(
    props.recipe.staffing,
  );
  const [check, setCheck] = React.useState<CafeShiftCheck>(props.recipe.check);
  const messages = useMessages(MESSAGES);

  React.useEffect(() => {
    setAppliance(props.recipe.appliance);
    setGrinder(props.recipe.grinder ?? "miicoffee-df64-gen2");
    setFinancierLoads(props.recipe.financierLoads);
    setEspressoOrders(props.recipe.espressoOrders);
    setStaffing(props.recipe.staffing);
    setCheck(props.recipe.check);
  }, [props.recipe]);

  return (
    <RecipeScenarioForm
      label={messages.form}
      notice={props.notice}
      apply={() =>
        props.apply({
          appliance,
          grinder,
          financierLoads:
            check === "reject-second-load" && financierLoads < 2
              ? 2
              : financierLoads,
          espressoOrders,
          staffing,
          check,
        })
      }
    >
      <RecipeChoice
        label={messages.espressoMachine}
        triggerLabel={messages.espressoMachine}
        items={APPLIANCE_ITEMS}
        value={appliance}
        choose={(value) =>
          setAppliance(value === "eagle-one" ? "eagle-one" : "linea")
        }
      />
      <RecipeChoice
        label={messages.grinder}
        triggerLabel={messages.grinder}
        items={messages.grinderItems}
        value={grinder}
        choose={(value) =>
          setGrinder(
            value === "option-o-lagom-casa" ||
              value === "timemore-bricks-01s" ||
              value === "fellow-opus-2"
              ? value
              : "miicoffee-df64-gen2",
          )
        }
      />
      <RecipeChoice
        label={messages.financierLoads}
        triggerLabel={messages.financierLoads}
        items={messages.loadItems}
        value={String(financierLoads)}
        choose={(value) => {
          const v = Number(value);
          setFinancierLoads(v === 3 ? 3 : v === 2 ? 2 : 1);
        }}
      />
      <RecipeChoice
        label={messages.espressoOrders}
        triggerLabel={messages.espressoOrders}
        items={messages.orderItems}
        value={String(espressoOrders)}
        choose={(value) => setEspressoOrders(value === "4" ? 4 : 2)}
      />
      <RecipeChoice
        label={messages.staffing}
        triggerLabel={messages.staffing}
        items={messages.staffingItems}
        value={staffing}
        choose={(value) =>
          setStaffing(
            value === "single-worker" ? "single-worker" : "two-workers",
          )
        }
      />
      <RecipeChoice
        label={messages.check}
        triggerLabel={messages.checkTrigger}
        items={messages.checkItems}
        value={check}
        choose={(value) => {
          const nextCheck: CafeShiftCheck =
            value === "reject-second-load" || value === "interrupted-extraction"
              ? value
              : "none";
          setCheck(nextCheck);
          if (nextCheck === "reject-second-load" && financierLoads < 2) {
            setFinancierLoads(2);
          }
        }}
      />
    </RecipeScenarioForm>
  );
}

function logicalClock({ sample }: RecipeFrames<CafeShiftSample>): string {
  return String(sample.logicalClockS);
}
