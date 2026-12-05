import { HUMAN_CELL_TRANSFER } from "@kiji-kinetics/production-simulation/recipes/bakery/human-cell-transfer";
import {
  resourceInstance,
  type CellId,
} from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-instances";
import React from "react";
import { PlaybackCursor } from "./playback-cursor";
import { batchTimeline } from "@kiji-kinetics/production-simulation/simulator/demo";
import {
  clock,
  humanResource,
  taskAt,
  workerTasks,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  type Batch,
  type HumanId,
  type HumanResource,
  type Interval,
  type Run,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { outageResourceName } from "@kiji-kinetics/production-simulation/recipes/bakery/run-faults";
import {
  intervalSelected,
  selectionContext,
  type Selection,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { batchName, describeStep } from "./shift-words";
import { taskStatusLabel } from "./docks/shared";

const MESSAGES = defineMessages({
  en: {
    allocations: (name: string) => `${name} allocations`,
    waiting: "Waiting",
    transfer: "Transfer",
    buffer: (material: string, held: boolean) =>
      `${material}: one-slot buffer reserved${held ? "; transfer failed, location uncertain" : " (assumed transfer)"}`,
    bufferAllocations: "Transfer buffer allocations",
    bufferName: "Buffer · 1 tray",
    interval: (
      who: string,
      step: string,
      from: string,
      to: string,
      status: string,
    ) => `${who}: ${step}. ${from}–${to}. ${status}.`,
    step: (batch: string, step: number) => `${batch} step ${step}`,
    phase: {
      transfer: "human transfer",
      stage: "staging",
      clear: "clearance",
    } as Readonly<Record<string, string>>,
    failedHeld: (task: string, at: string) =>
      `${task} failed at ${at}; held until recovery.`,
    failedRecovered: (task: string, at: string, until: string) =>
      `${task} failed at ${at}; recovery assumed until ${until}.`,
    recovery: "Recovery",
    held: "Held",
    outage: (resource: string, from: string, to: string) =>
      `${resource} unavailable ${from}–${to}.`,
  },
  ja: {
    allocations: (name) => `${name}の割り当て`,
    waiting: "待ち",
    transfer: "移動",
    buffer: (material, held) =>
      `${material}: 1枠の仮置きを予約${held ? "。移動に失敗し、場所は不明です" : " (移動を想定)"}`,
    bufferAllocations: "仮置きの割り当て",
    bufferName: "仮置き · 天板1枚",
    interval: (who, step, from, to, status) =>
      `${who}: ${step}。${from}–${to}。${status}。`,
    step: (batch, step) => `${batch} ステップ${step}`,
    phase: {
      transfer: "人による移動",
      stage: "準備",
      clear: "片付け",
    },
    failedHeld: (task, at) =>
      `${task}が${at}に失敗しました。復旧まで止まります。`,
    failedRecovered: (task, at, until) =>
      `${task}が${at}に失敗しました。${until}に復旧する想定です。`,
    recovery: "復旧",
    held: "停止",
    outage: (resource, from, to) => `${resource}は${from}–${to}に使えません。`,
  },
});

function timelineWords(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

type TrackProps = {
  readonly run: Run;
  readonly batch: Batch;
  readonly selection: Selection;
  readonly time: number;
  readonly onSelect: (selection: Selection) => void;
  readonly onSeek: (interval: Interval) => void;
};

export function TimelineTrack(props: TrackProps): React.ReactNode {
  const { run, batch, selection, time, onSelect, onSeek } = props;
  const selected =
    selectionContext(run, selection, time).batch?.id === batch.id;
  const intervals = React.useMemo(batchTimeline.bind(null, run, batch.id), [
    run,
    batch.id,
  ]);
  return (
    <div className="workflow-track">
      <button
        aria-pressed={selected}
        onClick={onSelect.bind(null, { kind: "batch", id: batch.id })}
      >
        {batchName(run, batch.id)}
      </button>
      <div className="workflow-lane">
        {intervals.map(renderInterval.bind(null, run, selection, time, onSeek))}
        <PlaybackCursor end={run.end} />
      </div>
    </div>
  );
}

export function WorkerTimelineTrack(
  props: Readonly<{
    run: Run;
    resource: HumanResource;
    time: number;
    selection: Selection;
    onSelect: TrackProps["onSelect"];
    onSeek: TrackProps["onSeek"];
  }>,
): React.ReactNode {
  const { run, resource, time, selection, onSelect, onSeek } = props;
  const tasks = React.useMemo(workerTasks.bind(null, run, resource.id), [
    run,
    resource.id,
  ]);
  return (
    <div
      className="workflow-track"
      role="group"
      aria-label={timelineWords().allocations(resource.name)}
    >
      <button
        className="workflow-resource-name"
        aria-pressed={
          selection.kind === "resource" && selection.id === resource.id
        }
        onClick={onSelect.bind(null, { kind: "resource", id: resource.id })}
      >
        {resource.name}
      </button>
      <div className="workflow-lane">
        {tasks.map(renderInterval.bind(null, run, selection, time, onSeek))}
        {workerHolds(run, resource.id).map(renderHold.bind(null, run.end))}
        {outageBar(run, resource.id === run.faults.outage?.resource)}
        <PlaybackCursor end={run.end} />
      </div>
    </div>
  );
}

function renderInterval(
  run: Run,
  selection: Selection,
  time: number,
  onSeek: TrackProps["onSeek"],
  interval: Interval,
): React.ReactNode {
  const selected = intervalSelected(selection, interval);
  const current = selected && time >= interval.start && time < interval.end;
  const executor =
    interval.kind !== "wait" && interval.attended
      ? `${humanResource(run, interval.executor).name} · `
      : "";
  const words = timelineWords();
  const status =
    interval.kind === "wait"
      ? words.waiting
      : portalLanguage() === "en"
        ? taskAt(run, interval, time).kind
        : taskStatusLabel(taskAt(run, interval, time).kind);
  const label = words.interval(
    `${executor}${batchName(run, interval.batch)}`,
    describeStep(interval),
    clock(interval.start),
    clock(Math.min(run.end, interval.end)),
    status,
  );
  return (
    <TimelineInterval
      key={
        interval.kind === "wait"
          ? `${interval.batch}:${interval.start}`
          : interval.id
      }
      interval={interval}
      end={run.end}
      label={label}
      current={current}
      selected={selected}
      onSeek={onSeek}
    />
  );
}

type NativeTrackProps = Readonly<{
  run: Run;
  time: number;
  selection: Selection;
  onSeek: TrackProps["onSeek"];
}>;

export function NativeTimelineTrack(props: NativeTrackProps): React.ReactNode {
  return (
    <>
      {props.run.workcells.map(nativeCellTrack.bind(null, props))}
      {transferBufferTrack(props)}
    </>
  );
}

function nativeCellTrack(
  props: NativeTrackProps,
  cell: Run["workcells"][number],
): React.ReactNode {
  const name = resourceInstance(cell.id).name;
  return (
    <div
      className="workflow-track"
      role="group"
      aria-label={timelineWords().allocations(name)}
      key={cell.id}
    >
      <span>{name}</span>
      <div className="workflow-lane">
        {props.run.intervals
          .filter(cellInterval.bind(null, cell.id))
          .map(
            renderInterval.bind(
              null,
              props.run,
              props.selection,
              props.time,
              props.onSeek,
            ),
          )}
        {cellHolds(props.run, cell.id).map(
          renderHold.bind(null, props.run.end),
        )}
        {outageBar(props.run, cellOutage(props.run, cell.id))}
        <PlaybackCursor end={props.run.end} />
      </div>
    </div>
  );
}

// A failure holds the cell, and a failed handler's baker, until an assumed
// recovery releases them or the run ends.
type HoldSpan = Readonly<{
  id: string;
  start: number;
  end: number;
  recovered: boolean;
  label: string;
}>;

function cellHolds(run: Run, cellId: CellId): readonly HoldSpan[] {
  const holds: HoldSpan[] = [];
  for (const hold of run.nativeHolds)
    if (
      hold.kind === "failed" &&
      hold.operation.attempt.input.bindings.cell === cellId
    )
      holds.push(
        holdSpan(
          hold.operation.id,
          timelineWords().step(
            batchName(run, hold.operation.batchId),
            hold.operation.step,
          ),
          hold.settledTime,
          hold.recoveredAt,
          run.end,
        ),
      );
  for (const failure of run.handlingFailures)
    if (failure.task.cellId === cellId || failure.task.phase === "transfer")
      holds.push(failureHold(run, failure));
  return holds;
}

function workerHolds(run: Run, id: HumanId): readonly HoldSpan[] {
  const holds: HoldSpan[] = [];
  for (const failure of run.handlingFailures)
    if (failure.task.executor === id) holds.push(failureHold(run, failure));
  return holds;
}

function failureHold(
  run: Run,
  failure: Run["handlingFailures"][number],
): HoldSpan {
  return holdSpan(
    failure.task.id,
    `${batchName(run, failure.task.batch)} ${timelineWords().phase[failure.task.phase] ?? timelineWords().phase.clear}`,
    failure.failedAt,
    failure.recoveredAt,
    run.end,
  );
}

function holdSpan(
  id: string,
  task: string,
  start: number,
  recoveredAt: number | null,
  end: number,
): HoldSpan {
  return {
    id,
    start,
    end: recoveredAt ?? end,
    recovered: recoveredAt !== null,
    label:
      recoveredAt === null
        ? timelineWords().failedHeld(task, clock(start))
        : timelineWords().failedRecovered(
            task,
            clock(start),
            clock(recoveredAt),
          ),
  };
}

function renderHold(end: number, hold: HoldSpan): React.ReactNode {
  return (
    <span
      key={`hold-${hold.id}`}
      className="workflow-interval workflow-hold"
      role="img"
      aria-label={hold.label}
      title={hold.label}
      style={{
        left: `${(hold.start / end) * 100}%`,
        width: `${((Math.min(end, hold.end) - hold.start) / end) * 100}%`,
      }}
    >
      <span>
        {hold.recovered ? timelineWords().recovery : timelineWords().held}
      </span>
    </span>
  );
}

// An outage postpones new work but lets running work finish, so it marks the
// lane beneath its tasks.
function outageBar(run: Run, affected: boolean): React.ReactNode {
  const outage = run.faults.outage;
  if (!affected || outage === null || outage.start >= run.end) return null;
  const label = timelineWords().outage(
    outageResourceName(outage.resource),
    clock(outage.start),
    clock(outage.end),
  );
  return (
    <span
      className="workflow-outage"
      role="img"
      aria-label={label}
      title={label}
      style={{
        left: `${(outage.start / run.end) * 100}%`,
        width: `${((Math.min(run.end, outage.end) - outage.start) / run.end) * 100}%`,
      }}
    />
  );
}

function cellInterval(cellId: CellId, interval: Interval): boolean {
  if (interval.kind === "native")
    return interval.operation.attempt.input.bindings.cell === cellId;
  return (
    interval.kind === "handoff" &&
    (interval.cellId === cellId || interval.phase === "transfer")
  );
}

function cellOutage(run: Run, cellId: CellId): boolean {
  for (const resource of run.workcellResources)
    if (
      resource.cellId === cellId &&
      resource.id === run.faults.outage?.resource
    )
      return true;
  return false;
}

type IntervalProps = {
  readonly interval: Interval;
  readonly end: number;
  readonly current: boolean;
  readonly selected: boolean;
  readonly label: string;
  readonly onSeek: TrackProps["onSeek"];
};

class TimelineInterval extends React.PureComponent<IntervalProps> {
  render(): React.ReactNode {
    const { interval, end, current, selected, label, onSeek } = this.props;
    let text: string;
    switch (interval.kind) {
      case "process":
      case "handoff":
      case "native":
        text = describeStep(interval);
        break;
      case "wait":
        text = timelineWords().waiting;
        break;
      case "transfer":
        text = timelineWords().transfer;
        break;
      default:
        return assertNever(interval);
    }
    return (
      <button
        className={`workflow-interval workflow-${interval.kind}`}
        aria-current={current ? "step" : undefined}
        aria-pressed={selected}
        aria-label={label}
        title={label}
        onClick={onSeek.bind(null, interval)}
        style={{
          left: `${(interval.start / end) * 100}%`,
          width: `${((Math.min(end, interval.end) - interval.start) / end) * 100}%`,
        }}
      >
        <span>{text}</span>
      </button>
    );
  }
}

function transferBufferTrack(props: NativeTrackProps): React.ReactNode {
  const spans: HoldSpan[] = [];
  for (const reservation of props.run.nativeReservations) {
    if (!reservation.resources.includes(HUMAN_CELL_TRANSFER.buffer)) continue;
    spans.push({
      id: `${reservation.operationId}:${reservation.start}`,
      start: reservation.start,
      end: reservation.kind === "released" ? reservation.end : props.run.end,
      recovered: reservation.kind === "released",
      label: timelineWords().buffer(
        reservation.materialId,
        reservation.kind === "held",
      ),
    });
  }
  if (spans.length === 0) return null;
  return (
    <div
      className="workflow-track"
      role="group"
      aria-label={timelineWords().bufferAllocations}
    >
      <span>{timelineWords().bufferName}</span>
      <div className="workflow-lane">
        {spans.map(renderHold.bind(null, props.run.end))}
      </div>
    </div>
  );
}
