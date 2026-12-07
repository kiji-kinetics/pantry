import React from "react";
import {
  parsePersistentCell,
  parsePersistentPhysicsScene,
  type PersistentPhysicsMotion,
  type PersistentPhysicsScene,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { openSaved } from "@kiji-kinetics/production-simulation";
import { ovenOperation } from "@kiji-kinetics/production-simulation/runs/oven-live-physics";
import {
  OvenRecordings,
  type RecordingArchive,
} from "@kiji-kinetics/production-simulation/runs/oven-recordings";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Select } from "@kiji-kinetics/ui/select";
import { ComposedCellScene } from "../spatial/composed-cell-scene";
import { samplePhysics } from "../spatial/physics-model";
import { RecordedCellScene } from "../spatial/recorded-cell-scene";

const MESSAGES = defineMessages({
  en: {
    section: "Recording of the server run",
    loading: "Loading the recording…",
    failed: "The recording could not be read.",
    noOperation: "This run recorded no robot operation.",
    operation: "Robot operation",
    operationItem: (index: number, name: string) => `${index}. ${name}`,
    skill: {
      "oven-loading": "Tray into the oven",
      "oven-retrieval": "Tray out of the oven",
      "rack-transfer": "Tray onto the rack",
    },
    play: "Play",
    pause: "Pause",
    restart: "From the start",
    time: (seconds: number, duration: number) =>
      `${seconds.toFixed(1)} / ${duration.toFixed(1)} s`,
    position: "Time in the operation",
    unavailable:
      "3D is not available in this browser. The steps and times of the run stay valid.",
  },
  ja: {
    section: "サーバー実行の記録",
    loading: "記録を読み込み中…",
    failed: "記録を読み込めませんでした。",
    noOperation: "この実行にはロボット作業の記録がありません。",
    operation: "ロボット作業",
    operationItem: (index, name) => `${index}. ${name}`,
    skill: {
      "oven-loading": "トレイをオーブンへ",
      "oven-retrieval": "トレイをオーブンから",
      "rack-transfer": "トレイをラックへ",
    },
    play: "再生",
    pause: "一時停止",
    restart: "最初から",
    time: (seconds, duration) =>
      `${seconds.toFixed(1)} / ${duration.toFixed(1)} 秒`,
    position: "作業内の時刻",
    unavailable:
      "このブラウザでは3D表示を利用できません。実行の手順と時間は有効です。",
  },
});

/**
 * Where a player reads the stored run of a server job: its document, the
 * scene of each robot cell, and each artifact by its digest.
 */
export type JobRecordingSource = Readonly<{
  read(): Promise<Readonly<{ document: unknown; scenes: readonly unknown[] }>>;
  readArtifact(digest: string): Promise<string>;
}>;

type Loaded = Readonly<{
  archive: RecordingArchive;
  scenes: ReadonlyMap<string, PersistentPhysicsScene>;
  /** Each robot operation of the run, in the order of its start. */
  operations: readonly Readonly<{
    task: string;
    cell: string;
    skill: string;
  }>[];
}>;

type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; loaded: Loaded }>;

async function load(source: JobRecordingSource): Promise<Loaded> {
  const stored = await source.read();
  const opened = await openSaved(stored.document);
  if (!opened.ok) throw new Error("The stored run is not a saved run.");
  const document = opened.value;
  const scenes = new Map<string, PersistentPhysicsScene>();
  for (const raw of stored.scenes) {
    if (!isRecord(raw)) continue;
    const cell = parsePersistentCell(raw.cell);
    if (cell === null) continue;
    scenes.set(
      cell.cellId,
      parsePersistentPhysicsScene(cell, raw.setup, raw.robotGlbSha256),
    );
  }
  const operations = [];
  for (const event of document.state.events) {
    if (event.kind !== "task-started" || event.attempt === null) continue;
    const task = String(event.task);
    const { cell, skill } = ovenOperation(document.state, task);
    if (scenes.has(cell)) operations.push({ task, cell, skill });
  }
  return {
    archive: { document, readArtifact: source.readArtifact },
    scenes,
    operations,
  };
}

function fixed(value: number): string {
  return value.toFixed(6);
}

/** The samples of one operation, and the scene of the cell that ran it. */
type Playback = Readonly<{
  motion: PersistentPhysicsMotion;
  cellScene: PersistentPhysicsScene;
}>;

type CellScene = RecordedCellScene | ComposedCellScene;

/**
 * The scene of one cell. A workcell that the engine composed at runtime
 * (Plan 107, Phase 5) has its parts where its layout puts them; each other
 * cell has the model of the workcell scenes.
 */
function makeScene(view: HTMLElement, playback: Playback): CellScene {
  const { cell } = playback.cellScene;
  return cell.fixture === "persistent-composed/1"
    ? new ComposedCellScene(view, cell.workcell, cell.ingredients.massKg)
    : new RecordedCellScene(view, playback.motion);
}

/** The speed of the playback against the recorded time. */
const SPEED = 4;
const STEP_SECONDS = 0.002;

/**
 * Plays the recording of a server MuJoCo job (Plan 107, Phase 4): one robot
 * operation at a time, from the stored samples. It starts no engine.
 */
export function JobRecordingPlayer(
  props: Readonly<{ source: JobRecordingSource }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [state, setState] = React.useState<State>({ kind: "loading" });
  const [task, setTask] = React.useState<string | null>(null);
  const [playback, setPlayback] = React.useState<Playback | null>(null);
  const motion = playback?.motion ?? null;
  const [seconds, setSeconds] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [unavailable, setUnavailable] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const view = React.useRef<HTMLDivElement>(null);
  const scene = React.useRef<Readonly<{
    cellId: string;
    drawn: CellScene;
  }> | null>(null);
  const recordings = React.useRef(new OvenRecordings());

  React.useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    load(props.source).then(
      (loaded) => {
        if (!current) return;
        setState({ kind: "ready", loaded });
        setTask(loaded.operations[0]?.task ?? null);
      },
      () => {
        if (current) setState({ kind: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, [props.source]);

  // The samples of the chosen operation.
  React.useEffect(() => {
    if (state.kind !== "ready" || task === null) return undefined;
    const operation = state.loaded.operations.find(
      (item) => item.task === task,
    );
    const cellScene =
      operation === undefined
        ? undefined
        : state.loaded.scenes.get(operation.cell);
    if (cellScene === undefined) return undefined;
    let current = true;
    setPlayback(null);
    setPlaying(false);
    setSeconds(0);
    recordings.current.operation(state.loaded.archive, cellScene, task).then(
      (operationPlayback) => {
        if (current)
          setPlayback({ motion: operationPlayback.motion, cellScene });
      },
      () => {
        if (current) setState({ kind: "failed" });
      },
    );
    return () => {
      current = false;
    };
  }, [state, task]);

  // One scene for each cell: the samples of another operation of the cell
  // replace the samples on show, and an operation of another cell gets the
  // scene of that cell.
  React.useEffect(() => {
    if (playback === null || view.current === null) return;
    const { cellId } = playback.cellScene.cell;
    if (scene.current?.cellId !== cellId) {
      scene.current?.drawn.dispose();
      scene.current = null;
      setReady(false);
      try {
        const drawn = makeScene(view.current, playback);
        scene.current = { cellId, drawn };
        drawn.load().then(
          () => {
            if (scene.current?.drawn === drawn) setReady(true);
          },
          () => setUnavailable(true),
        );
      } catch {
        // The browser gives no WebGL context.
        setUnavailable(true);
        return;
      }
    }
    scene.current.drawn.setFrame({ motion: playback.motion, seconds: 0 });
  }, [playback]);
  // The carriers and the door as the scene draws them and as the samples
  // record them, for a check that the two agree.
  React.useEffect(() => {
    const element = view.current;
    const drawn = scene.current?.drawn;
    if (element === null || motion === null || !ready || drawn === undefined)
      return;
    const sample = samplePhysics(motion, seconds);
    element.dataset.carrier = drawn.carrierPosition().map(fixed).join(",");
    element.dataset.recordedCarrier = sample.tray
      .slice(0, 3)
      .map(fixed)
      .join(",");
    if (!(drawn instanceof ComposedCellScene)) return;
    // Each carrier slot that holds a carrier, by its position.
    const slots = sample.carriers ?? [sample.tray];
    const positions = slots.map(
      (_, slot) =>
        drawn
          .partPose(`carrier/${slot + 1}`)
          ?.slice(0, 3)
          .map(fixed) ?? null,
    );
    element.dataset.carriers = JSON.stringify(positions);
    element.dataset.recordedCarriers = JSON.stringify(
      slots.map((pose, slot) =>
        positions[slot] === null ? null : pose.slice(0, 3).map(fixed),
      ),
    );
    element.dataset.door = fixed(drawn.doorAngle() ?? 0);
    element.dataset.recordedDoor = fixed(sample.door ?? drawn.doorAngle() ?? 0);
  }, [motion, ready, seconds]);
  React.useEffect(
    () => () => {
      scene.current?.drawn.dispose();
      scene.current = null;
    },
    [],
  );

  const duration =
    motion === null
      ? 0
      : (motion.endStep - motion.samples[0].step) * STEP_SECONDS;
  const seek = React.useCallback(
    (next: number) => {
      if (motion === null) return;
      const clamped = Math.max(0, Math.min(duration, next));
      setSeconds(clamped);
      scene.current?.drawn.setFrame({ motion, seconds: clamped });
    },
    [duration, motion],
  );

  React.useEffect(() => {
    if (!playing || motion === null) return undefined;
    let last = performance.now();
    let at = seconds;
    const timer = setInterval(() => {
      const now = performance.now();
      at = Math.min(duration, at + ((now - last) / 1000) * SPEED);
      last = now;
      seek(at);
      if (at >= duration) setPlaying(false);
    }, 100);
    return () => clearInterval(timer);
    // The interval reads the time at its start; a seek while playing restarts it.
  }, [playing, motion, duration]);

  if (state.kind === "loading") return <p role="status">{text.loading}</p>;
  if (state.kind === "failed") return <p role="alert">{text.failed}</p>;
  const { operations } = state.loaded;
  if (operations.length === 0) return <p role="status">{text.noOperation}</p>;
  const items = operations.map((operation, index) => ({
    value: operation.task,
    // A person reads what the arm does; the task id stays the value.
    label: text.operationItem(
      index + 1,
      Object.hasOwn(text.skill, operation.skill)
        ? text.skill[operation.skill as keyof typeof text.skill]
        : operation.task,
    ),
  }));
  return (
    <section aria-label={text.section} className="job-recording-player">
      <label htmlFor="job-recording-operation">{text.operation}</label>
      <Select.Root
        items={items}
        value={task}
        onValueChange={(value) => {
          if (value !== null) setTask(value);
        }}
      >
        <Select.Trigger
          id="job-recording-operation"
          aria-label={text.operation}
        >
          <Select.Value />
        </Select.Trigger>
        <Select.ItemsPopup items={items} />
      </Select.Root>
      <div
        className="job-recording-viewport"
        data-operation={task ?? ""}
        data-seconds={seconds.toFixed(3)}
        ref={view}
      />
      {unavailable && <p role="status">{text.unavailable}</p>}
      <div className="job-recording-controls">
        <Button
          type="button"
          variant="secondary"
          disabled={motion === null}
          onClick={() => {
            if (!playing && seconds >= duration) seek(0);
            setPlaying(!playing);
          }}
        >
          {playing ? text.pause : text.play}
        </Button>
        <Button
          type="button"
          variant="link"
          disabled={motion === null}
          onClick={() => {
            setPlaying(false);
            seek(0);
          }}
        >
          {text.restart}
        </Button>
        <input
          type="range"
          aria-label={text.position}
          min={0}
          max={duration}
          step={0.1}
          value={seconds}
          disabled={motion === null}
          onChange={(event) => {
            setPlaying(false);
            seek(Number(event.target.value));
          }}
        />
        <output>{text.time(seconds, duration)}</output>
      </div>
    </section>
  );
}
