import { runJobActive } from "../production-run/run-job";
import { simulatorNotices } from "./simulator-notices";
import { Select } from "@kiji-kinetics/ui/select";
import type { SceneLife } from "../scene/scene-life";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import {
  SPANNER_ROBOT_ITEMS,
  isSpannerRobot,
  spannerRobotShortLabel,
  type SpannerLaunchRequest,
  type SpannerRobotModel,
  type SpannerRunMode,
  type SpannerScenario,
} from "../production-run/spanner-oven-cobot";
import type { ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import { BakeryAppearanceControl } from "@kiji-kinetics/ui/preferences/appearance-controls";
import { SegmentedControl } from "./docks/shared";
import { RobotComparison } from "./robot-comparison";
import type { EngineJobs } from "../production-run/engine-jobs";
import type {
  BakeryWorkspaceViewAction,
  BakeryRecordingCameraView,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { WorkspaceCameraView } from "./simulator-state";
import type { PhysicsFrame } from "./spatial/physics-inspection";
import { PhysicsSceneHost } from "./spatial/physics-scene-host";
import React from "react";
import { PlaybackToggle } from "./playback-toggle";
import {
  PlaybackScrubber,
  PlaybackTimeContext,
  PlaybackTimeText,
} from "./playback-cursor";
import { Live, LiveText } from "../production-run/shared/live";
import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import { MAX_RUN_FILE_BYTES } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  RotateCcw,
  StepForward,
  ChevronDown,
} from "lucide-react";
import type {
  PhysicsOutcome,
  PhysicsReplay as PhysicsReplayData,
  PhysicsRequest,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  recordingDuration as duration,
  recordingReplayStart,
  recordingReplayEnd,
  recordingSampleTime,
  recordingSampleTimeAt,
  recordingSpeeds,
  prepareRecordingNavigation,
  type RecordingDocument,
  type ReplayState,
  type RecordingSource,
  type RecordingReplayView,
} from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type {
  BrowserRunActions,
  RecordingReplayActions,
} from "./simulator-actions";
import { samplePhysics } from "./spatial/physics-model";
import {
  physicsDuration,
  physicsEvents,
  physicsLegAt,
  physicsOutcome,
  physicsTasks,
  type RecordedTransfer,
  type PhysicsReplayEvent,
} from "@kiji-kinetics/production-simulation/recipes/bakery/physics-playback";
import type { RecordedFitEvent } from "./spatial/floor-plan-geometry";
import type { WorkcellSelection } from "@kiji-kinetics/production-simulation/simulator/selection";
import type {
  BakeryWorkspaceAction,
  BakeryWorkspaceState,
  SimulatorState,
  SimulatorConnection,
} from "./simulator-state";
import {
  SAVED_RUN_MESSAGE,
  parseRehearsalFile,
} from "@kiji-kinetics/production-simulation/simulator/rehearsal-file";
import { readExample } from "./rehearsal-examples";
import "./physics-replay.css";
import { ProductionWorkspace } from "./production-workspace";
import type { FloorRecipes } from "./recipe-setup";
import type { CatalogSection } from "./workflow-catalog";
import type { ProductionSession } from "./production-session";
import type { PreparedRehearsalEdit } from "./rehearsal-edits";
import type { Variant } from "@kiji-kinetics/type-utils";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import { ActionMenu } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { changeView } from "@kiji-kinetics/ui/view-change";
import { SIMULATOR_WORDS } from "../shared/simulator-words";
import { PRODUCTION_TEXT } from "./production-messages";

const REPLAY_TEXT = defineMessages({
  en: {
    heading: "Robot rehearsal",
    intro: "Try a robot moving a tray. No real equipment is controlled.",
    sceneUnavailable:
      " 3D unavailable. Floor plan, playback and details remain usable.",
    panels: "Recording panels",
    setup: "Setup & files",
    camera: "3D camera",
    wholeBakery: "Show entire bakery",
    topView: "Top view",
    focusCell: "Focus robot cell",
    backToProduction: "Back to production",
    setupPanel: "Recording setup",
    setupMode: "Setup mode",
    examples: "Examples",
    compareFiles: "Compare & files",
    chooseExample: "Choose an example",
    emptyIntro:
      "Watch a recorded robot move, then rehearse it with bakers and trays.",
    multiBatch: "Multi-batch + robot",
    multiBatchNote:
      "Applied batches, shared oven and workers · Native evidence per tray",
    multiTray: "Multi-tray rehearsal",
    multiTrayNote:
      "Tray chains on the production scheduler · Browser MuJoCo · Shared robot cell",
    financierRobot: "Financier + robot",
    financierRobotNote:
      "One batch, one tray · Production scheduler · Browser MuJoCo",
    tableToRackNote: "Move a tray to storage · 29 sec",
    tableToOvenNote: "FANUC · Place a tray on shelf 3 · 36 sec",
    coldOvenCycle: "Cold oven cycle",
    coldOvenCycleNote: "FANUC · Load the oven and bring the tray back · 73 sec",
    rackCycleNote: "FANUC · Three continuous native operations · 101 sec",
    spannerRobot: "Spanner cobot (MBCO-4ME)",
    spannerRobotTrigger: "Spanner cobot",
    spannerOvenNote: (robot: string) =>
      `${robot} · Overhead spanner to Rail #2 · Browser MuJoCo`,
    spannerOvenCycle: "Spanner oven cycle (MBCO-4ME)",
    spannerOvenCycleNote: (robot: string) =>
      `${robot} · Load and retrieve on MBCO-4ME · Browser MuJoCo`,
    spannerRackCycle: "Spanner oven → table → rack (MBCO-4ME)",
    spannerRackCycleNote: (robot: string) =>
      `${robot} · Load, retrieve and rack on MBCO-4ME · Browser MuJoCo`,
    rehearse: "Rehearse this recording",
    rehearseNote:
      "Opens Multi-tray rehearsal with this recording as tray A and its result accepted. Clear its results there to run it again in browser MuJoCo.",
    preparingRehearsal: "Preparing rehearsal…",
    filesHeading: "Open or save a recording",
    filesNote: "Open a saved recording or loading handoff.",
    recordingFile: "Recording file (.json)",
    saveRecording: "Save recording only",
    player: "Robot playback",
    runningMuJoCo: "Running browser MuJoCo",
    emptyHeading: "See your robot in motion",
    emptyNote:
      "Choose Table to rack to get started. Then rehearse it with bakers, trays and the shared robot cell.",
    loadingScene: "Loading bakery and robot cell…",
    recordingTime: "Recording time",
    playbackControls: "Playback controls",
    playRecording: "Play recording",
    nextEvent: "Next event",
    playbackSpeed: "Playback speed",
    recordingPosition: "Recording position",
    recordedTransfers: "Recorded transfers",
    currentPhase: "Current phase: ",
    phaseResult: " s · Recorded phase result: ",
    seconds: (seconds: string) => `${seconds} seconds`,
    runningRackCycle: (robot: string) =>
      `Running ${robot} spanner oven → table → rack cycle in browser MuJoCo…`,
    runningOvenCycle: (robot: string) =>
      `Running ${robot} spanner oven cycle in browser MuJoCo…`,
    runningLoad: (robot: string, scenario: string) =>
      `Running ${robot} spanner oven load (${scenario}) in browser MuJoCo…`,
    runningPercent: (robot: string, percent: number) =>
      `Running ${robot} spanner oven in browser MuJoCo… ${percent}%`,
    spannerFinished: (robot: string) =>
      `${robot} spanner oven simulation finished. Watch its motion here, or rehearse it on the production scheduler.`,
    spannerFailed: "Unable to run the spanner oven simulation.",
    fileTooLarge: "Choose a file smaller than 16 MiB plus 64 KiB.",
    openingFile: "Opening file…",
    handoffOpened:
      "Loading recording opened from the native handoff. Keep the original handoff file to resume MuJoCo: Multi-tray rehearsal → Files accepts it for a tray's loading step.",
    recordingOpened:
      "Recording opened. Watch its motion here, or rehearse it on the production scheduler.",
    unreadable: "Unable to read this file.",
    tableToRackTask: "Table → rack",
    tableToOvenTask: "Table → oven shelf 3",
    spannerRackSequence: "Spanner oven (MBCO-4ME) → table → cooling rack",
    coldRackSequence: "Cold oven → table → cooling rack",
    spannerSequence: "Spanner oven (MBCO-4ME) load–unload cycle",
    coldSequence: "Cold oven load–unload cycle",
    outcome: {
      completed: "Completed",
      failed: "Failed",
      "execution-error": "Execution error",
    } satisfies Record<PhysicsOutcome["kind"], string>,
  },
  ja: {
    heading: "ロボットのリハーサル",
    intro: "ロボットが天板を運ぶ様子を試せます。実際の設備は動かしません。",
    sceneUnavailable:
      " 3D表示は利用できません。間取り図、再生、詳細は使えます。",
    panels: "記録のパネル",
    setup: "準備とファイル",
    camera: "3Dカメラ",
    wholeBakery: "ベーカリー全体を表示",
    topView: "真上",
    focusCell: "ロボットセルを表示",
    backToProduction: "製造に戻る",
    setupPanel: "記録の準備",
    setupMode: "準備の種類",
    examples: "例",
    compareFiles: "比較とファイル",
    chooseExample: "例を選ぶ",
    emptyIntro:
      "記録したロボットの動きを見てから、作業者と天板でリハーサルします。",
    multiBatch: "複数バッチ + ロボット",
    multiBatchNote:
      "適用済みのバッチ、共有のオーブンと作業者 · 天板ごとのネイティブ結果",
    multiTray: "複数天板のリハーサル",
    multiTrayNote:
      "製造スケジューラー上の天板の連鎖 · ブラウザーの MuJoCo · 共有ロボットセル",
    financierRobot: "フィナンシェ + ロボット",
    financierRobotNote:
      "1バッチ、1天板 · 製造スケジューラー · ブラウザーの MuJoCo",
    tableToRackNote: "天板を保管場所へ運ぶ · 29秒",
    tableToOvenNote: "FANUC · 天板を3段目に置く · 36秒",
    coldOvenCycle: "冷えたオーブンのサイクル",
    coldOvenCycleNote: "FANUC · オーブンに入れて天板を戻す · 73秒",
    rackCycleNote: "FANUC · 3つの連続したネイティブ操作 · 101秒",
    spannerRobot: "Spanner 協働ロボット (MBCO-4ME)",
    spannerRobotTrigger: "Spanner 協働ロボット",
    spannerOvenNote: (robot) =>
      `${robot} · 天井の Spanner からレール2へ · ブラウザーの MuJoCo`,
    spannerOvenCycle: "Spanner オーブンのサイクル (MBCO-4ME)",
    spannerOvenCycleNote: (robot) =>
      `${robot} · MBCO-4ME に入れて取り出す · ブラウザーの MuJoCo`,
    spannerRackCycle: "Spanner オーブン → 台 → ラック (MBCO-4ME)",
    spannerRackCycleNote: (robot) =>
      `${robot} · MBCO-4ME に入れ、取り出し、ラックに置く · ブラウザーの MuJoCo`,
    rehearse: "この記録をリハーサル",
    rehearseNote:
      "この記録を天板Aとし、結果を受け入れた状態で複数天板のリハーサルを開きます。ブラウザーの MuJoCo でもう一度実行するには、そこで結果を消去します。",
    preparingRehearsal: "リハーサルを準備中…",
    filesHeading: "記録を開く・保存する",
    filesNote: "保存した記録か、積み込みの引き継ぎファイルを開きます。",
    recordingFile: "記録ファイル (.json)",
    saveRecording: "記録だけを保存",
    player: "ロボットの再生",
    runningMuJoCo: "ブラウザーで MuJoCo を実行中",
    emptyHeading: "ロボットの動きを見る",
    emptyNote:
      "まず「台からラックへ」を選びます。次に、作業者、天板、共有ロボットセルでリハーサルします。",
    loadingScene: "ベーカリーとロボットセルを読み込み中…",
    recordingTime: "記録の時刻",
    playbackControls: "再生の操作",
    playRecording: "記録を再生",
    nextEvent: "次のイベント",
    playbackSpeed: "再生速度",
    recordingPosition: "記録の位置",
    recordedTransfers: "記録した搬送",
    currentPhase: "現在の段階: ",
    phaseResult: " s · 記録した段階の結果: ",
    seconds: (seconds) => `${seconds}秒`,
    runningRackCycle: (robot) =>
      `${robot} の Spanner オーブン → 台 → ラックのサイクルをブラウザーの MuJoCo で実行中…`,
    runningOvenCycle: (robot) =>
      `${robot} の Spanner オーブンのサイクルをブラウザーの MuJoCo で実行中…`,
    runningLoad: (robot, scenario) =>
      `${robot} の Spanner オーブンへの積み込み (${scenario}) をブラウザーの MuJoCo で実行中…`,
    runningPercent: (robot, percent) =>
      `${robot} の Spanner オーブンをブラウザーの MuJoCo で実行中… ${percent}%`,
    spannerFinished: (robot) =>
      `${robot} の Spanner オーブンのシミュレーションが終わりました。ここで動きを見るか、製造スケジューラーでリハーサルします。`,
    spannerFailed: "Spanner オーブンのシミュレーションを実行できません。",
    fileTooLarge: "16 MiB + 64 KiB より小さいファイルを選んでください。",
    openingFile: "ファイルを開いています…",
    handoffOpened:
      "ネイティブの引き継ぎから積み込みの記録を開きました。MuJoCo を再開するには、元の引き継ぎファイルを保管します。複数天板のリハーサル → ファイルで、天板の積み込みステップに使えます。",
    recordingOpened:
      "記録を開きました。ここで動きを見るか、製造スケジューラーでリハーサルします。",
    unreadable: "このファイルを読み込めません。",
    tableToRackTask: "台 → ラック",
    tableToOvenTask: "台 → オーブン3段目",
    spannerRackSequence: "Spanner オーブン (MBCO-4ME) → 台 → 冷却ラック",
    coldRackSequence: "冷えたオーブン → 台 → 冷却ラック",
    spannerSequence: "Spanner オーブン (MBCO-4ME) の出し入れサイクル",
    coldSequence: "冷えたオーブンの出し入れサイクル",
    outcome: {
      completed: "完了",
      failed: "失敗",
      "execution-error": "実行エラー",
    },
  },
});

function replayText(): (typeof REPLAY_TEXT)["en"] &
  Pick<
    (typeof PRODUCTION_TEXT)["en"],
    "tableToRack" | "tableToOven" | "spannerOven" | "rackCycle"
  > {
  const language = portalLanguage();
  return { ...PRODUCTION_TEXT[language], ...REPLAY_TEXT[language] };
}

type Progress =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "reading" }>
  | Readonly<{ kind: "rejected"; message: string }>;
type State = Readonly<{
  importing: Progress;
  rehearsing: Progress;
  scene: SceneLife;
  notice: string;
  setupOpen: boolean;
  setupTab: "examples" | "files";
  spannerRobot: SpannerRobotModel;
}>;
type Props = Readonly<{
  robotRunner: EngineJobs;
  workspace: BakeryWorkspaceState;
  cameraView: WorkspaceCameraView;
  controlView(action: BakeryWorkspaceViewAction): void;
  prepareRunOpen(id: string): Promise<void>;
  workspaceAction(action: BakeryWorkspaceAction): void;
  productionSettings: Settings;
  productionProcedure: CompiledProcedure | null;
  productionLayout: ScheduleSpatialLayout | null;
  connection: SimulatorConnection;
  view: RecordingReplayView;
  actions: RecordingReplayActions;
  browserNotice: string;
  browserJob: SimulatorState["browserJob"];
  browser: BrowserRunActions;
  /** The floor's link to the production workspace: its recipe, its results. */
  floor: FloorRecipes;
  initialCatalogSection?: CatalogSection | null;
  returnToCatalog?: () => void;
}>;
type Example = PhysicsRequest["bakeryTaskId"] | "oven-cycle" | "rack-cycle";

// The recording viewer: open an example or file, watch the recorded motion and
// rehearse it on the production scheduler. Production and rehearsal runs open
// in the production workspace. The scene, the clock, the scrubber and the
// recorded readouts follow the live playback time; React renders again only
// when the recorded phase changes, not on each frame.
export class PhysicsReplay extends React.Component<Props, State> {
  static contextType = PlaybackTimeContext;
  declare context: React.ContextType<typeof PlaybackTimeContext>;
  private unsubscribeTime: (() => void) | null = null;
  get doorInspectionAvailable(): boolean {
    return (
      this.props.workspace.kind === "rehearsal" &&
      this.props.view.open &&
      this.sceneHost.doorAvailable
    );
  }
  cameraAvailable(camera: BakeryRecordingCameraView["camera"]): boolean {
    return this.props.workspace.kind === "production"
      ? this.props.workspace.production.scene === "ready"
      : this.props.view.open && this.sceneHost.cameraAvailable(camera);
  }
  state: State = {
    importing: { kind: "idle" },
    rehearsing: { kind: "idle" },
    scene: "idle",
    notice: "",
    setupOpen: true,
    setupTab: "examples",
    spannerRobot: "fairino-fr10",
  };
  private readonly host = React.createRef<HTMLDivElement>();
  private readonly file = React.createRef<HTMLInputElement>();
  private readonly heading = React.createRef<HTMLHeadingElement>();
  private readonly setupToggle = React.createRef<HTMLButtonElement>();
  private readonly sceneHost = new PhysicsSceneHost({
    fallback: "floor-plan",
    camera: "reset",
    select: this.selectRecordingResource.bind(this),
    changed: this.sceneChanged.bind(this),
    inspectEvent: this.inspectRecordedFinding.bind(this),
    pause: this.pauseScene.bind(this),
    controlCamera: this.controlCamera.bind(this),
    controlDoorPreview: this.controlDoorPreview.bind(this),
  });
  private get scene() {
    return this.sceneHost.webgl;
  }
  private get floorPlan() {
    return this.sceneHost.fallback;
  }
  private importGeneration = 0;
  private mounted = false;
  private pendingFocusCell = false;

  componentDidMount(): void {
    this.mounted = true;
    this.unsubscribeTime = this.context.subscribe(this.drawTime.bind(this));
    if (this.props.view.open) {
      this.heading.current?.focus();
      void this.mountScene();
    }
  }

  componentDidUpdate(previous: Props): void {
    if (this.props.workspace.kind === "production") {
      // The production page replaces this view: its robot job ends.
      if (previous.workspace.kind !== "production")
        this.props.robotRunner.stop(this);
      this.disposeScene();
      return;
    }
    if (previous.workspace.kind === "production") void this.mountScene();
    const document = this.props.view.document;
    if (this.props.view.open && !previous.view.open) {
      this.heading.current?.focus();
      void this.mountScene();
    } else if (!this.props.view.open && previous.view.open) {
      this.replaceImport();
      this.disposeScene();
      this.setState({
        importing: { kind: "idle" },
        rehearsing: { kind: "idle" },
      });
    } else if (
      this.props.view.open &&
      document.kind === "ready" &&
      (previous.view.document.kind !== "ready" ||
        previous.view.document.recording !== document.recording)
    ) {
      void this.mountScene();
    }
    if (document.kind === "empty" && previous.view.document.kind !== "empty") {
      this.disposeScene();
      this.setState({ scene: "idle" });
    }
    this.updateScene();
    if (
      previous.cameraView.camera !== this.props.cameraView.camera ||
      previous.cameraView.cameraResetRevision !==
        this.props.cameraView.cameraResetRevision
    )
      this.applyCamera();
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this.unsubscribeTime?.();
    this.replaceImport();
    this.disposeScene();
    this.sceneHost.dispose();
  }

  /**
   * A new import, a closed view or an unmount replaces the import of this
   * view, and ends its robot job (Refactor 18, step 5A).
   */
  private replaceImport(): number {
    this.props.robotRunner.stop(this);
    return ++this.importGeneration;
  }

  private disposeScene(): void {
    this.sceneHost.clear();
  }

  private pauseScene(): void {
    this.props.actions.pause();
  }

  private sceneChanged(scene: State["scene"]): void {
    if (!this.mounted) return;
    const document = this.props.view.document;
    if (
      scene !== "ready" &&
      document.kind === "ready" &&
      document.doorPreviewDegrees !== null
    )
      this.controlDoorPreview(null);
    this.updateScene();
    this.setState({ scene });
    if (scene === "ready") {
      if (this.pendingFocusCell) {
        this.pendingFocusCell = false;
        this.sceneHost.setCamera("cell");
        this.controlCamera("cell");
      } else {
        this.applyCamera();
      }
    }
  }

  private async mountScene(): Promise<void> {
    const document = this.props.view.document;
    if (
      !this.props.view.open ||
      document.kind !== "ready" ||
      this.host.current === null
    )
      return;
    await this.sceneHost.load(this.host.current, document.recording);
  }

  private updateScene(): void {
    const document = this.props.view.document;
    this.drawTime();
    this.sceneHost.setSelection(
      document.kind === "ready" ? document.selection : null,
    );
    this.sceneHost.setDoorPreview(
      document.kind === "ready" ? document.doorPreviewDegrees : null,
    );
  }

  /** Moves the robot to the live playback time, with no React render. */
  private drawTime(): void {
    // The production workspace draws its own scene.
    if (this.props.workspace.kind === "production") return;
    const document = this.props.view.document;
    const frame: PhysicsFrame = {
      seconds:
        document.kind === "ready"
          ? recordingSampleTimeAt(document, this.context.get())
          : 0,
      workcell: { kind: "empty" },
      layout: null,
      trays: null,
    };
    this.scene?.update(frame);
    this.floorPlan?.update(frame);
  }

  private controlDoorPreview(degrees: number | null): void {
    this.props.controlView({ kind: "setDoorPreview", degrees });
  }

  private selectRecordingResource(selection: WorkcellSelection): void {
    const document = this.props.view.document;
    if (document.kind === "ready")
      this.navigateRecording(selection, this.context.get());
  }

  private navigateRecording(selection: WorkcellSelection, time: number): void {
    const document = this.props.view.document;
    if (document.kind !== "ready") return;
    const navigation = prepareRecordingNavigation(document, {
      selection,
      cursorSeconds: time,
      playback: "paused",
    });
    if (navigation !== null) this.props.actions.navigate(navigation);
  }

  private async importFile(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file === undefined || this.refusedDuringRun()) return;
    const text =
      file.size > MAX_RUN_FILE_BYTES
        ? Promise.reject(new Error(replayText().fileTooLarge))
        : file.text();
    await this.readFile(text);
  }

  private async loadExample(task: Example): Promise<void> {
    if (this.refusedDuringRun()) return;
    await this.readFile(readExample(task));
  }

  /** A file cannot open while the page's browser run holds it (Refactor 18, 5B). */
  private refusedDuringRun(): boolean {
    if (!runJobActive(this.props.browserJob)) return false;
    this.setState({ notice: simulatorNotices().fileDuringRun });
    return true;
  }

  private chooseSpannerRobot(value: string | null): void {
    if (isSpannerRobot(value)) this.setState({ spannerRobot: value });
  }

  /** Runs the oven and cobot rehearsal in the recording viewer. */
  launchSpanner(launch: SpannerLaunchRequest): void {
    this.setState({
      spannerRobot: launch.robot,
      setupOpen: true,
      setupTab: "examples",
    });
    this.closeProduction();
    void this.runSpanner(launch.mode, launch.robot, launch.scenario, true);
  }

  private async runSpanner(
    mode: SpannerRunMode,
    robot: SpannerRobotModel = this.state.spannerRobot,
    scenario: SpannerScenario = "nominal",
    fromCatalog = false,
  ): Promise<void> {
    if (this.props.robotRunner.running) return;
    this.props.actions.pause();
    const generation = this.replaceImport();
    const shortName = spannerRobotShortLabel(robot);
    const text = replayText();
    this.setState({
      importing: { kind: "reading" },
      rehearsing: { kind: "idle" },
      notice:
        mode === "rack-cycle"
          ? text.runningRackCycle(shortName)
          : mode === "oven-cycle"
            ? text.runningOvenCycle(shortName)
            : text.runningLoad(shortName, scenario),
    });
    try {
      const result = await this.props.robotRunner.execute(
        this,
        {
          kind: "selection",
          robot,
          cell:
            mode === "rack-cycle" ? "spanner-oven-combined" : "spanner-oven",
          task: "table-to-oven",
          scenario: mode === "transfer" ? scenario : "nominal",
          mode,
          ingredients: { massKg: 1, forwardMm: 0, lateralMm: 0 },
        },
        () => Promise.resolve(true),
        (progress) => {
          if (
            !this.mounted ||
            generation !== this.importGeneration ||
            progress.stage !== "running"
          )
            return;
          const percent =
            progress.planned > 0
              ? Math.min(
                  100,
                  Math.round((progress.step / progress.planned) * 100),
                )
              : 0;
          this.setState({
            notice: replayText().runningPercent(shortName, percent),
          });
        },
      );
      if (
        !this.mounted ||
        !this.props.view.open ||
        generation !== this.importGeneration
      )
        return;
      this.pendingFocusCell = true;
      this.props.actions.loaded(result.recording);
      this.setState((state) => ({
        importing: { kind: "idle" },
        setupOpen: fromCatalog === true ? false : state.setupOpen,
        notice: replayText().spannerFinished(shortName),
      }));
    } catch (error) {
      if (
        !this.mounted ||
        !this.props.view.open ||
        generation !== this.importGeneration
      )
        return;
      const message =
        error instanceof Error ? error.message : replayText().spannerFailed;
      this.setState({
        importing: { kind: "rejected", message },
        notice: "",
      });
    }
  }

  private async readFile(text: Promise<string>): Promise<void> {
    this.props.actions.pause();
    const generation = this.replaceImport();
    this.setState({
      importing: { kind: "reading" },
      rehearsing: { kind: "idle" },
      notice: replayText().openingFile,
    });
    try {
      const result = parseRehearsalFile(await text);
      if (
        !this.mounted ||
        !this.props.view.open ||
        generation !== this.importGeneration
      )
        return;
      if (result.kind === "rejected") throw new Error(result.message);
      if (result.kind === "saved-run") throw new Error(SAVED_RUN_MESSAGE);
      this.props.actions.loaded(result.recording);
      this.setState({
        importing: { kind: "idle" },
        notice:
          result.kind === "loading-handoff"
            ? replayText().handoffOpened
            : replayText().recordingOpened,
      });
    } catch (error) {
      if (
        !this.mounted ||
        !this.props.view.open ||
        generation !== this.importGeneration
      )
        return;
      const message =
        error instanceof Error ? error.message : replayText().unreadable;
      this.setState(
        {
          importing: { kind: "rejected", message },
          notice: "",
        },
        this.focusFile.bind(this),
      );
    }
  }

  // The recording becomes tray A of a rehearsal with its result accepted.
  private async rehearse(): Promise<void> {
    const document = this.props.view.document;
    if (document.kind !== "ready") return;
    this.props.actions.pause();
    const generation = this.replaceImport();
    this.setState({ rehearsing: { kind: "reading" } });
    const message = await this.props.actions.rehearse(document.recording);
    if (!this.mounted || generation !== this.importGeneration) return;
    this.setState({
      rehearsing:
        message === null ? { kind: "idle" } : { kind: "rejected", message },
    });
  }

  private focusFile(): void {
    let disclosure = this.file.current?.closest("details");
    while (disclosure) {
      disclosure.open = true;
      disclosure = disclosure.parentElement?.closest("details");
    }
    this.file.current?.focus();
  }

  private scrub(event: React.ChangeEvent<HTMLInputElement>): void {
    this.props.actions.seek(Number(event.currentTarget.value));
  }
  private event(event: PhysicsReplayEvent): void {
    const document = this.props.view.document;
    if (document.kind === "ready")
      this.props.actions.seek(recordingReplayStart(document) + event.time);
  }

  private inspectRecordedFinding(event: RecordedFitEvent): void {
    const document = this.props.view.document;
    if (
      !this.mounted ||
      !this.props.view.open ||
      document.kind !== "ready" ||
      document.recording !== event.recording
    )
      return;
    this.props.actions.pause();
    this.props.actions.seek(recordingReplayStart(document) + event.time);
  }
  private nextEvent(): void {
    this.props.actions.nextEvent();
  }
  private focusCell(): void {
    this.controlCamera("cell");
  }

  private applyCamera(): void {
    this.sceneHost.setCamera(this.props.cameraView.camera);
  }
  private controlCamera(camera: BakeryRecordingCameraView["camera"]): void {
    this.props.controlView(
      camera === "perspective"
        ? { kind: "resetCamera" }
        : { kind: "setCamera", camera },
    );
  }
  private resetCamera(): void {
    this.props.controlView({ kind: "resetCamera" });
  }
  private toggleCamera(): void {
    this.props.controlView({
      kind: "setCamera",
      camera:
        this.props.cameraView.camera === "overhead" ||
        this.props.cameraView.camera === "inspectionOverhead"
          ? "perspective"
          : "overhead",
    });
  }
  private exportFile(): void {
    const document = this.props.view.document;
    if (document.kind !== "ready") return;
    const blob = new Blob([JSON.stringify(document.recording, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download =
      document.recording.kind !== "bakery-physics-recording"
        ? "robot-oven-cycle.json"
        : `${document.recording.request.robot}-${document.recording.request.case}.json`;
    link.click();
    setTimeout(revokeDownload.bind(null, url), 1000);
  }

  private toggleSetup(): void {
    this.setState({ setupOpen: !this.state.setupOpen });
  }

  private selectSetupTab(tab: "examples" | "files"): void {
    this.setState({ setupTab: tab });
  }

  private closeSetup(): void {
    this.setState({ setupOpen: false }, this.focusSetupToggle.bind(this));
  }

  private focusSetupToggle(): void {
    this.setupToggle.current?.focus();
  }

  private keyDown(event: React.KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (this.state.setupOpen) {
      this.closeSetup();
      return;
    }
    this.props.actions.close();
  }

  private openProduction(): void {
    this.showProduction({ kind: "openProduction", procedure: "financier" });
  }

  private openFinancierRobot(): void {
    this.showProduction({
      kind: "openProduction",
      procedure: "financier",
      financierPreset: "one-batch",
    });
  }

  private openRehearsal(): void {
    this.showProduction({ kind: "openProduction", procedure: "rehearsal" });
  }

  /** A production takes the place of the recording viewer. */
  private showProduction(
    action: Variant<BakeryWorkspaceAction, "openProduction">,
  ): void {
    changeView("forward", () => {
      this.disposeScene();
      this.props.workspaceAction(action);
    });
  }

  private closeProduction(): void {
    this.props.workspaceAction({ kind: "closeProduction" });
  }

  /** The close control of a production: back to the recording viewer. */
  private leaveProduction(): void {
    changeView("back", this.closeProduction.bind(this));
  }

  private productionChanged(patch: Partial<ProductionSession>): void {
    this.props.workspaceAction({ kind: "productionSessionChanged", patch });
  }
  private rehearsalEdited(edit: PreparedRehearsalEdit): void {
    this.props.workspaceAction({ kind: "rehearsalEdited", edit });
  }

  render(): React.ReactNode {
    if (this.props.workspace.kind === "production")
      return this.props.view.open ? (
        <ProductionWorkspace
          cameraView={this.props.cameraView}
          controlView={this.props.controlView}
          prepareRunOpen={this.props.prepareRunOpen}
          settings={this.props.productionSettings}
          layout={this.props.productionLayout}
          procedure={this.props.productionProcedure}
          connection={this.props.connection}
          saveStatus={
            this.props.workspace.runSaves[
              this.props.workspace.production.procedure === "rehearsal"
                ? "rehearsal"
                : "production"
            ]
          }
          saveChanged={this.props.workspaceAction}
          persistentSaveStatus={
            this.props.workspace.runSaves["persistent-production"]
          }
          runSaveProposal={
            this.props.workspace.runSaveProposal.kind === "prepared"
              ? this.props.workspace.runSaveProposal
              : null
          }
          session={this.props.workspace.production}
          playback={this.props.actions}
          changed={this.productionChanged.bind(this)}
          rehearsalEdited={this.rehearsalEdited.bind(this)}
          authored={this.props.workspaceAction}
          browserJob={this.props.browserJob}
          browserNotice={this.props.browserNotice}
          runInBrowser={this.props.browser.runProductionInBrowser}
          stopSimulation={this.props.browser.stopSimulation}
          runSpanner={this.launchSpanner.bind(this)}
          persistentOvenVisible={this.props.browser.persistentOvenVisible}
          close={this.leaveProduction.bind(this)}
          floor={this.props.floor}
          initialCatalogSection={this.props.initialCatalogSection}
          returnToCatalog={this.props.returnToCatalog}
        />
      ) : null;
    const document = this.props.view.document;
    const busy =
      this.state.importing.kind === "reading" ||
      this.state.rehearsing.kind === "reading";
    const error =
      this.state.importing.kind === "rejected"
        ? this.state.importing.message
        : "";
    const text = replayText();
    return (
      <section
        className="physics-replay"
        hidden={!this.props.view.open}
        aria-labelledby="physics-heading"
        onKeyDown={this.keyDown.bind(this)}
      >
        <header className="physics-header">
          <div>
            <h2 id="physics-heading" tabIndex={-1} ref={this.heading}>
              {text.heading}
            </h2>
            <p>
              {text.intro}
              {this.state.scene === "unavailable" && text.sceneUnavailable}
            </p>
          </div>
          <nav aria-label={text.panels}>
            <button
              ref={this.setupToggle}
              aria-expanded={this.state.setupOpen}
              aria-controls="physics-setup"
              onClick={this.toggleSetup.bind(this)}
            >
              {text.setup}
            </button>
            <div
              className="physics-camera-group"
              role="group"
              aria-label={text.camera}
            >
              <BakeryAppearanceControl />
              <button
                aria-label={text.wholeBakery}
                title={text.wholeBakery}
                disabled={this.state.scene !== "ready"}
                onClick={this.resetCamera.bind(this)}
              >
                <RotateCcw size={16} aria-hidden="true" />
              </button>
              <button
                disabled={this.state.scene !== "ready"}
                aria-pressed={
                  this.props.cameraView.camera === "overhead" ||
                  this.props.cameraView.camera === "inspectionOverhead"
                }
                onClick={this.toggleCamera.bind(this)}
              >
                {text.topView}
              </button>
              <button
                disabled={this.state.scene !== "ready"}
                onClick={this.focusCell.bind(this)}
              >
                {text.focusCell}
              </button>
            </div>
            <button onClick={this.props.actions.close}>
              <ArrowLeft size={16} aria-hidden="true" /> {text.backToProduction}
            </button>
          </nav>
        </header>
        <aside
          id="physics-setup"
          className="physics-setup"
          hidden={!this.state.setupOpen}
          aria-label={text.setupPanel}
        >
          <div className="physics-setup-tabs">
            <SegmentedControl
              ariaLabel={text.setupMode}
              value={this.state.setupTab}
              options={[
                {
                  value: "examples",
                  label: text.examples,
                  onSelect: this.selectSetupTab.bind(this, "examples"),
                },
                {
                  value: "files",
                  label: text.compareFiles,
                  onSelect: this.selectSetupTab.bind(this, "files"),
                },
              ]}
            />
          </div>
          <section
            className="physics-transfer"
            aria-labelledby="physics-transfer-heading"
            hidden={this.state.setupTab !== "examples"}
          >
            <h3 id="physics-transfer-heading">{text.chooseExample}</h3>
            {document.kind === "empty" && <p>{text.emptyIntro}</p>}
            <div className="physics-examples">
              <button
                className="physics-example"
                onClick={this.openProduction.bind(this)}
                disabled={busy}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.multiBatch}</strong>
                  <small>{text.multiBatchNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                className="physics-example replay-primary"
                onClick={this.openRehearsal.bind(this)}
                disabled={busy}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.multiTray}</strong>
                  <small>{text.multiTrayNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                className="physics-example"
                disabled={busy}
                onClick={this.openFinancierRobot.bind(this)}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.financierRobot}</strong>
                  <small>{text.financierRobotNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                className={
                  document.kind === "empty"
                    ? "replay-primary physics-example"
                    : "physics-example"
                }
                disabled={busy}
                onClick={this.loadExample.bind(this, "table-to-rack")}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.tableToRack}</strong>
                  <small>{text.tableToRackNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                className="physics-example"
                disabled={busy}
                onClick={this.loadExample.bind(this, "table-to-oven")}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.tableToOven}</strong>
                  <small>{text.tableToOvenNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                className="physics-example"
                disabled={busy}
                onClick={this.loadExample.bind(this, "oven-cycle")}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.coldOvenCycle}</strong>
                  <small>{text.coldOvenCycleNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                className="physics-example"
                disabled={busy}
                onClick={this.loadExample.bind(this, "rack-cycle")}
              >
                <Box size={20} aria-hidden="true" />
                <span>
                  <strong>{text.rackCycle}</strong>
                  <small>{text.rackCycleNote}</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <label className="physics-spanner-robot">
                {text.spannerRobot}
                <Select.Root
                  items={SPANNER_ROBOT_ITEMS}
                  value={this.state.spannerRobot}
                  onValueChange={this.chooseSpannerRobot.bind(this)}
                  disabled={busy || this.props.robotRunner.running}
                >
                  <Select.Trigger aria-label={text.spannerRobotTrigger}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup>
                    {SPANNER_ROBOT_ITEMS.map((item) => (
                      <Select.Item key={item.value} value={item.value}>
                        {item.label}
                      </Select.Item>
                    ))}
                  </Select.Popup>
                </Select.Root>
              </label>
              {(
                [
                  ["transfer", text.spannerOven, text.spannerOvenNote],
                  [
                    "oven-cycle",
                    text.spannerOvenCycle,
                    text.spannerOvenCycleNote,
                  ],
                  [
                    "rack-cycle",
                    text.spannerRackCycle,
                    text.spannerRackCycleNote,
                  ],
                ] as const
              ).map(([mode, title, note]) => (
                <button
                  key={mode}
                  className="physics-example"
                  disabled={busy || this.props.robotRunner.running}
                  onClick={this.runSpanner.bind(
                    this,
                    mode,
                    this.state.spannerRobot,
                    "nominal",
                    false,
                  )}
                >
                  <Box size={20} aria-hidden="true" />
                  <span>
                    <strong>{title}</strong>
                    <small>
                      {note(spannerRobotShortLabel(this.state.spannerRobot))}
                    </small>
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
            {this.state.importing.kind === "reading" &&
              this.state.notice !== "" && (
                <p className="physics-import-notice" role="status">
                  {this.state.notice}
                </p>
              )}
          </section>
          {document.kind === "ready" && (
            <p className="physics-loaded">{replayLabel(document.recording)}</p>
          )}
          {document.kind === "ready" && (
            <section
              className="physics-rehearse"
              aria-labelledby="physics-rehearse-heading"
            >
              <h3 id="physics-rehearse-heading">{text.rehearse}</h3>
              <p>{text.rehearseNote}</p>
              <button
                className="replay-primary"
                disabled={busy}
                onClick={this.rehearse.bind(this)}
              >
                {this.state.rehearsing.kind === "reading"
                  ? text.preparingRehearsal
                  : text.rehearse}
              </button>
              <p role="alert">
                {this.state.rehearsing.kind === "rejected"
                  ? this.state.rehearsing.message
                  : ""}
              </p>
            </section>
          )}
          <div hidden={this.state.setupTab !== "files"}>
            <RobotComparison
              runner={this.props.robotRunner}
              open={this.props.actions.loaded}
              disabled={busy || !this.props.view.open}
              active={this.props.view.open}
            />
            <section
              className="physics-file-tools"
              aria-labelledby="physics-files-heading"
            >
              <h3 id="physics-files-heading">{text.filesHeading}</h3>
              <div className="physics-import">
                <p>{text.filesNote}</p>
                <label>
                  {text.recordingFile}
                  <input
                    ref={this.file}
                    type="file"
                    accept=".json,application/json"
                    disabled={busy || runJobActive(this.props.browserJob)}
                    aria-invalid={error !== ""}
                    aria-describedby="physics-import-error"
                    onChange={this.importFile.bind(this)}
                  />
                </label>
                <p id="physics-import-error" role="alert">
                  {error}
                </p>
                <p className="physics-import-notice" role="status">
                  {this.state.notice}
                </p>
              </div>
              {document.kind === "ready" && (
                <button
                  className="physics-recording-file"
                  onClick={this.exportFile.bind(this)}
                >
                  {text.saveRecording}
                </button>
              )}
            </section>
          </div>
        </aside>
        <section
          id="physics-player"
          tabIndex={-1}
          className="physics-player"
          aria-label={text.player}
        >
          <div className="physics-viewport">
            <div className="physics-scene" ref={this.host} />
            {document.kind !== "ready" && (
              <div className="physics-empty">
                <Box size={36} strokeWidth={1.5} aria-hidden="true" />
                {this.state.importing.kind === "reading" &&
                this.state.notice !== "" ? (
                  <>
                    <h3>{text.runningMuJoCo}</h3>
                    <p>{this.state.notice}</p>
                  </>
                ) : (
                  <>
                    <h3>{text.emptyHeading}</h3>
                    <p>{text.emptyNote}</p>
                  </>
                )}
              </div>
            )}
            {this.state.scene === "loading" && (
              <p className="physics-scene-status">{text.loadingScene}</p>
            )}
          </div>
          {document.kind === "ready" && this.renderControls(document)}
        </section>
      </section>
    );
  }

  private renderTransport(
    replay: ReplayState,
    source: RecordingSource,
    end: number,
    step: number,
  ): React.ReactNode {
    const text = replayText();
    const words = SIMULATOR_WORDS[portalLanguage()];
    return (
      <>
        <div className="workflow-playback-controls">
          <div className="workflow-playback-clock">
            <PlaybackTimeText
              as="output"
              aria-label={text.recordingTime}
              aria-live="off"
              text={recordingClockText.bind(null, end)}
            />
          </div>
          <div
            className="workflow-playback-transport"
            role="group"
            aria-label={text.playbackControls}
          >
            <PlaybackToggle
              playing={replay.playback === "playing"}
              playLabel={text.playRecording}
              pauseLabel={words.pause}
              disabled={end === 0 || this.state.importing.kind === "reading"}
              onToggle={this.props.actions.toggle}
            />
            <button
              className="workflow-playback-restart"
              aria-label={words.restart}
              title={words.restart}
              onClick={this.props.actions.seek.bind(null, 0)}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
            <button onClick={this.nextEvent.bind(this)}>
              <StepForward size={16} aria-hidden="true" />
              {text.nextEvent}
            </button>
            <ActionMenu
              label={text.playbackSpeed}
              side="top"
              align="end"
              trigger={
                <button className="workflow-playback-speed">
                  <span>{words.speed}</span>
                  <span>{replay.speed}×</span>
                  <ChevronDown aria-hidden="true" />
                </button>
              }
              sections={[
                {
                  id: "speed",
                  choice: String(replay.speed),
                  items: recordingSpeeds(source).map((speed) => ({
                    id: String(speed),
                    label: `${speed}×`,
                    onSelect: this.props.actions.changeSpeed.bind(null, speed),
                  })),
                },
              ]}
            />
          </div>
        </div>
        <label className="physics-scrubber">
          {text.recordingPosition}
          <PlaybackScrubber
            min={0}
            end={end}
            step={step}
            valueText={recordingValueText}
            disabled={end === 0}
            onChange={this.scrub.bind(this)}
          />
        </label>
      </>
    );
  }

  private renderControls(
    document: Variant<RecordingDocument, "ready">,
  ): React.ReactNode {
    const replay = document.recording;
    const end = recordingReplayEnd(document);
    // The scrubber steps by the timestep of the phase in React state.
    const step = physicsLegAt(replay, recordingSampleTime(document)).recording
      .request.timestep;
    const leg = recordingLegAt.bind(null, document);
    return (
      <footer className="physics-controls">
        {this.renderTransport(document.replay, document.source, end, step)}
        <section
          aria-label={replayText().recordedTransfers}
          className="physics-transfers-row"
        >
          <div className="physics-toolbar">
            {physicsTasks(replay).map(
              this.renderRecordedTransfer.bind(this, document),
            )}
          </div>
          <Live source={this.context} select={leg} equal={sameLeg}>
            {this.renderPhase.bind(this, document)}
          </Live>
        </section>
        {physicsEvidenceVisible() && (
          <Live source={this.context} select={leg} equal={sameLeg}>
            {this.renderTelemetry.bind(this, document)}
          </Live>
        )}
      </footer>
    );
  }

  /** The recorded phase; React renders it again only at a phase change. */
  private renderPhase(
    document: Variant<RecordingDocument, "ready">,
    leg: RecordingLeg,
  ): React.ReactNode {
    const text = replayText();
    return (
      <p className="physics-phase-summary">
        {text.currentPhase}
        <strong>{leg.label}</strong> ·{" "}
        <LiveText
          source={this.context}
          text={legTimeText.bind(null, document)}
        />{" "}
        / {physicsDuration(leg.recording).toFixed(2)}
        {text.phaseResult}
        <span
          className="physics-outcome-badge"
          data-outcome={leg.recording.outcome.kind}
        >
          {outcomeLabel(leg.recording.outcome)}
        </span>
      </p>
    );
  }

  private renderTelemetry(
    document: Variant<RecordingDocument, "ready">,
    leg: RecordingLeg,
  ): React.ReactNode {
    const replay = document.recording;
    const recording = leg.recording;
    return (
      <details className="physics-telemetry-drawer">
        <summary>Events, poses and provenance</summary>
        <p className="physics-recording-status">
          <strong>Recording preview</strong> · {replayLabel(replay)} · Recording
          result: {outcomeLabel(physicsOutcome(replay))} · Recorded motion:{" "}
          <LiveText
            source={this.context}
            text={motionText.bind(null, document)}
          />{" "}
          / {duration(replay).toFixed(2)} s
        </p>
        <div className="physics-details">
          <nav aria-label="Recording events">
            {physicsEvents(replay).map(this.renderEvent.bind(this))}
          </nav>
          <div className="physics-telemetry-grid">
            <div className="physics-telemetry-card">
              <p>
                Tray XYZ (m):{" "}
                <LiveText
                  source={this.context}
                  text={trayText.bind(null, document)}
                />
              </p>
              <p>
                Arm joints (rad):{" "}
                <LiveText
                  source={this.context}
                  text={jointsText.bind(null, document)}
                />
              </p>
              <p>{outcomeDescription(recording.outcome)}</p>
            </div>
            <div className="physics-telemetry-card">
              <p>
                Run: {recording.request.runId}
                <br />
                Attempt: {recording.request.attemptId}
              </p>
              <p>
                MuJoCo {recording.provenance.version} ·{" "}
                {recording.samples.length} samples
                <br />
                Model: <code>{recording.provenance.modelHash}</code>
              </p>
            </div>
            <ul>{recording.provenance.assumptions.map(renderAssumption)}</ul>
            <p className="physics-telemetry-note">
              Structural validation checks file consistency. Imported evidence
              is unauthenticated and is never a physical production receipt.
            </p>
            {replay.kind === "bakery-physics-sequence" && (
              <p className="physics-telemetry-note">
                Native handoff digest: <code>{replay.handoffDigest}</code>.
                Matching boundary poses check visible continuity. This file
                cannot authenticate or reconstruct the full native state.
              </p>
            )}
          </div>
        </div>
      </details>
    );
  }

  private renderRecordedTransfer(
    document: Variant<RecordingDocument, "ready">,
    task: RecordedTransfer,
  ): React.ReactNode {
    const time = recordingReplayStart(document) + task.start;
    return (
      <button
        key={task.id}
        aria-pressed={
          document.selection?.kind === "task" &&
          document.selection.id === task.id
        }
        onClick={this.navigateRecording.bind(
          this,
          { kind: "task", id: task.id },
          time,
        )}
      >
        {task.name} · {time.toFixed(2)} s
      </button>
    );
  }

  private renderEvent(
    event: PhysicsReplayEvent,
    index: number,
  ): React.ReactNode {
    const document = this.props.view.document;
    if (document.kind !== "ready") return null;
    return (
      <button key={index} onClick={this.event.bind(this, event)}>
        {(recordingReplayStart(document) + event.time).toFixed(2)} s ·{" "}
        {event.label}
      </button>
    );
  }
}

type RecordingLeg = ReturnType<typeof physicsLegAt>;

/** The recorded phase at a playback time. */
function recordingLegAt(
  document: Variant<RecordingDocument, "ready">,
  time: number,
): RecordingLeg {
  return physicsLegAt(
    document.recording,
    recordingSampleTimeAt(document, time),
  );
}

/** Two times in one phase: the phase readout keeps its render. */
function sameLeg(a: RecordingLeg, b: RecordingLeg): boolean {
  return a.recording === b.recording && a.label === b.label;
}

function legTimeText(
  document: Variant<RecordingDocument, "ready">,
  time: number,
): string {
  return recordingLegAt(document, time).time.toFixed(2);
}

function motionText(
  document: Variant<RecordingDocument, "ready">,
  time: number,
): string {
  return recordingSampleTimeAt(document, time).toFixed(2);
}

function recordedSample(
  document: Variant<RecordingDocument, "ready">,
  time: number,
): ReturnType<typeof samplePhysics> {
  return samplePhysics(
    document.recording,
    recordingSampleTimeAt(document, time),
  );
}

function trayText(
  document: Variant<RecordingDocument, "ready">,
  time: number,
): string {
  return recordedSample(document, time)
    .tray.slice(0, 3)
    .map(formatCoordinate)
    .join(", ");
}

function jointsText(
  document: Variant<RecordingDocument, "ready">,
  time: number,
): string {
  return recordedSample(document, time).joints.map(formatCoordinate).join(", ");
}

function recordingClockText(end: number, seconds: number): string {
  return `${formatDuration(seconds)} / ${formatDuration(end)}`;
}

function recordingValueText(seconds: number): string {
  return replayText().seconds(seconds.toFixed(2));
}

function formatCoordinate(value: number): string {
  return value.toFixed(3);
}
function formatDuration(seconds: number): string {
  const rounded = Math.round(seconds * 100) / 100;
  const minutes = Math.floor(rounded / 60);
  const remainder = Math.round((rounded - minutes * 60) * 100) / 100;
  if (minutes === 0) return `${remainder} s`;
  if (remainder === 0) return `${minutes} min`;
  return `${minutes} min ${remainder} s`;
}
function revokeDownload(url: string): void {
  URL.revokeObjectURL(url);
}
function taskLabel(task: PhysicsRequest["bakeryTaskId"]): string {
  switch (task) {
    case "table-to-rack":
      return replayText().tableToRackTask;
    case "table-to-oven":
      return replayText().tableToOvenTask;
  }
}

function isSpannerReplay(replay: PhysicsReplayData): boolean {
  const first =
    replay.kind === "bakery-physics-recording" ? replay : replay.loading;
  return first.geometry.some((item) => item.name === "clamp_spanner_beam_col");
}

function replayLabel(replay: PhysicsReplayData): string {
  const text = replayText();
  if (replay.kind === "bakery-physics-rack-sequence")
    return isSpannerReplay(replay)
      ? `${ROBOTS[replay.loading.request.robot].label} · ${text.spannerRackSequence}`
      : `${ROBOTS[replay.loading.request.robot].label} · ${text.coldRackSequence}`;
  if (replay.kind === "bakery-physics-sequence")
    return isSpannerReplay(replay)
      ? `${ROBOTS[replay.loading.request.robot].label} · ${text.spannerSequence}`
      : `${ROBOTS[replay.loading.request.robot].label} · ${text.coldSequence}`;
  if (isSpannerReplay(replay))
    return `${ROBOTS[replay.request.robot].label} · ${text.spannerOven} · ${replay.request.case}`;
  return `${ROBOTS[replay.request.robot].label} · ${taskLabel(replay.request.bakeryTaskId)} · ${replay.request.case}`;
}

function renderAssumption(text: string, index: number): React.ReactNode {
  return <li key={index}>{text}</li>;
}
function outcomeLabel(outcome: PhysicsOutcome): string {
  return replayText().outcome[outcome.kind];
}
function outcomeDescription(outcome: PhysicsOutcome): string {
  switch (outcome.kind) {
    case "completed":
      return `Placement error ${(outcome.evidence.positionErrorM * 1000).toFixed(2)} mm; settled for ${outcome.evidence.settledSeconds.toFixed(2)} s.`;
    case "failed":
      return `${outcome.reason} Tray disposition: ${outcome.trayDisposition}.`;
    case "execution-error":
      return outcome.message;
  }
}
