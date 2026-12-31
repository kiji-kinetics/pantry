import React from "react";
import { createPortal } from "react-dom";
import { X, Play, Pause, RotateCcw } from "lucide-react";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RecipeAuthorForm, RecipeChoice } from "../shared/recipe-form";
import { ENGINE_LIMIT_MS } from "../execution-client";
import { runExchange, type Frame, type Scenario, type Status } from "./run";
import type { Camera, OverheadScene } from "./scene.mjs";
import "./exchange.css";

const MESSAGES = defineMessages({
  en: {
    title: "Two-arm overhead gantry",
    equipment: "2 FR10 arms · MuJoCo 4.0",
    millimetres: "mm",
    intro:
      "Two FR10 arms share a rail and exchange three-pie trays at one oven. Run the 39.5-second cycle in this browser.",
    case: "Simulation",
    run: "Run exchange",
    close: "Close",
    stop: "Stop and close",
    play: "Play",
    pause: "Pause",
    replay: "Replay",
    seek: "Replay time",
    slow: "Quarter speed",
    scenarios: {
      exchange: "Oven exchange",
      "heavy-tray": "Heavy fresh tray · 3.08 kg",
      "missed-pickup": "Tray 2 mm too deep",
      "missed-latch": "Missed door latch",
      "missing-rack": "Missing cooling rack",
      "wrist-conflict": "Wrist collision",
    },
    cameras: {
      follow: "Follow",
      loader: "Loader",
      unloader: "Unloader",
      overview: "Overview",
      mouth: "Oven",
      rack: "Rack",
      latch: "Latch",
      overhead: "Top",
    },
    starting: "Loading the workcell…",
    running: "Simulating",
    completed: "Exchange complete",
    stopped: "Simulation stopped",
    wristContact: "Collision between the loader and unloader wrists",
    missedTray: "The unloader missed the baked tray tab",
    missedLatch: "The loader missed the latch tab",
    failed: "Simulation unavailable",
    timeout: "The engine timed out.",
    clearance: "Minimum arm clearance",
    unsupported:
      "The destination cannot support the tray. The jaws stayed closed.",
    weakGrip: "The pads did not establish a stable grip.",
    gap: "Gap",
    pads: "Squeeze",
    padHint: "Force along each jaw’s closing axis",
    travel: "Compression",
    lift: "Lift",
    liftHint: "Vertical force from both pads on the tray",
    assist: "Assist",
    assistHint: "Vertical force the arm applies to compensate for the load",
    shelf: "Oven rails",
    rack: "Rack",
    newtons: "N",
    tilt: "Tilt",
    error: "Placement error",
    door: "Door",
    sim: "Simulation only · Estimated drive and contact parameters",
  },
  ja: {
    title: "天井ガントリーの2台連動",
    equipment: "FR10 2台 · MuJoCo 4.0",
    millimetres: "mm",
    intro:
      "1本のレールを共有するFR10がパイ3個ずつの天板を入れ替えます。39.5秒の動作をこのブラウザーで計算します。",
    case: "シミュレーション",
    run: "入れ替えを実行",
    close: "閉じる",
    stop: "停止して閉じる",
    play: "再生",
    pause: "一時停止",
    replay: "もう一度再生",
    seek: "再生時間",
    slow: "4分の1倍速",
    scenarios: {
      exchange: "天板の入れ替え",
      "heavy-tray": "重い天板（焼成前 3.08 kg）",
      "missed-pickup": "天板が奥に2 mmずれた場合",
      "missed-latch": "取っ手の把持失敗",
      "missing-rack": "冷却ラックなし",
      "wrist-conflict": "手首の衝突",
    },
    cameras: {
      follow: "追従",
      loader: "投入側",
      unloader: "取出側",
      overview: "全体",
      mouth: "オーブン",
      rack: "ラック",
      latch: "取っ手",
      overhead: "上面",
    },
    starting: "設備を読み込み中…",
    running: "計算中",
    completed: "入れ替え完了",
    stopped: "シミュレーション停止",
    wristContact: "投入側と取出側の手首が衝突しました",
    missedTray: "取出側が焼成済みの天板のタブをつかめませんでした",
    missedLatch: "投入側が扉の取っ手をつかめませんでした",
    failed: "実行できません",
    timeout: "計算がタイムアウトしました。",
    clearance: "アーム間の最小距離",
    unsupported:
      "天板を支える面がないため、グリッパーを閉じたまま停止しました。",
    weakGrip: "両側の把持力が安定しませんでした。",
    gap: "開き幅",
    pads: "把持力",
    padHint: "左右のパッドが閉じる方向の力",
    travel: "圧縮量",
    lift: "持ち上げ力",
    liftHint: "両パッドが天板に加える鉛直方向の力",
    assist: "荷重補償",
    assistHint: "荷重を補うためにアームが加える鉛直方向の力",
    shelf: "炉内レール",
    rack: "ラック",
    newtons: "N",
    tilt: "傾き",
    error: "位置の誤差",
    door: "扉",
    sim: "シミュレーションのみ · 駆動と接触の設定値は推定です",
  },
});
type Text = typeof MESSAGES.en;
type Props = { scenario: Scenario; text: Text; close(): void };
type State = {
  status: Status;
  time: number;
  playing: boolean;
  slow: boolean;
  view: Camera | null;
};
const views: readonly Camera[] = [
  "follow",
  "overview",
  "loader",
  "unloader",
  "latch",
  "mouth",
  "rack",
  "overhead",
];
const scenarios: readonly Scenario[] = [
  "exchange",
  "heavy-tray",
  "missed-latch",
  "missed-pickup",
  "missing-rack",
  "wrist-conflict",
];

function option(text: Text, value: Scenario) {
  return { value, label: text.scenarios[value] };
}
export function OverheadExchange() {
  const text = useMessages(MESSAGES);
  const [scenario, choose] = React.useState<Scenario>("exchange");
  const [open, toggle] = React.useState(false);
  return (
    <>
      <RecipeAuthorForm
        text={{ label: text.title, notes: [text.intro], prepare: text.run }}
        submit={start.bind(null, toggle)}
      >
        <RecipeChoice<Scenario>
          label={text.case}
          value={scenario}
          items={scenarios.map(option.bind(null, text))}
          choose={choose}
        />
      </RecipeAuthorForm>
      {open &&
        createPortal(
          <Viewer
            text={text}
            scenario={scenario}
            close={toggle.bind(null, false)}
          />,
          document.body,
        )}
    </>
  );
}
function start(
  toggle: (show: boolean) => void,
  event: React.FormEvent<HTMLFormElement>,
) {
  event.preventDefault();
  toggle(true);
}

function explanation(text: Text, reason: string) {
  switch (reason) {
    case "Collision: loader_wrist2_link__collision / unloader_wrist2_link__collision":
      return text.wristContact;
    case "Missed tray tab":
      return text.missedTray;
    case "Tray not supported at release":
      return text.unsupported;
    case "Grip force not established":
      return text.weakGrip;
    case "Missed latch tab":
      return text.missedLatch;
    default:
      return reason;
  }
}

function transportAction(text: Text, playing: boolean, ended: boolean) {
  if (playing) return { label: text.pause, Icon: Pause };
  if (ended) return { label: text.replay, Icon: RotateCcw };
  return { label: text.play, Icon: Play };
}

function result(text: Text, status: Status): string {
  switch (status.kind) {
    case "starting":
      return text.starting;
    case "running":
      return text.running + " · " + Math.floor(status.fraction * 100) + "%";
    case "completed":
      return text.completed;
    case "failed":
      return text.failed + " · " + status.reason;
    case "stopped":
      return (
        text.stopped +
        " · " +
        status.seconds.toFixed(2) +
        " s · " +
        explanation(text, status.reason)
      );
    default:
      return assertNever(status);
  }
}

function ArmReadings({
  frame,
  side,
  text,
}: {
  frame: Frame;
  side: "loader" | "unloader";
  text: Text;
}) {
  const arm = frame[side];
  const [left, right] = arm.compression;
  const gap = 76 - 1000 * (arm.jaws[0] + arm.jaws[1] - left - right);
  const destination = side === "loader" ? text.shelf : text.rack;
  return (
    <div className="overhead-arm">
      <strong>{text.cameras[side]}</strong>
      <span>
        {text.gap}{" "}
        <b>
          {gap.toFixed(1)} {text.millimetres}
        </b>
      </span>
      <span title={text.padHint}>
        {text.pads}{" "}
        <b>
          {arm.padForceN[0].toFixed(0)} / {arm.padForceN[1].toFixed(0)}{" "}
          {text.newtons}
        </b>
      </span>
      <span>
        {text.travel}{" "}
        <b>
          {(1000 * Math.max(0, left)).toFixed(2)} /{" "}
          {(1000 * Math.max(0, right)).toFixed(2)} {text.millimetres}
        </b>
      </span>
      <span>
        {text.tilt} <b>{arm.tilt.toFixed(2)}°</b>
      </span>
      <span title={text.liftHint}>
        {text.lift}{" "}
        <b>
          {(Math.round(arm.liftN * 10) / 10).toFixed(1)} {text.newtons}
        </b>
      </span>
      <span title={text.assistHint}>
        {text.assist}{" "}
        <b>
          {arm.assistN.toFixed(1)} {text.newtons}
        </b>
      </span>
      <span>
        {destination}{" "}
        <b>
          {arm.supportForceN.toFixed(1)} {text.newtons}
        </b>
      </span>
    </div>
  );
}

class Viewer extends React.Component<Props, State> {
  state: State = {
    status: { kind: "starting" },
    time: 0,
    playing: true,
    slow: false,
    view:
      (this.props.scenario === "exchange" ||
        this.props.scenario === "heavy-tray") &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "follow"
        : "overview",
  };
  private dialog = React.createRef<HTMLDialogElement>();
  private container = React.createRef<HTMLDivElement>();
  private scene: OverheadScene | null = null;
  private frames: Frame[] = [];
  private abort: AbortController | null = null;
  private raf = 0;
  private timeout = 0;
  private last = 0;

  componentDidMount() {
    this.dialog.current?.showModal();
    window.addEventListener("resize", this.refit);
    const job = new AbortController();
    this.abort = job;
    this.timeout = window.setTimeout(this.expired, ENGINE_LIMIT_MS);
    void this.open(job);
  }
  componentWillUnmount() {
    window.removeEventListener("resize", this.refit);
    this.abort?.abort();
    window.clearTimeout(this.timeout);
    cancelAnimationFrame(this.raf);
    this.scene?.dispose();
    this.dialog.current?.close();
  }
  private async open(job: AbortController) {
    try {
      const { OverheadScene } = await import("./scene.mjs");
      if (job.signal.aborted || !this.container.current) return;
      this.scene = new OverheadScene(this.container.current, {
        scenario: this.props.scenario,
        hz: 100,
        frames: this.frames,
      });
      await this.scene.load();
      if (job.signal.aborted) return;
      this.refit();
      await runExchange(
        this.props.scenario,
        job.signal,
        this.frames,
        this.receive,
      );
    } catch (error) {
      if (!job.signal.aborted)
        this.receive({
          kind: "failed",
          reason: errorMessage(error, this.props.text.failed),
        });
    } finally {
      if (this.abort === job) window.clearTimeout(this.timeout);
    }
  }
  private expired = () => {
    this.abort?.abort();
    this.receive({ kind: "failed", reason: this.props.text.timeout });
  };
  private receive = (status: Status) => {
    if (status.kind === "failed" || status.kind === "stopped") {
      this.pause();
      this.display(this.end());
    }
    if (this.state.status.kind === "starting" && status.kind === "running") {
      this.display(0);
    }
    this.setState({ status });
    if (
      this.frames.length &&
      this.state.playing &&
      !this.raf &&
      // Keep two half-second batches in reserve when the solver falls behind.
      (status.kind === "completed" ||
        (status.kind === "running" && this.end() - this.state.time >= 1))
    ) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  };
  private end() {
    return Math.max(0, this.frames.length - 1) / 100;
  }
  private display(time: number) {
    if (!this.frames.length) return;
    this.scene?.setFrame({ time });
    this.setState({ time });
  }
  private pause() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.setState({ playing: false });
  }
  private tick = (now: number) => {
    const elapsed = Math.max(0, Math.min(100, now - this.last)) / 1000;
    const rate = this.state.slow ? 0.25 : 1;
    const time = Math.min(this.end(), this.state.time + elapsed * rate);
    this.last = now;
    this.display(time);
    this.raf = 0;
    if (time >= this.end() && this.state.status.kind !== "running") {
      this.pause();
      return;
    }
    if (time < this.end()) this.raf = requestAnimationFrame(this.tick);
  };
  private toggle = () => {
    if (this.state.playing) {
      this.pause();
      return;
    }
    if (this.state.time >= this.end()) this.display(0);
    this.setState({ playing: true });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  };
  private toggleSpeed = () => {
    this.setState({ slow: !this.state.slow });
  };
  private seek = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.pause();
    this.display(event.currentTarget.valueAsNumber);
  };
  private refit = () => {
    this.scene?.setCameraPreset(this.state.view);
  };
  private freeCamera = () => {
    if (this.state.view === null) return;
    this.scene?.setCameraPreset(null);
    this.setState({ view: null });
  };
  private camera = (view: Camera) => {
    this.scene?.setCameraPreset(view);
    this.setState({ view });
  };
  private viewButton = (view: Camera) => (
    <button
      type="button"
      key={view}
      aria-pressed={this.state.view === view}
      onClick={this.camera.bind(this, view)}
    >
      {this.props.text.cameras[view]}
    </button>
  );
  render() {
    const { text, scenario, close } = this.props;
    const { time, status, playing } = this.state;
    const frame = this.frames[Math.round(time * 100)];
    const report = status.kind === "completed" ? status.report : null;
    const active = status.kind === "running" || status.kind === "starting";
    const ended = time >= this.end() && !active;
    const { label, Icon } = transportAction(text, playing, ended);
    return (
      <dialog
        className="overhead-view"
        ref={this.dialog}
        aria-label={text.title}
        onCancel={close}
      >
        <header>
          <div>
            <small>{text.equipment}</small>
            <h2>{text.scenarios[scenario]}</h2>
          </div>
          {frame && <nav>{views.map(this.viewButton)}</nav>}
          <button
            type="button"
            aria-label={active ? text.stop : text.close}
            title={active ? text.stop : text.close}
            onClick={close}
          >
            <X size={19} />
          </button>
        </header>
        <div
          className="overhead-stage"
          ref={this.container}
          onPointerDownCapture={this.freeCamera}
          onWheelCapture={this.freeCamera}
        />
        <footer>
          <div
            className="overhead-result"
            role="status"
            data-state={status.kind}
          >
            {result(text, status)}
          </div>
          {active && (
            <progress
              max={1}
              value={status.kind === "running" ? status.fraction : 0}
              aria-label={text.running}
            />
          )}
          {frame && (
            <div className="overhead-readings">
              <span>
                {text.door}{" "}
                <b>{Math.abs((frame.oven[0] * 180) / Math.PI).toFixed(1)}°</b>
              </span>
              {report && (
                <>
                  <span>
                    {text.clearance}{" "}
                    <b>
                      {report.minArmDistanceMm.toFixed(1)} {text.millimetres}
                    </b>
                  </span>
                  <span>
                    {text.error}{" "}
                    <b>
                      {report.loader.placementErrorMm.toFixed(2)} /{" "}
                      {report.unloader.placementErrorMm.toFixed(2)}{" "}
                      {text.millimetres}
                    </b>
                  </span>
                </>
              )}
              <div className="overhead-grips">
                <ArmReadings frame={frame} side="loader" text={text} />
                <ArmReadings frame={frame} side="unloader" text={text} />
              </div>
            </div>
          )}
          {this.end() > 0 && (
            <div className="overhead-playback">
              <button type="button" onClick={this.toggle} aria-label={label}>
                <Icon size={17} /> {label}
              </button>
              <button
                type="button"
                className="overhead-slow"
                aria-pressed={this.state.slow}
                aria-label={text.slow}
                title={text.slow}
                onClick={this.toggleSpeed}
              >
                ¼×
              </button>
              <input
                type="range"
                min={0}
                max={this.end()}
                step={0.01}
                value={time}
                onChange={this.seek}
                aria-label={text.seek}
              />
              <output>
                {time.toFixed(1)} / {this.end().toFixed(1)} s
              </output>
            </div>
          )}
          <small>{text.sim}</small>
        </footer>
      </dialog>
    );
  }
}
