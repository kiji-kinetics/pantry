import React from "react";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import type { PhysicsReplay } from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  physicsOutcome,
  physicsTasks,
  sceneDuration,
  sceneLegAt,
  type RecordedTransfer,
} from "@kiji-kinetics/production-simulation/recipes/bakery/physics-playback";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { SIMULATOR_WORDS } from "../shared/simulator-words";
import type { SceneLife } from "../scene/scene-life";
import { PhysicsSceneHost } from "./spatial/physics-scene-host";
import type { EngineJobs } from "../production-run/engine-jobs";
import type { RecipeClock } from "../production-run/recipe-workflow";
import { LiveText } from "../production-run/shared/live";
import { LiveValue } from "../production-run/shared/live-value";
import {
  RecipeChoice,
  RecipeScenarioForm,
} from "../production-run/shared/recipe-form";
import type { RecipeRunStatus } from "../production-run/shared/recipe-run";
import {
  RecipeCameraBar,
  StationCard,
} from "../production-run/shared/recipe-station";
import {
  RecipeRunControl,
  RecipeWorkspaceLayout,
  recipeWorkspaceView,
  type RecipeWorkspaceView,
} from "../production-run/shared/recipe-workspace";
import {
  SPANNER_ROBOT_ITEMS,
  ovenRouteText,
  spannerRobotShortLabel,
  type SpannerLaunchRequest,
  type SpannerRobotModel,
  type SpannerRunMode,
  type SpannerScenario,
} from "../production-run/spanner-oven-cobot";
import "../production-run/oven-workspace.css";

type SpannerCameraPreset = "cell" | "task" | "overhead" | "perspective";

type StageItem = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

const SPEEDS = [1, 2, 4] as const;

const MESSAGES = defineMessages({
  en: {
    title: (robot: string) => `Spanner-oven cobot (MBCO-4ME) · ${robot}`,
    canvasLabel: "3D spanner-oven cobot cell",
    cameraLabel: "Spanner-oven camera views",
    cameras: {
      cell: "Robot cell",
      task: "Oven mouth",
      overhead: "Top view",
      perspective: "Whole bakery",
    },
    running: (robot: string, percent: number | null) =>
      percent === null
        ? `Running ${robot} spanner-oven MuJoCo simulation…`
        : `Running ${robot} spanner-oven MuJoCo simulation (${percent}%)…`,
    ready: (robot: string, duration: string) =>
      `${robot} MuJoCo recording ready (${duration} s).`,
    failed: "Browser MuJoCo simulation failed.",
    unavailable: "The spanner-oven 3D scene is unavailable.",
    cobotArm: "Cobot arm",
    cycle: "Cycle",
    scenario: "Scenario",
    phase: "Current phase",
    outcome: "Recorded outcome",
    duration: "Duration",
    outcomes: {
      completed: "Completed",
      failed: "Failed",
      "execution-error": "Execution error",
    },
    phasesHeading: "Recorded transfer legs",
    noResultYet: "Run the browser MuJoCo simulation to inspect transfer legs.",
    saveRecording: "Save recording (.json)",
    applyAndRun: "Apply & run",
    speedLabel: (speed: number) => `${speed}×`,
    note: "Live browser MuJoCo 4.0.0 runs the Plan 24 overhead spanner controller on a 400 × 300 mm tray, Maruzen MBCO-4ME Rail #2, and cooling rack.",
    stageNames: {
      load: "Load oven",
      unload: "Unload oven",
      rack: "Table to rack",
    },
    summaryText: (legs: number, duration: string, outcome: string) =>
      `${legs} ${legs === 1 ? "leg" : "legs"} · ${duration} s · ${outcome}`,
  },
  ja: {
    title: (robot) => `スパナーオーブン協働ロボット (MBCO-4ME) · ${robot}`,
    canvasLabel: "3D スパナーオーブン協働ロボットセル",
    cameraLabel: "スパナーオーブンのカメラ視点",
    cameras: {
      cell: "ロボットセル",
      task: "オーブン口",
      overhead: "俯瞰",
      perspective: "ベーカリー全体",
    },
    running: (robot, percent) =>
      percent === null
        ? `${robot} のスパナーオーブン MuJoCo 計算を実行中…`
        : `${robot} のスパナーオーブン MuJoCo 計算を実行中 (${percent}%)…`,
    ready: (robot, duration) =>
      `${robot} の MuJoCo 記録を準備しました (${duration} s)。`,
    failed: "ブラウザーの MuJoCo 計算に失敗しました。",
    unavailable: "スパナーオーブンの 3D 表示を利用できません。",
    cobotArm: "協働ロボット",
    cycle: "サイクル",
    scenario: "シナリオ",
    phase: "現在のフェーズ",
    outcome: "記録の結果",
    duration: "所要時間",
    outcomes: {
      completed: "完了",
      failed: "失敗",
      "execution-error": "実行エラー",
    },
    phasesHeading: "記録した移載区間",
    noResultYet: "ブラウザーの MuJoCo 計算が終わると移載区間を表示します。",
    saveRecording: "記録を保存 (.json)",
    applyAndRun: "適用して実行",
    speedLabel: (speed) => `${speed}×`,
    note: "ブラウザーの MuJoCo 4.0.0 で、Plan 24 頭上スパナー制御を 400 × 300 mm 天板、Maruzen MBCO-4ME Rail #2、冷却ラックに対して実行します。",
    stageNames: {
      load: "オーブン投入",
      unload: "オーブン取出",
      rack: "冷却ラックへ移動",
    },
    summaryText: (legs, duration, outcome) =>
      `${legs} 区間 · ${duration} s · ${outcome}`,
  },
});

function stageIdForTransfer(task: RecordedTransfer, index: number): string {
  if (index === 0) return "load-oven";
  if (index === 1) return "unload-oven";
  if (index === 2) return "table-to-rack";
  return task.id;
}

function stagesFromRecording(
  recording: PhysicsReplay | null,
  mode: SpannerRunMode,
): readonly StageItem[] {
  const m = MESSAGES[portalLanguage()];
  if (recording !== null) {
    return physicsTasks(recording).map((task, index) => ({
      id: stageIdForTransfer(task, index),
      label: task.name,
      startS: task.start,
      endS: task.end,
    }));
  }
  if (mode === "transfer") {
    return [{ id: "load-oven", label: m.stageNames.load, startS: 0, endS: 26 }];
  }
  if (mode === "oven-cycle") {
    return [
      { id: "load-oven", label: m.stageNames.load, startS: 0, endS: 26 },
      { id: "unload-oven", label: m.stageNames.unload, startS: 26, endS: 52 },
    ];
  }
  return [
    { id: "load-oven", label: m.stageNames.load, startS: 0, endS: 26 },
    { id: "unload-oven", label: m.stageNames.unload, startS: 26, endS: 52 },
    { id: "table-to-rack", label: m.stageNames.rack, startS: 52, endS: 70 },
  ];
}

type Props = Readonly<{
  launch: SpannerLaunchRequest;
  robotRunner: EngineJobs;
  close(): void;
}>;

type State = Readonly<{
  view: RecipeWorkspaceView;
  activeLaunch: SpannerLaunchRequest;
  recording: PhysicsReplay | null;
  status: RecipeRunStatus;
  scene: SceneLife;
  camera: SpannerCameraPreset;
  speed: (typeof SPEEDS)[number];
  notice: string;
  error: string;
}>;

/**
 * Standard RecipeWorkspaceLayout host for Plan 24 MBCO-4ME spanner-oven cobot
 * browser MuJoCo runs. Keeps the exact same toolbar, docked Details panel,
 * camera bar, and bottom playback rail as every other simulation workspace.
 */
export class SpannerWorkspace extends React.Component<Props, State> {
  state: State = {
    view: recipeWorkspaceView(),
    activeLaunch: this.props.launch,
    recording: null,
    status: "loading",
    scene: "idle",
    camera: "cell",
    speed: 1,
    notice: MESSAGES[portalLanguage()].running(
      spannerRobotShortLabel(this.props.launch.robot),
      null,
    ),
    error: "",
  };

  private readonly hostRef = React.createRef<HTMLDivElement>();
  private readonly clock = new LiveValue<RecipeClock>({
    timeS: 0,
    reachedS: 0,
  });
  private readonly sceneHost = new PhysicsSceneHost({
    fallback: "floor-plan",
    camera: "cell",
    select: () => {},
    changed: (scene) => {
      if (!this.mounted) return;
      this.setState({ scene });
      if (scene === "ready") {
        this.applyCamera(this.state.camera);
        this.drawFrame(this.clock.get().timeS);
      }
    },
    inspectEvent: null,
    pause: () => this.pause(),
  });

  private mounted = false;
  private generation = 0;
  private rafId: number | null = null;
  private lastTickMs: number | null = null;

  componentDidMount(): void {
    this.mounted = true;
    void this.executeLaunch(this.props.launch);
  }

  componentDidUpdate(previous: Props): void {
    if (
      previous.launch.robot !== this.props.launch.robot ||
      previous.launch.mode !== this.props.launch.mode ||
      previous.launch.scenario !== this.props.launch.scenario
    ) {
      void this.executeLaunch(this.props.launch);
    }
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this.stopAnimation();
    this.props.robotRunner.stop(this);
    this.sceneHost.dispose();
  }

  private async executeLaunch(launch: SpannerLaunchRequest): Promise<void> {
    this.stopAnimation();
    this.props.robotRunner.stop(this);
    const generation = ++this.generation;
    const shortName = spannerRobotShortLabel(launch.robot);
    this.clock.set({ timeS: 0, reachedS: 0 });
    this.setState({
      activeLaunch: launch,
      recording: null,
      status: "loading",
      error: "",
      notice: MESSAGES[portalLanguage()].running(shortName, null),
    });

    try {
      const result = await this.props.robotRunner.execute(
        this,
        {
          kind: "selection",
          robot: launch.robot,
          cell:
            launch.mode === "rack-cycle"
              ? "spanner-oven-combined"
              : "spanner-oven",
          task: "table-to-oven",
          scenario: launch.mode === "transfer" ? launch.scenario : "nominal",
          mode: launch.mode,
          ingredients: { massKg: 1, forwardMm: 0, lateralMm: 0 },
        },
        () => Promise.resolve(true),
        (progress) => {
          if (
            !this.mounted ||
            generation !== this.generation ||
            progress.stage !== "running"
          ) {
            return;
          }
          const percent =
            progress.planned > 0
              ? Math.min(
                  100,
                  Math.round((progress.step / progress.planned) * 100),
                )
              : 0;
          this.setState({
            notice: MESSAGES[portalLanguage()].running(shortName, percent),
          });
        },
      );
      if (!this.mounted || generation !== this.generation) return;
      const recording = result.recording;
      const duration = sceneDuration(recording);
      this.clock.set({ timeS: 0, reachedS: 0 });
      this.setState(
        {
          recording,
          status: "running",
          notice: MESSAGES[portalLanguage()].ready(
            shortName,
            duration.toFixed(1),
          ),
        },
        () => {
          if (this.hostRef.current !== null) {
            void this.sceneHost.load(this.hostRef.current, recording);
          }
          this.startAnimation();
        },
      );
    } catch (error) {
      if (!this.mounted || generation !== this.generation) return;
      const message =
        error instanceof Error
          ? error.message
          : MESSAGES[portalLanguage()].failed;
      this.setState({
        status: "blocked",
        error: message,
        notice: message,
      });
    }
  }

  private startAnimation(): void {
    this.stopAnimation();
    this.lastTickMs = null;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private stopAnimation(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTickMs = null;
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.mounted || this.state.status !== "running") {
      this.rafId = null;
      return;
    }
    const recording = this.state.recording;
    if (recording === null) {
      this.rafId = null;
      return;
    }
    const dtS =
      this.lastTickMs === null
        ? 0
        : Math.min(0.1, (nowMs - this.lastTickMs) / 1000);
    this.lastTickMs = nowMs;
    const duration = sceneDuration(recording);
    const nextTime = Math.min(
      duration,
      this.clock.get().timeS + dtS * this.state.speed,
    );
    this.clock.set({
      timeS: nextTime,
      reachedS: Math.max(this.clock.get().reachedS, nextTime),
    });
    this.drawFrame(nextTime);
    if (nextTime >= duration) {
      this.stopAnimation();
      const outcome = physicsOutcome(recording);
      this.setState({
        status: outcome.kind === "completed" ? "completed" : "blocked",
      });
      return;
    }
    this.rafId = requestAnimationFrame(this.tick);
  };

  private drawFrame(seconds: number): void {
    const frame = {
      seconds,
      workcell: { kind: "empty" as const },
      layout: null,
      trays: null,
    };
    this.sceneHost.webgl?.update(frame);
    this.sceneHost.fallback?.update(frame);
  }

  private start = (): void => {
    const recording = this.state.recording;
    if (recording === null) return;
    const duration = sceneDuration(recording);
    if (this.clock.get().timeS >= duration) {
      this.seek(0);
    }
    this.setState({ status: "running" }, () => this.startAnimation());
  };

  private pause = (): void => {
    this.stopAnimation();
    if (this.state.status === "running") {
      this.setState({ status: "paused" });
    }
  };

  private restart = (): void => {
    if (this.state.recording === null) {
      void this.executeLaunch(this.state.activeLaunch);
      return;
    }
    this.seek(0);
    this.setState({ status: "running" }, () => this.startAnimation());
  };

  private seek = (timeS: number): void => {
    const recording = this.state.recording;
    if (recording === null) return;
    const duration = sceneDuration(recording);
    const clamped = Math.max(0, Math.min(duration, timeS));
    this.clock.set({
      timeS: clamped,
      reachedS: Math.max(this.clock.get().reachedS, clamped),
    });
    this.drawFrame(clamped);
    if (this.state.status === "completed" && clamped < duration) {
      this.setState({ status: "paused" });
    }
  };

  private selectCamera = (camera: SpannerCameraPreset): void => {
    this.setState({ camera });
    this.applyCamera(camera);
  };

  private applyCamera(camera: SpannerCameraPreset): void {
    this.sceneHost.setCamera(camera);
  }

  private cycleSpeed = (): void => {
    const index = SPEEDS.indexOf(this.state.speed);
    const next = SPEEDS[(index + 1) % SPEEDS.length] ?? 1;
    this.setState({ speed: next });
  };

  private exportRecording = (): void => {
    const recording = this.state.recording;
    if (recording === null) return;
    const blob = new Blob([JSON.stringify(recording, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = `spanner-${this.state.activeLaunch.robot}-${this.state.activeLaunch.mode}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const route = ovenRouteText();
    const { activeLaunch, recording, status, scene, camera, speed, notice } =
      this.state;
    const shortRobot = spannerRobotShortLabel(activeLaunch.robot);
    const robotLabel = ROBOTS[activeLaunch.robot].label;
    const stages = stagesFromRecording(recording, activeLaunch.mode);
    const horizonS =
      recording !== null
        ? sceneDuration(recording)
        : (stages[stages.length - 1]?.endS ?? 60);
    const outcome = recording !== null ? physicsOutcome(recording) : null;
    const outcomeWord = outcome === null ? null : m.outcomes[outcome.kind];
    const modeLabel =
      route.modes.find((item) => item.value === activeLaunch.mode)?.label ??
      activeLaunch.mode;
    const scenarioLabel =
      route.scenarios.find((item) => item.value === activeLaunch.scenario)
        ?.label ?? activeLaunch.scenario;
    const transfers = recording !== null ? physicsTasks(recording) : [];

    const cameras: readonly (readonly [SpannerCameraPreset, string])[] = [
      ["cell", m.cameras.cell],
      ["task", m.cameras.task],
      ["overhead", m.cameras.overhead],
      ["perspective", m.cameras.perspective],
    ];

    return (
      <RecipeWorkspaceLayout
        view={this.state.view}
        change={(view) => this.setState({ view })}
        close={this.props.close}
        status={status}
        clock={this.clock}
        stages={stages}
        seek={this.seek}
        title={m.title(shortRobot)}
        simulationMode="mujoco"
        prepared={status === "review" || status === "loading"}
        outcome={
          status === "completed"
            ? "completed"
            : status === "blocked"
              ? "failed"
              : null
        }
        summary={
          recording !== null && outcomeWord !== null
            ? m.summaryText(transfers.length, horizonS.toFixed(1), outcomeWord)
            : null
        }
        alert={
          this.state.error !== "" ? (
            <p className="factory-alert" role="alert">
              {this.state.error}
            </p>
          ) : undefined
        }
        scene={
          <div
            className="pour-over-station"
            data-scene={scene}
            data-mujoco-status={recording !== null ? "ready" : status}
          >
            <div
              className="pour-over-canvas"
              data-hide-spatial-chrome="true"
              ref={this.hostRef}
              aria-label={m.canvasLabel}
            />
            {status === "loading" && (
              <div className="factory-loading-overlay" role="status">
                <p>{notice}</p>
              </div>
            )}
            {scene === "unavailable" && (
              <p className="station-card" role="status">
                {m.unavailable}
              </p>
            )}
            <RecipeCameraBar
              label={m.cameraLabel}
              camera={camera}
              cameras={cameras}
              select={this.selectCamera}
            />
            <StationCard>
              <div className="pour-over-status">
                <p role="status">{notice}</p>
                <dl>
                  <dt>{m.cobotArm}</dt>
                  <dd>{robotLabel}</dd>
                  <dt>{m.cycle}</dt>
                  <dd>{modeLabel}</dd>
                  {activeLaunch.mode === "transfer" && (
                    <>
                      <dt>{m.scenario}</dt>
                      <dd>{scenarioLabel}</dd>
                    </>
                  )}
                  <dt>{m.phase}</dt>
                  <LiveText
                    as="dd"
                    source={this.clock}
                    text={(clock) =>
                      recording !== null
                        ? sceneLegAt(recording, clock.timeS).label
                        : "—"
                    }
                  />
                  {outcomeWord !== null && (
                    <>
                      <dt>{m.outcome}</dt>
                      <dd>{outcomeWord}</dd>
                    </>
                  )}
                  <dt>{m.duration}</dt>
                  <dd>{horizonS.toFixed(1)} s</dd>
                </dl>
                <p>{m.note}</p>
              </div>
            </StationCard>
          </div>
        }
        scenario={
          <SpannerScenarioForm
            launch={activeLaunch}
            notice={notice}
            apply={(next) => {
              void this.executeLaunch(next);
            }}
          />
        }
        results={
          <div className="pour-over-status">
            <h4>{m.phasesHeading}</h4>
            {transfers.length === 0 ? (
              <p>{m.noResultYet}</p>
            ) : (
              <dl>
                {transfers.map((leg) => (
                  <React.Fragment key={leg.id}>
                    <dt>{leg.name}</dt>
                    <dd>
                      {leg.start.toFixed(1)}–{leg.end.toFixed(1)} s ·{" "}
                      {m.outcomes[leg.recording.outcome.kind]}
                    </dd>
                  </React.Fragment>
                ))}
              </dl>
            )}
            {recording !== null && (
              <button type="button" onClick={this.exportRecording}>
                {m.saveRecording}
              </button>
            )}
          </div>
        }
        graph={{ kind: "spanner", mode: activeLaunch.mode }}
        footer={{
          horizonS,
          control: (
            <RecipeRunControl
              status={status}
              start={this.start}
              pause={this.pause}
              restart={this.restart}
            />
          ),
          actions: (
            <button
              type="button"
              className="factory-secondary"
              onClick={this.cycleSpeed}
            >
              {m.speedLabel(speed)}
            </button>
          ),
        }}
      />
    );
  }
}

function SpannerScenarioForm(
  props: Readonly<{
    launch: SpannerLaunchRequest;
    notice: string;
    apply(next: SpannerLaunchRequest): void;
  }>,
): React.ReactNode {
  const m = useMessages(MESSAGES);
  const words = useMessages(SIMULATOR_WORDS);
  const route = ovenRouteText();
  const [robot, setRobot] = React.useState<SpannerRobotModel>(
    props.launch.robot,
  );
  const [mode, setMode] = React.useState<SpannerRunMode>(props.launch.mode);
  const [scenario, setScenario] = React.useState<SpannerScenario>(
    props.launch.scenario,
  );
  return (
    <RecipeScenarioForm
      notice={props.notice}
      submit={m.applyAndRun}
      apply={() =>
        props.apply({
          robot,
          mode,
          scenario: mode === "transfer" ? scenario : "nominal",
        })
      }
    >
      <RecipeChoice
        label={`${route.cobotArm} `}
        items={SPANNER_ROBOT_ITEMS}
        value={robot}
        choose={(value) => {
          if (
            value === "fairino-fr10" ||
            value === "universal-robots-ur5e" ||
            value === "fanuc-crx10ial"
          ) {
            setRobot(value);
          }
        }}
      />
      <RecipeChoice
        label={m.cycle}
        items={route.modes}
        value={mode}
        choose={(value) => {
          if (
            value === "rack-cycle" ||
            value === "oven-cycle" ||
            value === "transfer"
          ) {
            setMode(value);
            if (value !== "transfer") setScenario("nominal");
          }
        }}
      />
      {mode === "transfer" && (
        <RecipeChoice
          label={`${words.scenario} `}
          items={route.scenarios}
          value={scenario}
          choose={(value) => {
            if (
              value === "nominal" ||
              value === "blocked" ||
              value === "closed-door" ||
              value === "slip"
            ) {
              setScenario(value);
            }
          }}
        />
      )}
    </RecipeScenarioForm>
  );
}
