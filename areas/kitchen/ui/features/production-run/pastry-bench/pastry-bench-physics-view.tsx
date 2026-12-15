import React from "react";
import {
  KITCHEN_SURFACE,
  PASTRY_BENCH_VIEW_COMMANDS,
  type PortalPageViewV1,
  type SurfacePageCommandV1,
} from "@kiji-kinetics/control-api";
import { isPieType } from "@kiji-kinetics/production-simulation/recipes/bakery/pie-products";
import { errorMessage } from "@kiji-kinetics/std";
import {
  registerSurfaceView,
  type SurfaceCommandOutcome,
} from "@kiji-kinetics/ui/features/surface-observation";
import { RunIcon } from "../recipe-workflow";
import {
  executePastryBenchRecipeInWorker,
  samplePastryBenchRunAtTime,
  type PastryBenchCompletedRun,
  type PastryBenchFrame,
  type PastryBenchStage,
} from "./pastry-bench-model";
import type {
  PastryBenchFaultCheck,
  PastryBenchRecipeConfig,
} from "./pastry-bench-recipe";
import {
  PastryBenchScene,
  type PastryBenchCameraPreset,
} from "./pastry-bench-scene";
import "../oven-workspace.css";
import "./pastry-bench.css";
import type { RecipeClock } from "../recipe-workflow";
import { Live, LiveText } from "../shared/live";
import {
  deriveLive,
  LiveValue,
  sameItems,
  type LiveSource,
} from "../shared/live-value";
import { RecipeChoice, RecipeScenarioForm } from "../shared/recipe-form";
import { stepRecipeRun, type RecipeRunStatus } from "../shared/recipe-run";
import { RecipeCameraBar, StationCard } from "../shared/recipe-station";
import {
  recipeWorkspaceView,
  RecipeWorkspaceLayout,
  type RecipeWorkspaceView,
} from "../shared/recipe-workspace";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_MESSAGES } from "../recipe-messages";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { namedStages, type StageNames } from "../stage-names";
import { PASTRY_BENCH_WORDS, pastryBenchItems } from "./pastry-bench-words";

/** The pastry frame at the playback cursor. */
type PastryLive = Readonly<{ frame: PastryBenchFrame }>;

type ViewProps = Readonly<{
  /** Null until the run arrives from the worker. */
  frames: LiveSource<PastryLive> | null;
  stages: readonly PastryBenchStage[];
  loading: boolean;
  faultHandled: boolean;
  camera: PastryBenchCameraPreset;
  onSelectCamera(camera: PastryBenchCameraPreset): void;
}>;

type ViewState = Readonly<{
  error: string | null;
  wireframe: boolean;
}>;

const MESSAGES = defineMessages({
  en: {
    cameras: {
      doughBlock: "3D dough block",
      tinCavity: "12 cm tin cavity",
      roller: "Rolling pin",
      overhead: "Overhead sheet",
      oven: "Maruzen oven",
    },
    unavailable: "The pastry bench visual is unavailable.",
    label: "Accepted pastry bench deformable state",
    mesh: "FEM mesh",
    rejected:
      "Unfloured marble bench: high roller shear rejects shortcrust sheeting before the 14 mm cavity gate. Dusting 14 g T55 flour before recovery.",
    recovered:
      "Unfloured bench fault verified and recovered: 14 g T55 flour restored shortcrust sheeting, puff-lid crimp seal, and Maruzen oven bake.",
    stages: "Pastry bench stages",
    solving: {
      before: "Running MuJoCo 4.0.0 ",
      after: " & Maruzen MBCO-4ME solver in browser worker…",
    },
    activeStage: "Active stage",
    doughBlock: "3D dough block",
    doughText: (heightMm: string, spanMm: string) =>
      `${heightMm} mm height · ${spanMm} mm span`,
    drape: "Cavity drape",
    drapeText: (drapeMm: string) => `${drapeMm} mm / 28.0 mm tin depth`,
    rimSeal: "Rim seal",
    sealText: (coverage: string, forceN: string) =>
      `${coverage}% coverage · ${forceN} N crimp`,
    ovenText: (chamberC: string, browning: string, puffMm: string) =>
      `${chamberC} °C · ${browning}% Maillard · +${puffMm} mm puff`,
    marble: "Marble & batch",
    marbleText: (
      benchC: string,
      floured: boolean,
      doughG: string,
      doughC: string,
    ) =>
      `${benchC} °C slab (${floured ? "floured" : "unfloured"}) · ${doughG} g @ ${doughC} °C`,
    flexTriangles: (vertices: number, triangles: number) =>
      `${vertices} vertices · ${triangles} elastic2d triangles`,
    rigid: "Rigid bodies",
    noteTail:
      " deformable butter shortcrust & puff-pastry lid over a 12 cm fluted tin into the Maruzen MBCO-4ME convection oven.",
    executing: "Executing MuJoCo 4.0.0 deformable flexcomp solver…",
    verified: (samples: number, bundle: string) =>
      `Verified ${samples} MuJoCo 4.0.0 flexcomp samples (bundle ${bundle}…).`,
    solvingButton: "Solving flexcomp…",
    pauseReplay: "Pause replay",
    startReplay: "Start replay",
    title: "Pie Pastry Bench · ",
    titleFallback: "Deformable Shortcrust & Puff Lid",
    summary: {
      drape: " shortcrust drape · ",
      seal: " crimp seal · ",
      puff: " Maruzen puff",
    },
    waiting: "Waiting for MuJoCo 4.0.0 solver output…",
    block: "3D shortcrust dough block (330 g · dim=3 tetrahedral flexcomp)",
    slabHeight: "Pressed slab height",
    fromMm: (valueMm: string, fromMm: string) =>
      `${valueMm} mm (from ${fromMm} mm)`,
    lateralSpan: "Poisson lateral span",
    solidTopology: "3D solid topology",
    boundaryTopology: (vertices: number, triangles: number) =>
      `${vertices} vertices · ${triangles} boundary triangles`,
    lining: "Shortcrust tin lining (330 g · 3 × 110 g shells)",
    finalDrape: "Final cavity drape",
    sheetGauge: "Rolled sheet gauge",
    rimContact: "Rim contact coverage",
    rollerWork: "Roller mechanical work",
    lid: "Puff-pastry lid crimp (240 g · 3 × 80 g lids)",
    lidDrape: "Lid drape depth",
    crimpForce: "Fluted crimp force",
    steamLock: "Steam-lock seal coverage",
    meshTopology: "Flexcomp mesh topology",
    meshTriangles: (vertices: number, triangles: number) =>
      `${vertices} vertices · ${triangles} triangles`,
    bake: "Maruzen MBCO-4ME convection bake (200 °C · middle rack)",
    peakChamber: "Peak convection chamber",
    domeLift: "Puff-lamination dome lift",
    eggWash: "Maillard egg-wash crust",
    steamEvaporation: "Steam evaporation",
    steamText: (steamG: string, heaterKJ: string) =>
      `${steamG} g (${heaterKJ} kJ heater)`,
    fault: "Injected unfloured fault & recovery",
    unflouredDrape: "Unfloured attempt drape",
    rejectedDrape: (drapeMm: string) =>
      `${drapeMm} mm (rejected by 14 mm gate)`,
    flouredDrape: "Recovered floured drape",
    passedDrape: (drapeMm: string) => `${drapeMm} mm (passed)`,
    runFlexcomp: "Run MuJoCo 4.0.0 flexcomp",
    thickness: "Shortcrust target thickness",
    crimpLabel: "Puff-pastry rim crimp force",
  },
  ja: {
    cameras: {
      doughBlock: "3D の生地の塊",
      tinCavity: "12 cm の型のくぼみ",
      roller: "めん棒",
      overhead: "生地を真上から",
      oven: "Maruzen オーブン",
    },
    unavailable: "パイの作業台を表示できません。",
    label: "パイの作業台の変形の確定状態",
    mesh: "FEM メッシュ",
    rejected:
      "打ち粉のない大理石の台: めん棒のせん断が強く、14 mm の型のゲートの前でショートクラストをのばせません。復旧の前に T55 粉 14 g を振ります。",
    recovered:
      "打ち粉なしの障害を確認して復旧しました: T55 粉 14 g でショートクラストのばし、パイ生地のふたの圧着、Maruzen オーブンでの焼成が戻りました。",
    stages: "パイの作業台の工程",
    solving: {
      before: "ブラウザのワーカーで MuJoCo 4.0.0 ",
      after: " と Maruzen MBCO-4ME のソルバーを実行しています…",
    },
    activeStage: "現在の工程",
    doughBlock: "3D の生地の塊",
    doughText: (heightMm, spanMm) => `高さ ${heightMm} mm · 幅 ${spanMm} mm`,
    drape: "型への垂れ",
    drapeText: (drapeMm) => `${drapeMm} mm / 型の深さ 28.0 mm`,
    rimSeal: "縁の圧着",
    sealText: (coverage, forceN) =>
      `覆った割合 ${coverage}% · ${forceN} N で圧着`,
    ovenText: (chamberC, browning, puffMm) =>
      `${chamberC} °C · 焼き色 ${browning}% · 膨らみ +${puffMm} mm`,
    marble: "大理石の台とバッチ",
    marbleText: (benchC, floured, doughG, doughC) =>
      `台 ${benchC} °C（${floured ? "打ち粉あり" : "打ち粉なし"}）· ${doughG} g · ${doughC} °C`,
    flexTriangles: (vertices, triangles) =>
      `頂点 ${vertices} · elastic2d の三角形 ${triangles}`,
    rigid: "剛体",
    noteTail:
      " で、バターのショートクラストとパイ生地のふたを 12 cm の菊型に合わせて変形させ、Maruzen MBCO-4ME コンベクションオーブンに入れます。",
    executing: "MuJoCo 4.0.0 の変形 flexcomp ソルバーを実行しています…",
    verified: (samples, bundle) =>
      `MuJoCo 4.0.0 flexcomp のサンプル ${samples}件を確認しました（バンドル ${bundle}…）。`,
    solvingButton: "flexcomp を計算中…",
    pauseReplay: "再生を一時停止",
    startReplay: "再生を開始",
    title: "パイの作業台 · ",
    titleFallback: "変形するショートクラストとパイ生地のふた",
    summary: {
      drape: " ショートクラストの垂れ · ",
      seal: " 縁の圧着 · ",
      puff: " Maruzen での膨らみ",
    },
    waiting: "MuJoCo 4.0.0 のソルバーの結果を待っています…",
    block: "3D のショートクラストの生地の塊（330 g · dim=3 の四面体 flexcomp）",
    slabHeight: "押した生地の高さ",
    fromMm: (valueMm, fromMm) => `${valueMm} mm（元は ${fromMm} mm）`,
    lateralSpan: "ポアソン効果による横の幅",
    solidTopology: "3D の立体の構成",
    boundaryTopology: (vertices, triangles) =>
      `頂点 ${vertices} · 境界の三角形 ${triangles}`,
    lining: "ショートクラストを型に敷く（330 g · 3 × 110 g）",
    finalDrape: "最後の型への垂れ",
    sheetGauge: "のばした生地の厚さ",
    rimContact: "縁に触れた割合",
    rollerWork: "めん棒の機械的な仕事",
    lid: "パイ生地のふたの圧着（240 g · 3 × 80 g）",
    lidDrape: "ふたの垂れの深さ",
    crimpForce: "菊型の圧着の力",
    steamLock: "蒸気を閉じ込める圧着の割合",
    meshTopology: "flexcomp のメッシュの構成",
    meshTriangles: (vertices, triangles) =>
      `頂点 ${vertices} · 三角形 ${triangles}`,
    bake: "Maruzen MBCO-4ME のコンベクション焼成（200 °C · 中段）",
    peakChamber: "庫内の最高温度",
    domeLift: "パイ生地の層の膨らみ",
    eggWash: "卵を塗った表面の焼き色",
    steamEvaporation: "蒸気の蒸発",
    steamText: (steamG, heaterKJ) => `${steamG} g（ヒーター ${heaterKJ} kJ）`,
    fault: "打ち粉なしの障害の注入と復旧",
    unflouredDrape: "打ち粉なしの試みの垂れ",
    rejectedDrape: (drapeMm) => `${drapeMm} mm（14 mm のゲートで不合格）`,
    flouredDrape: "打ち粉をして復旧した垂れ",
    passedDrape: (drapeMm) => `${drapeMm} mm（合格）`,
    runFlexcomp: "MuJoCo 4.0.0 flexcomp を実行",
    thickness: "ショートクラストの目標の厚さ",
    crimpLabel: "パイ生地の縁を圧着する力",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The Japanese names of the stages, by stage id; the fault run names two apart. */
const STAGE_NAMES: StageNames = {
  "press-dough": "3D の生地の塊を押して折る",
  "sheet-shortcrust": "ショートクラスト 330 g をのばして型に敷く",
  "fill-shells": "冷たい煮込みのフィリングを入れる",
  "drape-puff-lid": "パイ生地のふた 240 g をかぶせて圧着",
  "bake-oven": "Maruzen MBCO-4ME オーブンで焼成",
};
const FAULT_STAGE_NAMES: StageNames = {
  ...STAGE_NAMES,
  "flour-bench": "打ち粉なしの試み（張り付く障害）",
  "sheet-shortcrust": "打ち粉をしてショートクラストを復旧",
  "drape-puff-lid": "パイ生地のふたをかぶせて圧着",
};
const STAGE_TARGETS: StageNames = {
  "press-dough": "31.6 → 22 mm の生地",
  "flour-bench": "14 mm 未満で不合格",
  "fill-shells": "1台 260 g",
  "bake-oven": "200 °C · 黄金色に膨らむ",
};

/**
 * The stages of a pastry run in the Portal's language. A run with the
 * unfloured fault names its sheet and lid stages apart.
 */
function pastryStages(
  stages: readonly PastryBenchStage[],
  faulted: boolean,
): readonly PastryBenchStage[] {
  if (portalLanguage() === "en") return stages;
  return namedStages(stages, faulted ? FAULT_STAGE_NAMES : STAGE_NAMES).map(
    (stage) => ({
      ...stage,
      target:
        STAGE_TARGETS[stage.id] ??
        stage.target.replace(/^(\d+) N crimp$/u, "$1 N で圧着"),
    }),
  );
}

/** The name of the stage at a frame, in the Portal's language. */
function frameStageName(frame: PastryBenchFrame, faulted: boolean): string {
  if (portalLanguage() === "en") return frame.stageLabel;
  return (
    (faulted ? FAULT_STAGE_NAMES : STAGE_NAMES)[frame.stageId] ??
    frame.stageLabel
  );
}

function cameras(
  m: Messages,
  benchView: string,
): readonly (readonly [PastryBenchCameraPreset, string])[] {
  return [
    ["bench", benchView],
    ["dough-block", m.cameras.doughBlock],
    ["tin-cavity", m.cameras.tinCavity],
    ["roller", m.cameras.roller],
    ["overhead", m.cameras.overhead],
    ["oven", m.cameras.oven],
  ];
}

/** Interactive Three.js MuJoCo 4.0.0 deformable pastry bench & Maruzen oven view. */
class PastryBenchPhysicsView extends React.Component<ViewProps, ViewState> {
  state: ViewState = {
    error: null,
    wireframe: true,
  };
  private readonly element = React.createRef<HTMLDivElement>();
  private readonly station = React.createRef<HTMLElement>();
  private visual: PastryBenchScene | null = null;
  private unsubscribe: (() => void) | null = null;

  componentDidMount(): void {
    const element = this.element.current;
    if (element === null) return;
    this.visual = new PastryBenchScene(element);
    this.visual.setCameraPreset(this.props.camera);
    this.subscribe();
    void this.load(this.visual);
  }

  private async load(visual: PastryBenchScene): Promise<void> {
    try {
      await visual.load();
      this.subscribe();
    } catch (error) {
      if (this.visual === visual) {
        this.setState({
          error: errorMessage(error, MESSAGES[portalLanguage()].unavailable),
        });
      }
    }
  }

  componentDidUpdate(prevProps: ViewProps): void {
    if (prevProps.camera !== this.props.camera) {
      this.visual?.setCameraPreset(this.props.camera);
    }
    if (prevProps.frames !== this.props.frames) this.subscribe();
  }

  /** The scene and the station attributes follow each frame outside React. */
  private subscribe(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.visual?.setWireframeVisible(this.state.wireframe);
    const frames = this.props.frames;
    if (frames === null) {
      this.showFrame(null);
      return;
    }
    this.unsubscribe = frames.subscribe(({ frame }) => this.showFrame(frame));
    this.showFrame(frames.get().frame);
  }

  private showFrame(frame: PastryBenchFrame | null): void {
    const station = this.station.current;
    if (station !== null)
      for (const [name, value] of Object.entries(stationAttributes(frame)))
        if (station.getAttribute(name) !== value)
          station.setAttribute(name, value);
    if (frame !== null) this.visual?.setFrame(frame);
  }

  private selectCamera(camera: PastryBenchCameraPreset): void {
    this.props.onSelectCamera(camera);
    this.visual?.setCameraPreset(camera);
  }

  private toggleWireframe(): void {
    const wireframe = !this.state.wireframe;
    this.setState({ wireframe });
    this.visual?.setWireframeVisible(wireframe);
  }

  componentWillUnmount(): void {
    this.unsubscribe?.();
    this.visual?.dispose();
    this.visual = null;
  }

  render(): React.ReactNode {
    const { frames, loading, faultHandled, camera } = this.props;
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    const stages = pastryStages(this.props.stages, faultHandled);
    return (
      <section
        ref={this.station}
        aria-label={m.label}
        className="pastry-bench-station"
      >
        <div className="pastry-bench-canvas" ref={this.element} />
        <RecipeCameraBar
          className="pastry-bench-camera-bar"
          label={RECIPE_MESSAGES[portalLanguage()].station.cameraView}
          camera={camera}
          cameras={cameras(m, words.benchView)}
          select={this.selectCamera.bind(this)}
          target={(preset) => `pastry-bench:camera:${preset}`}
        >
          <button
            type="button"
            aria-pressed={this.state.wireframe}
            onClick={this.toggleWireframe.bind(this)}
          >
            {m.mesh}
          </button>
        </RecipeCameraBar>
        {this.state.error !== null && <p role="status">{this.state.error}</p>}
        <StationCard>
          <div className="pastry-bench-status">
            {frames === null ? null : (
              <Live source={frames} select={({ frame }) => frame.phase}>
                {(phase) => (
                  <>
                    {(phase === "rejected-unfloured" || faultHandled) && (
                      <p
                        role="alert"
                        data-pastry-fault="pastry-bench-unfloured"
                      >
                        {phase === "rejected-unfloured"
                          ? m.rejected
                          : m.recovered}
                      </p>
                    )}
                  </>
                )}
              </Live>
            )}
            <Live
              source={frames ?? NO_FRAME}
              select={(live) => stages.map(stagePillState.bind(null, live))}
              equal={sameItems}
            >
              {(states) => (
                <div className="pastry-bench-steps" aria-label={m.stages}>
                  {stages.map((stage, index) => {
                    const state = states[index] ?? "pending";
                    return (
                      <div
                        key={stage.id}
                        className="pastry-bench-step-pill"
                        data-step-state={state}
                      >
                        <span>{stage.label}</span>
                        <strong>{stage.target}</strong>
                      </div>
                    );
                  })}
                </div>
              )}
            </Live>
            {loading || frames === null ? (
              <p role="status">
                {m.solving.before}
                <code>flexcomp</code>
                {m.solving.after}
              </p>
            ) : (
              <dl>
                <dt>{m.activeStage}</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={({ frame }) => frameStageName(frame, faultHandled)}
                />
                <dt>{m.doughBlock}</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={({ frame }) =>
                    m.doughText(
                      frame.doughBlockHeightMm.toFixed(1),
                      frame.doughBlockSpanMm.toFixed(1),
                    )
                  }
                />
                <dt>{m.drape}</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={({ frame }) =>
                    m.drapeText(frame.cavityDrapeMm.toFixed(2))
                  }
                />
                <dt>{m.rimSeal}</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={({ frame }) =>
                    m.sealText(
                      frame.sealCoveragePct.toFixed(1),
                      frame.rimCrimpForceN.toFixed(1),
                    )
                  }
                />
                <dt>Maruzen MBCO-4ME</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={({ frame }) =>
                    m.ovenText(
                      frame.ovenChamberC.toFixed(0),
                      (frame.crustBrowning * 100).toFixed(0),
                      frame.puffLiftMm.toFixed(1),
                    )
                  }
                />
                <dt>{m.marble}</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={({ frame }) =>
                    m.marbleText(
                      frame.benchC.toFixed(1),
                      frame.benchFloured,
                      frame.doughMassG.toFixed(0),
                      frame.doughTempC.toFixed(1),
                    )
                  }
                />
                <dt>MuJoCo 4.0.0 flex</dt>
                <LiveText
                  as="dd"
                  source={frames}
                  text={(live) => flexText(m, live)}
                />
              </dl>
            )}
          </div>
          <p className="pastry-bench-note">
            MuJoCo 4.0.0 <code>flexcomp</code> (
            <code>elastic2d=&quot;both&quot;</code>){m.noteTail}
          </p>
        </StationCard>
      </section>
    );
  }
}

function flexText(m: Messages, { frame }: PastryLive): string {
  const flexMesh = frame.flexMesh;
  const doughBlockMesh = frame.doughBlockMesh;
  const triangleCount =
    flexMesh !== null ? Math.floor(flexMesh.faces.length / 3) : 0;
  const doughBlockTriangleCount =
    doughBlockMesh !== null ? Math.floor(doughBlockMesh.faces.length / 3) : 0;
  return flexMesh !== null && doughBlockMesh !== null
    ? `3D ${doughBlockMesh.vertexCount}v/${doughBlockTriangleCount}t + 2D ${flexMesh.vertexCount}v/${triangleCount}t`
    : flexMesh !== null
      ? m.flexTriangles(flexMesh.vertexCount, triangleCount)
      : m.rigid;
}

const NO_FRAME: LiveSource<PastryLive | null> = {
  get: () => null,
  subscribe: () => () => undefined,
};

function stagePillState(
  live: PastryLive | null,
  stage: PastryBenchStage,
): "active" | "done" | "pending" {
  const frame = live?.frame;
  if (frame === undefined) return "pending";
  if (frame.timeS >= stage.startS && frame.timeS < stage.endS) return "active";
  return frame.timeS >= stage.endS ? "done" : "pending";
}

/** The station attributes that the journeys and the page view read. */
function stationAttributes(
  frame: PastryBenchFrame | null,
): Readonly<Record<string, string>> {
  const flexMesh = frame?.flexMesh ?? null;
  const doughBlockMesh = frame?.doughBlockMesh ?? null;
  return {
    "data-pastry-phase": frame?.phase ?? "loading",
    "data-pastry-vertices": String(flexMesh?.vertexCount ?? 0),
    "data-pastry-triangles": String(
      flexMesh !== null ? Math.floor(flexMesh.faces.length / 3) : 0,
    ),
    "data-pastry-dough-vertices": String(doughBlockMesh?.vertexCount ?? 0),
    "data-pastry-dough-triangles": String(
      doughBlockMesh !== null ? Math.floor(doughBlockMesh.faces.length / 3) : 0,
    ),
    "data-pastry-dough-height-mm":
      frame?.doughBlockHeightMm.toFixed(2) ?? "31.60",
    "data-pastry-dough-span-mm": frame?.doughBlockSpanMm.toFixed(2) ?? "73.60",
    "data-pastry-drape-mm": frame?.cavityDrapeMm.toFixed(2) ?? "0.00",
    "data-pastry-seal-pct": frame?.sealCoveragePct.toFixed(1) ?? "0.0",
    "data-pastry-oven-c": frame?.ovenChamberC.toFixed(1) ?? "22.0",
    "data-pastry-browning-pct": ((frame?.crustBrowning ?? 0) * 100).toFixed(1),
    "data-pastry-puff-lift-mm": frame?.puffLiftMm.toFixed(2) ?? "0.00",
  };
}

type WorkspaceProps = Readonly<{
  organisationId?: string;
  recipe: PastryBenchRecipeConfig;
  close(): void;
}>;

type WorkspaceState = RecipeWorkspaceView &
  Readonly<{
    recipe: PastryBenchRecipeConfig;
    camera: PastryBenchCameraPreset;
    status: RecipeRunStatus;
    /** The run of `recipe`. A new recipe always starts a new run. */
    run: PastryBenchCompletedRun | null;
    error: string | null;
    notice: string;
  }>;

export class PastryBenchWorkspace extends React.Component<
  WorkspaceProps,
  WorkspaceState
> {
  state: WorkspaceState = {
    ...recipeWorkspaceView(),
    recipe: this.props.recipe,
    camera: "bench",
    status: "loading",
    run: null,
    error: null,
    notice: "",
  };

  private rafId = 0;
  /** The playback cursor. It lives outside React state. */
  private readonly time = new LiveValue(0);
  private live: Readonly<{
    run: PastryBenchCompletedRun;
    frames: LiveSource<PastryLive>;
    clock: LiveSource<RecipeClock>;
  }> | null = null;
  private lastTickMs = 0;
  private runToken = 0;
  private unregisterSurfaceView: (() => void) | null = null;

  componentDidMount(): void {
    this.syncSurfaceViewRegistration();
    void this.executeRun(this.state.recipe, true);
  }

  componentDidUpdate(prevProps: WorkspaceProps): void {
    if (prevProps.organisationId !== this.props.organisationId) {
      this.syncSurfaceViewRegistration();
    }
  }

  componentWillUnmount(): void {
    this.runToken += 1;
    cancelAnimationFrame(this.rafId);
    this.unregisterSurfaceView?.();
    this.unregisterSurfaceView = null;
  }

  private syncSurfaceViewRegistration(): void {
    this.unregisterSurfaceView?.();
    this.unregisterSurfaceView = null;
    const organisationId = this.props.organisationId;
    if (organisationId === undefined) return;
    this.unregisterSurfaceView = registerSurfaceView({
      pageOrganisationId: () => organisationId,
      surfacePage: () => KITCHEN_SURFACE,
      capturePageView: () => this.capturePageView(),
      surfaceCommands: () => PASTRY_BENCH_VIEW_COMMANDS,
      runSurfaceCommand: (command) => this.runSurfaceCommand(command),
    });
  }

  private capturePageView(): PortalPageViewV1 {
    const { recipe, camera, status, run, error } = this.state;
    const sections: PortalPageViewV1["sections"] = [
      {
        title: "Pie pastry bench configuration",
        facts: [
          { label: "Pie variety", value: recipe.pieType },
          {
            label: "Shortcrust target thickness",
            value: `${recipe.targetThicknessMm.toFixed(1)} mm`,
          },
          { label: "Rim crimp force", value: `${recipe.crimpForceN} N` },
          { label: "Process check", value: recipe.faultCheck },
          { label: "Active camera view", value: camera },
          { label: "Execution status", value: status },
          ...(error === null ? [] : [{ label: "Error", value: error }]),
        ],
        table: null,
      },
    ];
    if (run !== null) {
      sections.push(
        {
          title: "MuJoCo 4.0.0 flexcomp deformable shell telemetry",
          facts: [
            {
              label: "3D dough block slab",
              value: `${run.doughBlockTelemetry.doughBlockHeightMm.toFixed(2)} mm height · ${run.doughBlockTelemetry.doughBlockSpanMm.toFixed(2)} mm span (${run.doughBlockTelemetry.doughBlockVertexCount} vertices · ${run.doughBlockTelemetry.doughBlockTriangleCount} boundary triangles)`,
            },
            {
              label: "Shortcrust cavity drape",
              value: `${run.shortcrustTelemetry.cavityDrapeMm.toFixed(2)} mm`,
            },
            {
              label: "Puff-lid cavity drape",
              value: `${run.puffLidTelemetry.cavityDrapeMm.toFixed(2)} mm`,
            },
            {
              label: "Rim crimp seal coverage",
              value: `${run.puffLidTelemetry.sealCoveragePct.toFixed(1)}%`,
            },
            {
              label: "Deformable mesh",
              value: `${run.shortcrustTelemetry.vertexCount} vertices · ${run.shortcrustTelemetry.triangleCount} triangles`,
            },
            ...(run.rejectedAttemptTelemetry === null
              ? []
              : [
                  {
                    label: "Rejected unfloured attempt drape",
                    value: `${run.rejectedAttemptTelemetry.cavityDrapeMm.toFixed(2)} mm`,
                  },
                ]),
          ],
          table: null,
        },
        {
          title: "Maruzen MBCO-4ME oven bake",
          facts: [
            {
              label: "Peak convection chamber",
              value: `${run.ovenTelemetry.peakChamberC.toFixed(1)} °C`,
            },
            {
              label: "Puff lamination lift",
              value: `+${run.ovenTelemetry.puffLiftMm.toFixed(2)} mm`,
            },
            {
              label: "Maillard crust browning",
              value: `${run.ovenTelemetry.finalBrowningPct.toFixed(1)}%`,
            },
            {
              label: "Moisture steam loss",
              value: `${run.ovenTelemetry.steamLossG.toFixed(1)} g`,
            },
            {
              label: "Batch heat exchange",
              value: `${run.ovenTelemetry.loadExchangeJ.toFixed(1)} J`,
            },
          ],
          table: null,
        },
      );
    }
    return {
      kind: "portal-page-view",
      schemaVersion: 1,
      page: KITCHEN_SURFACE,
      title: "Pie Pastry Bench",
      path: "/workflow-simulator",
      capturedAt: Date.now(),
      sections,
    };
  }

  private async runSurfaceCommand(
    command: SurfacePageCommandV1["command"],
  ): Promise<SurfaceCommandOutcome> {
    if (
      command.name !== "configure_pastry_bench" &&
      command.name !== "prepare_pastry_bench"
    ) {
      return {
        kind: "rejected",
        message: "The Pie Pastry Bench does not support that command.",
      };
    }
    if (command.name === "configure_pastry_bench") {
      const nextCamera = command.cameraPreset ?? this.state.camera;
      const recipeChanged =
        command.pieType !== undefined ||
        command.targetThicknessMm !== undefined ||
        command.crimpForceN !== undefined ||
        command.faultCheck !== undefined;
      if (!recipeChanged && this.state.run !== null) {
        await new Promise<void>((resolve) => {
          this.setState({ camera: nextCamera }, resolve);
        });
        return { kind: "done" };
      }
      if (command.cameraPreset !== undefined) {
        this.setState({ camera: nextCamera });
      }
      const current = this.state.recipe;
      return this.executeRun(
        {
          pieType: command.pieType ?? current.pieType,
          targetThicknessMm:
            command.targetThicknessMm ?? current.targetThicknessMm,
          crimpForceN: command.crimpForceN ?? current.crimpForceN,
          faultCheck: command.faultCheck ?? current.faultCheck,
        },
        false,
      );
    }
    return this.executeRun(this.state.recipe, false);
  }

  private async executeRun(
    recipe: PastryBenchRecipeConfig,
    autoPlay: boolean,
  ): Promise<SurfaceCommandOutcome> {
    const token = ++this.runToken;
    cancelAnimationFrame(this.rafId);
    // The run of the last recipe goes: the page and the agent never read a
    // recipe with the run of another one.
    this.time.set(0);
    this.setState((prev) => ({
      recipe,
      run: null,
      status: stepRecipeRun(prev.status, { kind: "load" }),
      error: null,
      notice: MESSAGES[portalLanguage()].executing,
    }));
    try {
      const completed = await executePastryBenchRecipeInWorker(recipe);
      if (token !== this.runToken) {
        return {
          kind: "rejected",
          message: "A newer Pastry Bench run superseded this command.",
        };
      }
      this.time.set(autoPlay ? 0 : completed.totalDurationS);
      await new Promise<void>((resolve) => {
        this.setState(
          (prev) => ({
            run: completed,
            status: stepRecipeRun(prev.status, {
              kind: "loaded",
              play: autoPlay,
            }),
            notice: MESSAGES[portalLanguage()].verified(
              completed.frames.length,
              completed.executionBundleId.slice(0, 12),
            ),
          }),
          () => {
            if (autoPlay) this.startPlaybackLoop();
            resolve();
          },
        );
      });
      return { kind: "done" };
    } catch (error) {
      const message = errorMessage(error, "Pastry bench simulation failed.");
      if (token === this.runToken) {
        await new Promise<void>((resolve) => {
          this.setState(
            (prev) => ({
              status: stepRecipeRun(prev.status, { kind: "fail" }),
              error: message,
              notice: "",
            }),
            resolve,
          );
        });
      }
      return { kind: "rejected", message };
    }
  }

  private startPlaybackLoop(): void {
    cancelAnimationFrame(this.rafId);
    this.lastTickMs = performance.now();
    const tick = (nowMs: number) => {
      const { run, status } = this.state;
      const timeS = this.time.get();
      if (run === null || status !== "running") return;
      // Keep recorded playback at 1x wall-clock speed on low-FPS software WebGL
      // renderers while still capping huge jumps after tab suspension.
      const dtS = Math.min(2.0, Math.max(0, (nowMs - this.lastTickMs) / 1000));
      this.lastTickMs = nowMs;
      const nextTimeS = timeS + dtS;
      if (nextTimeS >= run.totalDurationS) {
        this.time.set(run.totalDurationS);
        this.setState((prev) => ({
          status: stepRecipeRun(prev.status, {
            kind: "outcome",
            completed: true,
          }),
        }));
        return;
      }
      this.time.set(nextTimeS);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private pausePlayback(): void {
    cancelAnimationFrame(this.rafId);
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, { kind: "pause" }),
    }));
  }

  private resumeOrRestart(): void {
    const { run } = this.state;
    const timeS = this.time.get();
    if (run === null) {
      void this.executeRun(this.state.recipe, true);
      return;
    }
    // At the end, Run again replays the same run from its start.
    const ended = timeS >= run.totalDurationS - 0.02;
    if (ended) this.time.set(0);
    this.setState(
      (prev) => ({
        status: stepRecipeRun(
          ended ? stepRecipeRun(prev.status, { kind: "reset" }) : prev.status,
          { kind: "start" },
        ),
      }),
      () => this.startPlaybackLoop(),
    );
  }

  private seekTo(targetS: number): void {
    const { run } = this.state;
    if (run === null) return;
    cancelAnimationFrame(this.rafId);
    const clamped = Math.max(0, Math.min(run.totalDurationS, targetS));
    this.time.set(clamped);
    this.setState((prev) => ({
      status: stepRecipeRun(prev.status, {
        kind: "seek",
        rewinds: true,
        ended: clamped >= run.totalDurationS ? "completed" : null,
        atStart: clamped <= 0,
      }),
    }));
  }

  private primaryControl(): React.ReactNode {
    const { status } = this.state;
    const m = MESSAGES[portalLanguage()];
    if (status === "loading") {
      return (
        <button type="button" className="factory-primary" disabled>
          {m.solvingButton}
        </button>
      );
    }
    if (status === "running") {
      return (
        <button
          type="button"
          className="factory-primary"
          onClick={this.pausePlayback.bind(this)}
        >
          <RunIcon action="pause" />
          {m.pauseReplay}
        </button>
      );
    }
    if (status === "completed") {
      return (
        <button
          type="button"
          className="factory-primary"
          onClick={this.resumeOrRestart.bind(this)}
        >
          <RunIcon action="again" />
          {RECIPE_MESSAGES[portalLanguage()].control.again}
        </button>
      );
    }
    return (
      <button
        type="button"
        className="factory-primary"
        onClick={this.resumeOrRestart.bind(this)}
      >
        <RunIcon action="start" />
        {m.startReplay}
      </button>
    );
  }

  /** One live frame source for each run, so the views keep their subscriptions. */
  private liveRun(run: PastryBenchCompletedRun | null) {
    if (run === null) return null;
    if (this.live?.run !== run) {
      const frames = deriveLive(this.time, (timeS) => ({
        frame: samplePastryBenchRunAtTime(run, timeS),
      }));
      const clock = deriveLive(this.time, (timeS) => ({
        timeS,
        reachedS: run.totalDurationS,
      }));
      this.live = { run, frames, clock };
    }
    return this.live;
  }

  private idleClock(maxS: number): LiveSource<RecipeClock> {
    return deriveLive(this.time, (timeS) => ({ timeS, reachedS: maxS }));
  }

  render(): React.ReactNode {
    const { recipe, camera, status, run, error, notice } = this.state;
    const m = MESSAGES[portalLanguage()];
    const faulted = run !== null && run.rejectedAttemptTelemetry !== null;
    const stages = pastryStages(run?.stages ?? [], faulted);
    const maxS = run?.totalDurationS ?? 8.8;
    const live = this.liveRun(run);
    const clock = live?.clock ?? this.idleClock(maxS);

    return (
      <RecipeWorkspaceLayout
        view={this.state}
        change={(view) => this.setState(view)}
        close={this.props.close}
        status={status}
        clock={clock}
        stages={stages}
        seek={this.seekTo.bind(this)}
        scene={
          <PastryBenchPhysicsView
            frames={live?.frames ?? null}
            stages={run?.stages ?? []}
            loading={status === "loading"}
            faultHandled={faulted}
            camera={camera}
            onSelectCamera={(nextCamera) =>
              this.setState({ camera: nextCamera })
            }
          />
        }
        title={
          <>
            {m.title}
            {run?.productTitle ?? m.titleFallback}
          </>
        }
        scenarioTarget="pastry-bench:controls"
        summary={
          run !== null && status === "completed" ? (
            <>
              <strong>
                {run.shortcrustTelemetry.cavityDrapeMm.toFixed(1)} mm
              </strong>
              {m.summary.drape}
              <strong>
                {run.puffLidTelemetry.sealCoveragePct.toFixed(0)}%
              </strong>
              {m.summary.seal}
              <strong>+{run.ovenTelemetry.puffLiftMm.toFixed(1)} mm</strong>
              {m.summary.puff}
            </>
          ) : null
        }
        summaryType="button"
        alert={
          error !== null && (
            <p role="alert" className="factory-summary">
              {error}
            </p>
          )
        }
        scenario={
          <PastryBenchScenarioForm
            recipe={recipe}
            notice={notice}
            apply={(next) => void this.executeRun(next, true)}
          />
        }
        results={
          run === null ? (
            <p>{m.waiting}</p>
          ) : (
            <>
              <h4>{m.block}</h4>
              <dl>
                <dt>{m.slabHeight}</dt>
                <dd>
                  {m.fromMm(
                    run.doughBlockTelemetry.doughBlockHeightMm.toFixed(2),
                    "31.60",
                  )}
                </dd>
                <dt>{m.lateralSpan}</dt>
                <dd>
                  {m.fromMm(
                    run.doughBlockTelemetry.doughBlockSpanMm.toFixed(2),
                    "73.60",
                  )}
                </dd>
                <dt>{m.solidTopology}</dt>
                <dd>
                  {m.boundaryTopology(
                    run.doughBlockTelemetry.doughBlockVertexCount,
                    run.doughBlockTelemetry.doughBlockTriangleCount,
                  )}
                </dd>
              </dl>
              <h4>{m.lining}</h4>
              <dl>
                <dt>{m.finalDrape}</dt>
                <dd>{run.shortcrustTelemetry.cavityDrapeMm.toFixed(2)} mm</dd>
                <dt>{m.sheetGauge}</dt>
                <dd>
                  {run.shortcrustTelemetry.sheetThicknessMm.toFixed(2)} mm
                </dd>
                <dt>{m.rimContact}</dt>
                <dd>{run.shortcrustTelemetry.sealCoveragePct.toFixed(1)}%</dd>
                <dt>{m.rollerWork}</dt>
                <dd>{run.shortcrustTelemetry.rollerWorkJoules.toFixed(2)} J</dd>
              </dl>
              <h4>{m.lid}</h4>
              <dl>
                <dt>{m.lidDrape}</dt>
                <dd>{run.puffLidTelemetry.cavityDrapeMm.toFixed(2)} mm</dd>
                <dt>{m.crimpForce}</dt>
                <dd>{run.puffLidTelemetry.rimCrimpForceN.toFixed(1)} N</dd>
                <dt>{m.steamLock}</dt>
                <dd>{run.puffLidTelemetry.sealCoveragePct.toFixed(1)}%</dd>
                <dt>{m.meshTopology}</dt>
                <dd>
                  {m.meshTriangles(
                    run.puffLidTelemetry.vertexCount,
                    run.puffLidTelemetry.triangleCount,
                  )}
                </dd>
              </dl>
              <h4>{m.bake}</h4>
              <dl>
                <dt>{m.peakChamber}</dt>
                <dd>{run.ovenTelemetry.peakChamberC.toFixed(1)} °C</dd>
                <dt>{m.domeLift}</dt>
                <dd>+{run.ovenTelemetry.puffLiftMm.toFixed(2)} mm</dd>
                <dt>{m.eggWash}</dt>
                <dd>{run.ovenTelemetry.finalBrowningPct.toFixed(1)}%</dd>
                <dt>{m.steamEvaporation}</dt>
                <dd>
                  {m.steamText(
                    run.ovenTelemetry.steamLossG.toFixed(1),
                    run.ovenTelemetry.heaterInputKJ.toFixed(0),
                  )}
                </dd>
              </dl>
              {run.rejectedAttemptTelemetry !== null && (
                <>
                  <h4>{m.fault}</h4>
                  <dl>
                    <dt>{m.unflouredDrape}</dt>
                    <dd>
                      {m.rejectedDrape(
                        run.rejectedAttemptTelemetry.cavityDrapeMm.toFixed(2),
                      )}
                    </dd>
                    <dt>{m.flouredDrape}</dt>
                    <dd>
                      {m.passedDrape(
                        run.shortcrustTelemetry.cavityDrapeMm.toFixed(2),
                      )}
                    </dd>
                  </dl>
                </>
              )}
            </>
          )
        }
        graph={{ kind: "savoury-pies", pie: recipe.pieType }}
        prepared={status === "review"}
        outcome={
          status === "failed"
            ? "failed"
            : status === "completed"
              ? "completed"
              : null
        }
        footer={{
          horizonS: Math.max(0.1, maxS),
          control: (
            <div data-surface-target="pastry-bench:prepare">
              {this.primaryControl()}
            </div>
          ),
        }}
      />
    );
  }
}

function PastryBenchScenarioForm(props: {
  readonly recipe: PastryBenchRecipeConfig;
  readonly notice: string;
  readonly apply: (next: PastryBenchRecipeConfig) => void;
}): React.ReactNode {
  const [pieType, setPieType] = React.useState(props.recipe.pieType);
  const [thickness, setThickness] = React.useState<2.5 | 3.0 | 3.5>(
    props.recipe.targetThicknessMm,
  );
  const [crimpForce, setCrimpForce] = React.useState<36 | 42 | 52>(
    props.recipe.crimpForceN,
  );
  const [faultCheck, setFaultCheck] = React.useState<PastryBenchFaultCheck>(
    props.recipe.faultCheck,
  );
  const m = useMessages(MESSAGES);
  const pastry = useMessages(PASTRY_BENCH_WORDS);
  const processCheck = useMessages(RECIPE_VIEW_WORDS).processCheck;
  const items = pastryBenchItems(pastry);

  return (
    <RecipeScenarioForm
      notice={props.notice}
      submit={m.runFlexcomp}
      apply={() =>
        props.apply({
          pieType,
          targetThicknessMm: thickness,
          crimpForceN: crimpForce,
          faultCheck,
        })
      }
    >
      <RecipeChoice
        label={pastry.pieType}
        items={items.pieTypes}
        value={pieType}
        choose={(v) => {
          if (isPieType(v)) {
            setPieType(v);
          }
        }}
      />
      <RecipeChoice
        label={m.thickness}
        items={items.thicknesses}
        value={thickness.toFixed(1)}
        choose={(v) => {
          if (v === "2.5") setThickness(2.5);
          else if (v === "3.5") setThickness(3.5);
          else if (v === "3.0") setThickness(3.0);
        }}
      />
      <RecipeChoice
        label={m.crimpLabel}
        items={items.crimpForces}
        value={String(crimpForce)}
        choose={(v) => {
          if (v === "36") setCrimpForce(36);
          else if (v === "52") setCrimpForce(52);
          else if (v === "42") setCrimpForce(42);
        }}
      />
      <RecipeChoice
        label={processCheck}
        items={items.faultChecks}
        value={faultCheck}
        choose={(v) => {
          if (v === "none" || v === "unfloured-bench") setFaultCheck(v);
        }}
      />
    </RecipeScenarioForm>
  );
}
