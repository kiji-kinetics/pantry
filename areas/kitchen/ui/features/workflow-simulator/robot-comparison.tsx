import { Select } from "@kiji-kinetics/ui/select";
import {
  parseIngredientLoad,
  sameIngredientLoad,
  type IngredientLoad,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import {
  assessRobotLoad,
  robotLoadLabel,
  UR5E_PAYLOAD_SOURCE,
  type RobotLoadAssessment,
} from "@kiji-kinetics/bakery-model/bakery-load-assessment";
import {
  ROBOT_IDS,
  ROBOTS,
  parseRobotModel,
  type RobotModel,
} from "@kiji-kinetics/bakery-model/bakery-robots";
import type {
  PhysicsRecording,
  PhysicsRequest,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { EngineJobs } from "../production-run/engine-jobs";
import { jobStepLabel, type JobProgress } from "../production-run/job-progress";
import { downloadBakeryFile } from "./file-download";
import { RobotLimits } from "./robot-limits";
import { summarizeMargins } from "@kiji-kinetics/bakery-model/bakery-margins";
import {
  SPANNER_ROBOT_IDS,
  SPANNER_ROBOT_ITEMS,
  isSpannerRobot,
  ovenRouteText,
} from "../production-run/spanner-oven-cobot";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

type Task = "table-to-rack" | "table-to-oven";
type Workcell = "separate" | "spanner-oven";
type Scenario = "nominal" | "blocked" | "unreachable" | "closed-door" | "slip";
const ROBOT_ITEMS = ROBOT_IDS.map((robot) => ({
  value: robot,
  label: ROBOTS[robot].label,
}));

const COMPARISON_TEXT = defineMessages({
  en: {
    forkClamp: "Standard fork clamp",
    blocked: "Blocked destination",
    unreachable: "Unreachable destination",
    stopped: "Comparison stopped. Completed recordings remain available.",
    robotFailed: "Robot execution failed.",
    viewRecording: "View recording",
    section: "Robot selection and comparison",
    heading: "Choose a robot",
    intro:
      "Run the same cold-tray task with a selected arm. Compare existing arms runs each arm twice. An unreachable result means the planner found no continuous path.",
    workcell: "Workcell",
    robot: "Robot",
    task: "Task",
    case: "Case",
    load: "Comparison ingredient load",
    loadNote:
      "Every selected arm receives this load. UR5e results include a chart estimate for the combined tool, tray and ingredients. Prototype masses are unmeasured. Motion completion does not establish hardware suitability.",
    runSelected: "Run selected robot",
    compare: "Compare existing arms",
    stop: "Stop comparison",
    export: "Export comparison",
    columns: {
      robot: "Robot",
      run: "Run",
      outcome: "Motion outcome",
      ingredients: "Ingredients: mass; forward / lateral",
      chart: "Load-chart estimate",
      time: "Simulated time",
      limits: "Robot limits",
      repeat: "Repeat check",
      playback: "Playback",
    },
    footnote:
      "Source inertias, flange adapters, friction and motor settings remain uncalibrated. Failed runs are diagnostics, not speed scores. Robot limits compare each move with the rated joint speeds and torques in the robot's description file. A move over a rated speed fails; a long time at a torque limit, a deep contact or a large grip slip gives a warning.",
    noChart: "No chart assessment for this arm",
    newAssessment: "Model requires a new assessment",
    margin: (kg: string) => `margin ${kg} kg`,
    baseline: "Baseline",
    matches: "Matches baseline",
    different: "Different motion",
    idle: "Shared Rust + MuJoCo engine · 2 ms timestep · Simulation only",
    running: (completed: number, total: number, robot: string) =>
      `${completed}/${total} complete · ${robot}`,
    complete:
      "Run complete. Inspect failures and assumptions before comparing results.",
  },
  ja: {
    forkClamp: "標準のフォーククランプ",
    blocked: "行き先がふさがっている",
    unreachable: "行き先に届かない",
    stopped: "比較を止めました。完了した記録は使えます。",
    robotFailed: "ロボットの実行に失敗しました。",
    viewRecording: "記録を見る",
    section: "ロボットの選択と比較",
    heading: "ロボットを選ぶ",
    intro:
      "選んだアームで同じ冷却天板の作業を実行します。「既存のアームを比較」では各アームを2回実行します。届かないという結果は、プランナーが連続した経路を見つけられなかったことを表します。",
    workcell: "ワークセル",
    robot: "ロボット",
    task: "作業",
    case: "ケース",
    load: "比較する材料の積載",
    loadNote:
      "選んだすべてのアームにこの積載をかけます。UR5e の結果には、道具、天板、材料を合わせたチャートの推定を含みます。試作品の質量は測っていません。動きが完了しても、実機に適しているとは限りません。",
    runSelected: "選んだロボットを実行",
    compare: "既存のアームを比較",
    stop: "比較を止める",
    export: "比較を書き出す",
    columns: {
      robot: "ロボット",
      run: "回",
      outcome: "動きの結果",
      ingredients: "材料: 質量; 前後 / 左右",
      chart: "積載チャートの推定",
      time: "シミュレーション時間",
      limits: "ロボットの限界",
      repeat: "再現の確認",
      playback: "再生",
    },
    footnote:
      "元の慣性、フランジアダプター、摩擦、モーターの設定は未校正です。失敗した実行は診断のためのもので、速さの点数ではありません。ロボットの限界は、各動作をロボットの記述ファイルにある関節の定格速度とトルクと比べます。定格速度を超える動作は失敗です。トルクの限界での長い時間、深い接触、大きなグリップのすべりは警告になります。",
    noChart: "このアームにはチャートの評価がありません",
    newAssessment: "モデルに新しい評価が必要です",
    margin: (kg) => `余裕 ${kg} kg`,
    baseline: "基準",
    matches: "基準と一致",
    different: "動きが違う",
    idle: "共有の Rust + MuJoCo エンジン · 2 ms 刻み · シミュレーションのみ",
    running: (completed, total, robot) =>
      `${completed}/${total} 完了 · ${robot}`,
    complete:
      "実行が完了しました。結果を比べる前に、失敗と想定を確認してください。",
  },
});

function comparisonText(): (typeof COMPARISON_TEXT)["en"] {
  return COMPARISON_TEXT[portalLanguage()];
}

type Item = Readonly<{ value: string; label: string }>;

/** The workcell, task and case items, in the Portal's language. */
function comparisonItems(): Readonly<{
  workcells: readonly Item[];
  tasks: readonly Item[];
  scenarios: readonly Item[];
}> {
  const language = portalLanguage();
  const text = COMPARISON_TEXT[language];
  const shared = PRODUCTION_TEXT[language];
  return {
    workcells: [
      { value: "separate", label: text.forkClamp },
      { value: "spanner-oven", label: shared.spannerOven },
    ],
    tasks: [
      { value: "table-to-rack", label: shared.tableToRack },
      { value: "table-to-oven", label: shared.tableToOven },
    ],
    scenarios: [
      { value: "nominal", label: shared.nominal },
      { value: "blocked", label: text.blocked },
      { value: "unreachable", label: text.unreachable },
    ],
  };
}
type Entry = Readonly<{
  robot: RobotModel;
  repetition: number;
  recording: PhysicsRecording;
  loadAssessment: RobotLoadAssessment;
}>;
type Progress =
  | Readonly<{ kind: "idle" }>
  | Readonly<{
      kind: "running";
      robot: RobotModel;
      completed: number;
      total: number;
      steps?: Readonly<{ step: number; planned: number }>;
    }>
  | Readonly<{ kind: "complete" }>
  | Readonly<{ kind: "failed"; message: string }>;
type State = Readonly<{
  massKg: string;
  forwardMm: string;
  lateralMm: string;
  robot: RobotModel;
  cell: Workcell;
  task: Task;
  scenario: Scenario;
  progress: Progress;
  entries: readonly Entry[];
}>;
type Props = Readonly<{
  runner: EngineJobs;
  open(recording: PhysicsRecording): void;
  disabled: boolean;
  active: boolean;
}>;

/**
 * Each transfer runs on a new persistent cell, as the first transfer of a
 * production run does (Refactor 16, step 5), in the page's engine worker.
 */
export class RobotComparison extends React.Component<Props, State> {
  state: State = {
    massKg: "1",
    forwardMm: "0",
    lateralMm: "0",
    robot: "fanuc-crx10ial",
    cell: "separate",
    task: "table-to-rack",
    scenario: "nominal",
    progress: { kind: "idle" },
    entries: [],
  };
  private generation = 0;

  componentDidUpdate(previous: Props): void {
    if (
      previous.active &&
      !this.props.active &&
      this.state.progress.kind === "running"
    ) {
      this.stop();
    }
  }

  componentWillUnmount(): void {
    this.cancel();
  }

  private cancel(): void {
    this.generation++;
    if (this.state.progress.kind === "running") this.props.runner.stop();
  }

  private stop(): void {
    this.cancel();
    this.setState({
      progress: {
        kind: "failed",
        message: comparisonText().stopped,
      },
    });
  }

  private chooseRobot(value: string | null): void {
    if (value !== null) this.setState({ robot: parseRobotModel(value) });
  }

  private chooseWorkcell(value: string | null): void {
    if (value === "spanner-oven") {
      this.setState((state) => ({
        cell: "spanner-oven",
        robot: isSpannerRobot(state.robot) ? state.robot : "fairino-fr10",
        task: "table-to-oven",
        scenario: state.scenario === "unreachable" ? "nominal" : state.scenario,
      }));
    } else if (value === "separate") {
      this.setState((state) => ({
        cell: "separate",
        scenario:
          state.scenario === "closed-door" || state.scenario === "slip"
            ? "nominal"
            : state.scenario,
      }));
    }
  }

  private chooseTask(value: string | null): void {
    const task = value;
    if (task === "table-to-rack" || task === "table-to-oven")
      this.setState({ task });
  }

  private chooseScenario(value: string | null): void {
    const scenario = value;
    if (
      scenario === "nominal" ||
      scenario === "blocked" ||
      scenario === "unreachable" ||
      scenario === "closed-door" ||
      scenario === "slip"
    )
      this.setState({ scenario });
  }

  private loadField(
    field: "massKg" | "forwardMm" | "lateralMm",
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const value = event.currentTarget.value;
    switch (field) {
      case "massKg":
        this.setState({ massKg: value });
        break;
      case "forwardMm":
        this.setState({ forwardMm: value });
        break;
      case "lateralMm":
        this.setState({ lateralMm: value });
        break;
      default:
        assertNever(field);
    }
  }
  private runSelected(): void {
    void this.run([this.state.robot], 1);
  }
  private compare(): void {
    void this.run(
      this.state.cell === "spanner-oven" ? SPANNER_ROBOT_IDS : ROBOT_IDS,
      2,
    );
  }

  private prepared(
    robot: RobotModel,
    task: Task,
    scenario: Scenario,
    ingredients: IngredientLoad,
    request: PhysicsRequest,
  ): Promise<boolean> {
    return Promise.resolve(
      sameIngredientLoad(request.ingredients, ingredients) &&
        request.robot === robot &&
        request.bakeryTaskId === task &&
        request.case === scenario &&
        request.layout.kind === "fixed" &&
        request.timestep === 0.002,
    );
  }

  private progress(progress: JobProgress): void {
    if (progress.stage !== "running") return;
    const steps = { step: progress.step, planned: progress.planned };
    this.setState((state) =>
      state.progress.kind === "running"
        ? { progress: { ...state.progress, steps } }
        : null,
    );
  }

  private async run(
    robots: readonly RobotModel[],
    repetitions: number,
  ): Promise<void> {
    if (
      this.props.disabled ||
      this.props.runner.running ||
      this.state.progress.kind === "running"
    )
      return;
    const generation = ++this.generation;
    const { cell, task, scenario } = this.state;
    const entries: Entry[] = [];
    this.setState({ entries: [] });
    try {
      const ingredients = parseIngredientLoad({
        massKg:
          this.state.massKg.trim() === "" ? null : Number(this.state.massKg),
        forwardMm:
          this.state.forwardMm.trim() === ""
            ? null
            : Number(this.state.forwardMm),
        lateralMm:
          this.state.lateralMm.trim() === ""
            ? null
            : Number(this.state.lateralMm),
      });
      for (const robot of robots) {
        for (let repetition = 1; repetition <= repetitions; repetition++) {
          if (generation !== this.generation) return;
          this.setState({
            progress: {
              kind: "running",
              robot,
              completed: entries.length,
              total: robots.length * repetitions,
            },
          });
          const result = await this.props.runner.execute(
            { kind: "selection", robot, cell, task, scenario, ingredients },
            this.prepared.bind(this, robot, task, scenario, ingredients),
            this.progress.bind(this),
          );
          if (generation !== this.generation) return;
          if (result.recording.kind !== "bakery-physics-recording")
            throw new Error(
              "Arm comparison requires an individual transfer recording.",
            );
          const loadAssessment = await assessRobotLoad(
            result.recording.request,
          );
          if (generation !== this.generation) return;
          entries.push({
            robot,
            repetition,
            recording: result.recording,
            loadAssessment,
          });
          this.setState({ entries: entries.slice() });
        }
      }
      this.setState({ progress: { kind: "complete" } });
    } catch (error) {
      if (generation !== this.generation) return;
      this.setState({
        progress: {
          kind: "failed",
          message:
            error instanceof Error
              ? error.message
              : comparisonText().robotFailed,
        },
      });
    }
  }

  private export(): void {
    downloadBakeryFile(
      "robot-comparison.json",
      JSON.stringify(
        {
          schemaVersion: 1,
          kind: "bakery-arm-comparison",
          conditions:
            "Same fixed pedestal, tray, clamp and destination. Model-specific nominal flange adapters and initial poses are assumptions.",
          loadAssessmentSource: UR5E_PAYLOAD_SOURCE,
          entries: this.state.entries,
        },
        null,
        2,
      ),
    );
  }

  private openRecording(recording: PhysicsRecording): void {
    this.props.open(recording);
  }

  private renderEntry(entry: Entry): React.ReactNode {
    const recording = entry.recording;
    const outcome = recording.outcome;
    const status = outcome.kind === "failed" ? outcome.reason : outcome.kind;
    const previous = this.state.entries.find(
      firstRepetition.bind(null, entry.robot),
    );
    const repeat = repeatLabel(entry, previous);
    return (
      <tr key={`${entry.robot}-${entry.repetition}`}>
        <td>{ROBOTS[entry.robot].label}</td>
        <td>{entry.repetition}</td>
        <td>{status}</td>
        <td>
          {recording.request.ingredients.massKg} kg;{" "}
          {recording.request.ingredients.forwardMm} /{" "}
          {recording.request.ingredients.lateralMm} mm
        </td>
        <td>{renderLoadAssessment(entry.loadAssessment)}</td>
        <td>{(outcome.step * recording.request.timestep).toFixed(2)} s</td>
        <td>
          <RobotLimits margins={summarizeMargins(outcome.margins)} />
        </td>
        <td>{repeat}</td>
        <td>
          <button
            type="button"
            onClick={this.openRecording.bind(this, recording)}
          >
            {comparisonText().viewRecording}
          </button>
        </td>
      </tr>
    );
  }

  render(): React.ReactNode {
    const progress = this.state.progress;
    const busy = progress.kind === "running";
    const disabled = busy || this.props.disabled;
    const isSpanner = this.state.cell === "spanner-oven";
    const items = comparisonItems();
    const robots = isSpanner ? SPANNER_ROBOT_ITEMS : ROBOT_ITEMS;
    const scenarios = isSpanner ? ovenRouteText().scenarios : items.scenarios;
    const language = portalLanguage();
    const text = COMPARISON_TEXT[language];
    const shared = PRODUCTION_TEXT[language];
    return (
      <section className="robot-comparison" aria-label={text.section}>
        <h3>{text.heading}</h3>
        <p>{text.intro}</p>
        <div className="robot-comparison-controls">
          <label>
            {text.workcell}
            <Select.Root
              items={items.workcells}
              value={this.state.cell}
              onValueChange={this.chooseWorkcell.bind(this)}
              disabled={disabled}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{items.workcells.map(renderItem)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {text.robot}
            <Select.Root
              items={robots}
              value={this.state.robot}
              onValueChange={this.chooseRobot.bind(this)}
              disabled={disabled}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{robots.map(renderItem)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {text.task}
            <Select.Root
              items={items.tasks}
              value={this.state.task}
              onValueChange={this.chooseTask.bind(this)}
              disabled={disabled || isSpanner}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{items.tasks.map(renderItem)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {text.case}
            <Select.Root
              items={scenarios}
              value={this.state.scenario}
              onValueChange={this.chooseScenario.bind(this)}
              disabled={disabled}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{scenarios.map(renderItem)}</Select.Popup>
            </Select.Root>
          </label>
        </div>
        <fieldset className="robot-comparison-controls" disabled={disabled}>
          <legend>{text.load}</legend>
          <label>
            {shared.ingredientMass}
            <input
              type="number"
              min="0"
              max="4"
              step="any"
              value={this.state.massKg}
              onChange={this.loadField.bind(this, "massKg")}
            />
          </label>
          <label>
            {shared.forwardOffset}
            <input
              type="number"
              min="-100"
              max="100"
              step="1"
              value={this.state.forwardMm}
              onChange={this.loadField.bind(this, "forwardMm")}
            />
          </label>
          <label>
            {shared.lateralOffset}
            <input
              type="number"
              min="-60"
              max="60"
              step="1"
              value={this.state.lateralMm}
              onChange={this.loadField.bind(this, "lateralMm")}
            />
          </label>
          <p>{text.loadNote}</p>
        </fieldset>
        <div className="robot-comparison-actions">
          <button
            type="button"
            disabled={disabled}
            onClick={this.runSelected.bind(this)}
          >
            {text.runSelected}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={this.compare.bind(this)}
          >
            {text.compare}
          </button>
          {busy && (
            <button type="button" onClick={this.stop.bind(this)}>
              {text.stop}
            </button>
          )}
          <button
            type="button"
            disabled={this.state.entries.length === 0 || busy}
            onClick={this.export.bind(this)}
          >
            {text.export}
          </button>
        </div>
        <p role="status">{progressLabel(progress)}</p>
        {this.state.entries.length > 0 && (
          <div className="robot-comparison-results">
            <table>
              <thead>
                <tr>
                  <th>{text.columns.robot}</th>
                  <th>{text.columns.run}</th>
                  <th>{text.columns.outcome}</th>
                  <th>{text.columns.ingredients}</th>
                  <th>{text.columns.chart}</th>
                  <th>{text.columns.time}</th>
                  <th>{text.columns.limits}</th>
                  <th>{text.columns.repeat}</th>
                  <th>{text.columns.playback}</th>
                </tr>
              </thead>
              <tbody>
                {this.state.entries.map(this.renderEntry.bind(this))}
              </tbody>
            </table>
          </div>
        )}
        <p>{text.footnote}</p>
      </section>
    );
  }
}

function renderItem(
  item: Readonly<{ value: string; label: string }>,
): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

function renderLoadAssessment(
  assessment: RobotLoadAssessment,
): React.ReactNode {
  if (assessment.kind === "unassessed")
    return (
      <span>
        {robotLoadLabel(assessment)} ·{" "}
        {assessment.reason === "unsupported-robot"
          ? comparisonText().noChart
          : comparisonText().newAssessment}
      </span>
    );
  return (
    <span>
      {robotLoadLabel(assessment)} ·{" "}
      {comparisonText().margin(assessment.chartMarginKg.toFixed(2))}
    </span>
  );
}
function firstRepetition(robot: RobotModel, entry: Entry): boolean {
  return entry.robot === robot && entry.repetition === 1;
}
function sameMotion(
  first: PhysicsRecording,
  second: PhysicsRecording,
): boolean {
  return (
    JSON.stringify([first.samples, first.events, first.outcome]) ===
    JSON.stringify([second.samples, second.events, second.outcome])
  );
}

function repeatLabel(entry: Entry, previous: Entry | undefined): string {
  const text = comparisonText();
  if (entry.repetition === 1) return text.baseline;
  if (previous && sameMotion(previous.recording, entry.recording))
    return text.matches;
  return text.different;
}

function progressLabel(progress: Progress): string {
  const text = comparisonText();
  switch (progress.kind) {
    case "idle":
      return text.idle;
    case "running":
      return `${text.running(progress.completed, progress.total, ROBOTS[progress.robot].label)}${jobStepLabel(progress.steps, portalLanguage())}`;
    case "complete":
      return text.complete;
    case "failed":
      return progress.message;
    default:
      return assertNever(progress);
  }
}
