import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  PlaybackCursor,
  PlaybackScrubber,
  PlaybackTimeText,
} from "../playback-cursor";
import { Tooltip } from "@base-ui/react/tooltip";
import { PlaybackToggle } from "../playback-toggle";
import {
  StepForward,
  RotateCcw,
  ChartGantt,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { financierOperations } from "@kiji-kinetics/bakery-model/bakery";

import {
  batchAt,
  clock,
  humanResource,
  metrics,
  taskAt,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { snapOrderMinutesToNearestWave } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-demand";
import { vitrineStockAt } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-stock";
import {
  type Batch,
  type HumanResource,
  type Run,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import {
  operationTask,
  selectionContext,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import {
  StageRail,
  type RailStage,
} from "../../production-run/shared/stage-rail";
import { PlaybackTimeContext } from "../simulator-playback";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type { PlaybackView } from "../simulator-state";
import { TimelineTrack, WorkerTimelineTrack } from "../timeline";
import { EquipmentLanes } from "../equipment-lanes";
import {
  equipmentAt,
  equipmentSummary,
} from "@kiji-kinetics/production-simulation/simulator/equipment-timeline";
import { WORKFLOW_PLAYBACK_SPEEDS } from "@kiji-kinetics/production-simulation/simulator/playback-state";
import { SegmentedControl } from "./shared";
import { assertNever } from "@kiji-kinetics/std";
import { ActionMenu } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { SIMULATOR_WORDS } from "../../shared/simulator-words";
import { batchName, describeStep, stationName } from "../shift-words";
import { vitrineText } from "./details-messages";
import {
  getActiveVitrineChannelFilter,
  getActiveVitrineRushPreset,
  getSnapVitrineOrdersToWaves,
  getVitrineDemandRevision,
  setVitrineOrderArrivalMinutes,
  subscribeVitrineRushPreset,
  vitrineDemand,
} from "../vitrine-demand-store";

type OrderStatus = ReturnType<
  typeof vitrineStockAt
>["orders"][number]["status"];
type TaskState = ReturnType<typeof taskAt>["kind"];

const MESSAGES = defineMessages({
  en: {
    simulatedTime: "Simulated time",
    loading: "Loading bakery assets…",
    unavailable:
      "3D unavailable. Use Workflow, Inspector and Timeline to replay the shift.",
    playbackControls: "Playback controls",
    playShift: "Play shift",
    nextEvent: "Next event",
    restartShift: "Restart shift",
    playbackSpeed: "Playback speed",
    timeline: "Timeline",
    productionTimeline: "Production timeline",
    batchStages: (batch: string) => `Stages of ${batch}`,
    timelineView: "Timeline view",
    batches: "Batches",
    workers: "Workers",
    equipment: "Equipment",
    workerAllocations: "Worker allocations",
    equipmentAllocations: "Equipment allocations",
    processing: "Processing",
    transfer: "Transfer",
    waiting: "Waiting",
    orders: "Orders",
    seek: "Seek through the shift",
    timeScale: "Shift time scale",
    workerTask: "Worker task",
    chooseTask: "Choose a task…",
    workerTaskItem: (worker: string, batch: string, step: string, at: string) =>
      `${worker} · ${batch}: ${step} · ${at}`,
    orderArrivals: "Customer order arrivals",
    orderSummary: (
      rush: string,
      fulfilled: number,
      orders: number,
      waiting: number,
    ) => `${rush} · ${fulfilled}/${orders} fulfilled · ${waiting} waiting`,
    ordersCount: (count: number) => `Orders (${count})`,
    arrivalMarkers: "Customer order arrival markers",
    refillWave: (wave: number, batch: string, at: string) =>
      `Refill Wave ${wave} (Batch ${batch}) stocked at ${at}`,
    orderMarker: (id: string, at: string, status: string) =>
      `Timeline ${id} at ${at} (${status})`,
    orderTitle: (
      id: string,
      at: string,
      channel: string,
      boxes: number,
      loose: number,
      beverage: string,
      status: string,
    ) =>
      `${id} · ${at} · ${channel} · ${boxes} box + ${loose} loose · ${beverage} (${status}) · Drag left/right to reschedule (Alt-drag to snap to wave)`,
    orderStatus: null as Readonly<Record<OrderStatus, string>> | null,
    taskState: null as Readonly<Record<TaskState, string>> | null,
    unattended: "Unattended",
    available: "Available",
    selectHint: "Select a task or worker to follow it in 3D.",
  },
  ja: {
    simulatedTime: "シミュレーション時刻",
    loading: "ベーカリーの3Dデータを読み込み中…",
    unavailable:
      "3D表示を使えません。ワークフロー、詳細、タイムラインでシフトを再生してください。",
    playbackControls: "再生の操作",
    playShift: "シフトを再生",
    nextEvent: "次のイベント",
    restartShift: "シフトを最初から",
    playbackSpeed: "再生速度",
    timeline: "タイムライン",
    productionTimeline: "製造タイムライン",
    batchStages: (batch) => `${batch}の工程`,
    timelineView: "タイムラインの表示",
    batches: "バッチ",
    workers: "作業者",
    equipment: "設備",
    workerAllocations: "作業者の割り当て",
    equipmentAllocations: "設備の割り当て",
    processing: "加工",
    transfer: "移動",
    waiting: "待ち",
    orders: "注文",
    seek: "シフトの時刻を移動",
    timeScale: "シフトの時間軸",
    workerTask: "作業者の作業",
    chooseTask: "作業を選ぶ…",
    workerTaskItem: (worker, batch, step, at) =>
      `${worker} · ${batch}: ${step} · ${at}`,
    orderArrivals: "お客様の注文の到着",
    orderSummary: (rush, fulfilled, orders, waiting) =>
      `${rush} · ${fulfilled}/${orders}件お渡し済み · ${waiting}件待ち`,
    ordersCount: (count) => `注文 (${count})`,
    arrivalMarkers: "お客様の注文の到着マーカー",
    refillWave: (wave, batch, at) =>
      `${wave}回目の補充 (バッチ${batch}) ${at}に陳列`,
    orderMarker: (id, at, status) => `タイムライン ${id} ${at} (${status})`,
    orderTitle: (id, at, channel, boxes, loose, beverage, status) =>
      `${id} · ${at} · ${channel} · ${boxes}箱 + バラ${loose}個 · ${beverage} (${status}) · 左右にドラッグして時刻を変更 (Alt を押しながらドラッグで補充の波に合わせる)`,
    orderStatus: {
      upcoming: "予定",
      "waiting-refill": "補充待ち",
      fulfilled: "お渡し済み",
    },
    taskState: {
      queued: "順番待ち",
      running: "作業中",
      completed: "完了",
      failed: "失敗",
      "recovery-required": "復旧が必要",
    },
    unattended: "無人",
    available: "空き",
    selectHint: "作業か作業者を選ぶと、3Dで追えます。",
  },
});

type Messages = (typeof MESSAGES)["en"];

function orderStatus(messages: Messages, status: OrderStatus): string {
  return messages.orderStatus?.[status] ?? status;
}

type PlaybackState = Pick<
  PlaybackView,
  "time" | "playback" | "speed" | "scene" | "notice" | "selection"
>;

type PlaybackActions = Pick<
  WorkflowSimulatorActions,
  | "togglePlay"
  | "nextEvent"
  | "restart"
  | "changeSpeed"
  | "toggleDock"
  | "seek"
  | "select"
  | "seekInterval"
  | "seekStation"
  | "inspectInterval"
>;

type Props = Readonly<{
  run: Run;
  result: ReturnType<typeof metrics>;
  timelineOpen: boolean;
  state: PlaybackState;
  actions: PlaybackActions;
}>;

/**
 * The run bar of the floor: the run control, the clock, the stage rail of the
 * batch that the person follows, and the step and timeline controls. The
 * timeline opens over the bar.
 */
export function PlaybackDock(props: Props): React.ReactNode {
  const state = props.state;
  const messages = useMessages(MESSAGES);
  const words = useMessages(SIMULATOR_WORDS);
  const [timelineTab, setTimelineTab] = React.useState<
    "batches" | "workers" | "equipment"
  >("batches");
  const timelineVisible = props.timelineOpen;
  const workerTasks = React.useMemo(
    () => workerTaskItems(props.run, messages),
    [props.run, messages],
  );
  return (
    <footer className="workflow-playback">
      <section
        id="workflow-dock-timeline"
        className="workflow-timeline-drawer"
        hidden={!timelineVisible}
        aria-label={messages.productionTimeline}
      >
        <div className="workflow-timeline-topbar">
          <SegmentedControl
            ariaLabel={messages.timelineView}
            value={timelineTab}
            options={[
              {
                value: "batches",
                label: messages.batches,
                onSelect: setTimelineTab.bind(null, "batches"),
              },
              {
                value: "workers",
                label: messages.workers,
                onSelect: setTimelineTab.bind(null, "workers"),
              },
              {
                value: "equipment",
                label: messages.equipment,
                onSelect: setTimelineTab.bind(null, "equipment"),
              },
            ]}
          />
          <button
            type="button"
            className="production-sr-alias"
            tabIndex={-1}
            onClick={setTimelineTab.bind(null, "workers")}
          >
            {messages.workerAllocations}
          </button>
          <button
            type="button"
            className="production-sr-alias"
            tabIndex={-1}
            onClick={setTimelineTab.bind(null, "equipment")}
          >
            {messages.equipmentAllocations}
          </button>
          <div className="workflow-timeline-legend" aria-hidden="true">
            <span data-kind="process">{messages.processing}</span>
            <span data-kind="transfer">{messages.transfer}</span>
            <span data-kind="wait">{messages.waiting}</span>
            <span data-kind="order">{messages.orders}</span>
          </div>
          <p className="workflow-timeline-selection">
            {timelineSelection(props.run, state)}
          </p>
        </div>
        <label className="workflow-timeline-scrubber">
          <span className="production-sr-only">{messages.seek}</span>
          <PlaybackScrubber
            aria-label={messages.seek}
            end={props.run.end}
            valueText={clock}
            progressProperty="--seek-progress"
            min={0}
            step={1}
            onChange={props.actions.seek}
          />
        </label>
        <div className="workflow-time-ruler" aria-label={messages.timeScale}>
          <span>{clock(0)}</span>
          <span>{clock(props.run.end / 2)}</span>
          <span>{clock(props.run.end)}</span>
        </div>
        {timelineVisible && (
          <CustomerOrderTimelineTrack
            run={props.run}
            time={state.time}
            selection={state.selection}
            onSelect={props.actions.select}
            onSeekStation={props.actions.seekStation}
          />
        )}
        {timelineVisible && timelineTab === "batches"
          ? props.run.batches.map(renderTrack.bind(null, props))
          : null}
        {timelineVisible && timelineTab === "workers" && (
          <div className="workflow-worker-lanes">
            <label className="workflow-worker-picker">
              {messages.workerTask}
              <Select.Root
                items={workerTasks}
                value={null}
                onValueChange={selectWorkerTask.bind(null, props)}
              >
                <Select.Trigger>
                  <Select.Value placeholder={messages.chooseTask} />
                </Select.Trigger>
                <Select.Popup>
                  {workerTasks.map(renderWorkerOption)}
                </Select.Popup>
              </Select.Root>
            </label>
            {props.run.resources.map(renderWorkerTrack.bind(null, props))}
          </div>
        )}
        {timelineVisible && timelineTab === "equipment" && (
          <EquipmentLanes
            run={props.run}
            time={state.time}
            selection={state.selection}
            onSeek={props.actions.seekStation}
          />
        )}
      </section>
      <div className="workflow-playback-controls">
        <div
          className="workflow-playback-transport"
          role="group"
          aria-label={messages.playbackControls}
        >
          <PlaybackToggle
            playing={state.playback === "playing"}
            playLabel={messages.playShift}
            pauseLabel={words.pause}
            onToggle={props.actions.togglePlay}
          />
          <button
            className="workflow-playback-restart"
            aria-label={words.restart}
            data-tooltip={messages.restartShift}
            onClick={props.actions.restart}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        </div>
        <div className="workflow-playback-clock">
          <PlaybackTimeText
            as="output"
            aria-label={messages.simulatedTime}
            aria-live="off"
            text={clock}
          />
          <Tooltip.Root>
            <Tooltip.Trigger
              delay={200}
              render={
                <p className="workflow-caption" role="status" tabIndex={0} />
              }
            >
              {sceneCaption(state)}
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Positioner
                side="top"
                align="start"
                sideOffset={8}
                collisionPadding={12}
                className="console-sidebar-tooltip-positioner"
              >
                <Tooltip.Popup className="console-sidebar-tooltip workflow-caption-popover">
                  {sceneCaption(state)}
                </Tooltip.Popup>
              </Tooltip.Positioner>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>
        <ShiftRail {...props} />
        <div className="workflow-playback-views">
          <ActionMenu
            label={messages.playbackSpeed}
            side="top"
            align="end"
            trigger={
              <button type="button" className="workflow-playback-speed">
                <span>{words.speed}</span>
                <span>{state.speed}×</span>
                <ChevronDown aria-hidden="true" />
              </button>
            }
            sections={[
              {
                id: "speed",
                choice: String(state.speed),
                items: WORKFLOW_PLAYBACK_SPEEDS.map((speed) => ({
                  id: String(speed),
                  label: `${speed}×`,
                  onSelect: props.actions.changeSpeed.bind(null, speed),
                })),
              },
            ]}
          />
          <button onClick={props.actions.nextEvent}>
            <StepForward aria-hidden="true" />
            {messages.nextEvent}
          </button>
          <button
            id="workflow-toggle-timeline"
            aria-expanded={props.timelineOpen}
            aria-controls="workflow-dock-timeline"
            onClick={props.actions.toggleDock.bind(null, "timeline")}
          >
            <ChartGantt aria-hidden="true" />
            {messages.timeline}{" "}
            {props.timelineOpen ? (
              <ChevronDown aria-hidden="true" />
            ) : (
              <ChevronUp aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </footer>
  );
}

/**
 * The stages of the batch that the person follows, on the clock of the
 * shift: one stage for each station, from the first step there to the last.
 * A press goes to the start of the stage.
 */
function ShiftRail(props: Props): React.ReactNode {
  const { run, state } = props;
  const messages = useMessages(MESSAGES);
  const time = React.useContext(PlaybackTimeContext);
  const batch =
    selectionContext(run, state.selection, state.time).batch ?? run.batches[0];
  // The steps and their times change with the followed batch.
  const steps = financierOperations.flatMap((item) => {
    const task = operationTask(
      run,
      state.selection,
      state.time,
      item.operation,
    );
    return task === null ? [] : [{ station: item.station, task }];
  });
  const stages: RailStage[] = [];
  for (const step of steps) {
    const last = stages[stages.length - 1];
    if (last !== undefined && last.id === step.station) {
      stages[stages.length - 1] = {
        ...last,
        endS: step.task.end,
        title: stageTitle(last.name, last.startS, step.task.end),
      };
      continue;
    }
    const name = stationName(step.station);
    stages.push({
      id: step.station,
      number: String(stages.length + 1),
      name,
      startS: step.task.start,
      endS: step.task.end,
      title: stageTitle(name, step.task.start, step.task.end),
    });
  }
  if (batch === undefined) return null;
  return (
    <StageRail
      source={time}
      seconds={sameSeconds}
      stages={stages}
      completed={false}
      even
      label={messages.batchStages(batchName(run, batch.id))}
      seek={(timeS) => {
        const step = steps.find((item) => item.task.start === timeS);
        if (step !== undefined) props.actions.seekInterval(step.task);
      }}
    />
  );
}

function sameSeconds(seconds: number): number {
  return seconds;
}

function stageTitle(name: string, startS: number, endS: number): string {
  return `${name} · ${clock(startS).slice(0, 5)}–${clock(endS).slice(0, 5)}`;
}

function selectWorkerTask(props: Props, value: string | null): void {
  if (value === null) return;
  for (const interval of props.run.intervals) {
    if (
      interval.kind !== "wait" &&
      interval.attended &&
      interval.id === value
    ) {
      props.actions.seekInterval(interval);
      return;
    }
  }
}

function workerTaskItems(
  run: Run,
  messages: Messages,
): ReadonlyArray<Readonly<{ value: string; label: string }>> {
  const items = [];
  for (const interval of run.intervals) {
    if (interval.kind === "wait" || !interval.attended) continue;
    items.push({
      value: interval.id,
      label: messages.workerTaskItem(
        humanResource(run, interval.executor).name,
        batchName({ unit: "batch" }, interval.batch),
        describeStep(interval),
        clock(interval.start),
      ),
    });
  }
  return items;
}

function renderWorkerOption(
  item: Readonly<{ value: string; label: string }>,
): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

function renderWorkerTrack(
  props: Props,
  resource: HumanResource,
): React.ReactNode {
  return (
    <WorkerTimelineTrack
      key={resource.id}
      run={props.run}
      resource={resource}
      time={props.state.time}
      selection={props.state.selection}
      onSelect={props.actions.select}
      onSeek={props.actions.seekInterval}
    />
  );
}

function renderTrack(props: Props, batch: Batch): React.ReactNode {
  return (
    <TimelineTrack
      key={batch.id}
      run={props.run}
      batch={batch}
      selection={props.state.selection}
      time={props.state.time}
      onSelect={props.actions.select}
      onSeek={props.actions.seekInterval}
    />
  );
}

function CustomerOrderTimelineTrack(
  props: Readonly<{
    run: Run;
    time: number;
    selection: PlaybackState["selection"];
    onSelect: PlaybackActions["select"];
    onSeekStation: PlaybackActions["seekStation"];
  }>,
): React.ReactNode {
  const activeRush = React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getActiveVitrineRushPreset,
    getActiveVitrineRushPreset,
  );
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getVitrineDemandRevision,
    getVitrineDemandRevision,
  );
  const messages = useMessages(MESSAGES);
  const words = useMessages(SIMULATOR_WORDS);
  const [draggingOrderId, setDraggingOrderId] = React.useState<string | null>(
    null,
  );
  const [snappedWaveNumber, setSnappedWaveNumber] = React.useState<
    number | null
  >(null);
  const dragRef = React.useRef<{
    orderId: string;
    pointerId: number;
    startX: number;
    laneLeft: number;
    laneWidth: number;
    moved: boolean;
  } | null>(null);
  const suppressClickOrderRef = React.useRef<string | null>(null);
  const channelFilter = getActiveVitrineChannelFilter();
  const snapToWaves = getSnapVitrineOrdersToWaves();
  const vitrine = vitrineStockAt(
    props.run,
    props.time,
    vitrineDemand(activeRush),
  );
  const end = Math.max(1, props.run.end);
  const maxMinutes = Math.max(1, Math.round(end / 60));
  return (
    <div
      className="workflow-track workflow-order-track"
      role="group"
      aria-label={messages.orderArrivals}
    >
      <button
        type="button"
        aria-pressed={
          props.selection.kind === "station" && props.selection.id === "pack"
        }
        title={messages.orderSummary(
          vitrineText(vitrine, end).demand,
          vitrine.fulfilledOrders.length,
          vitrine.orders.length,
          vitrine.waitingOrders.length,
        )}
        onClick={() => props.onSelect({ kind: "station", id: "pack" })}
      >
        {messages.ordersCount(vitrine.orders.length)}
      </button>
      <div
        className="workflow-lane workflow-order-arrival-lane"
        role="group"
        aria-label={messages.arrivalMarkers}
      >
        {vitrine.refillWaves.map((wave) => {
          const wavePct = Math.max(
            0,
            Math.min(100, (wave.completedAt / end) * 100),
          );
          return (
            <span
              key={`wave-${wave.waveNumber}`}
              className="workflow-wave-tick"
              data-status={wave.status}
              title={messages.refillWave(
                wave.waveNumber,
                wave.batchId,
                clock(wave.completedAt),
              )}
              style={{ left: `${wavePct}%` }}
            />
          );
        })}
        {vitrine.orders.map((ord) => {
          const pct = Math.max(2, Math.min(98, (ord.orderedAt / end) * 100));
          const seekTime = Math.min(props.run.end, ord.orderedAt);
          return (
            <button
              key={ord.id}
              type="button"
              className="workflow-order-marker"
              data-order-id={ord.id}
              data-channel={ord.channel}
              data-channel-match={
                channelFilter === "all"
                  ? undefined
                  : ord.channel === channelFilter
                    ? "true"
                    : "false"
              }
              data-arrival-minutes={ord.orderedAtMinutes}
              data-status={ord.status}
              data-custom={ord.isCustomArrival ? "true" : undefined}
              data-dragging={draggingOrderId === ord.id ? "true" : undefined}
              data-snapped-wave={
                draggingOrderId === ord.id && snappedWaveNumber !== null
                  ? snappedWaveNumber
                  : undefined
              }
              aria-label={messages.orderMarker(
                ord.id,
                clock(ord.orderedAt),
                orderStatus(messages, ord.status),
              )}
              title={messages.orderTitle(
                ord.id,
                clock(ord.orderedAt),
                ord.channelLabel,
                ord.ballotinBoxes,
                ord.loosePieces,
                ord.beverageLabel,
                orderStatus(messages, ord.status),
              )}
              style={{ left: `${pct}%` }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const lane = e.currentTarget.parentElement;
                if (!lane) return;
                const rect = lane.getBoundingClientRect();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
                dragRef.current = {
                  orderId: ord.id,
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  laneLeft: rect.left,
                  laneWidth: Math.max(1, rect.width),
                  moved: false,
                };
              }}
              onPointerMove={(e) => {
                const drag = dragRef.current;
                if (
                  !drag ||
                  drag.orderId !== ord.id ||
                  drag.pointerId !== e.pointerId
                ) {
                  return;
                }
                if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3) {
                  return;
                }
                if (!drag.moved) {
                  drag.moved = true;
                  setDraggingOrderId(ord.id);
                }
                const ratio = Math.max(
                  0,
                  Math.min(1, (e.clientX - drag.laneLeft) / drag.laneWidth),
                );
                const rawMinutes = Math.max(
                  1,
                  Math.min(maxMinutes, Math.round((ratio * end) / 60)),
                );
                let nextMinutes = rawMinutes;
                if (e.altKey || snapToWaves) {
                  const snapped = snapOrderMinutesToNearestWave(
                    rawMinutes,
                    vitrine.refillWaves,
                    maxMinutes,
                  );
                  nextMinutes = snapped.minutes;
                  setSnappedWaveNumber(snapped.snappedWave?.waveNumber ?? null);
                } else {
                  setSnappedWaveNumber(null);
                }
                setVitrineOrderArrivalMinutes(ord.id, nextMinutes);
                props.onSeekStation(
                  "pack",
                  Math.min(props.run.end, nextMinutes * 60),
                );
              }}
              onPointerUp={(e) => {
                const drag = dragRef.current;
                if (
                  !drag ||
                  drag.orderId !== ord.id ||
                  drag.pointerId !== e.pointerId
                ) {
                  return;
                }
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                if (drag.moved) {
                  suppressClickOrderRef.current = ord.id;
                }
                dragRef.current = null;
                setDraggingOrderId(null);
                setSnappedWaveNumber(null);
              }}
              onPointerCancel={() => {
                dragRef.current = null;
                setDraggingOrderId(null);
                setSnappedWaveNumber(null);
              }}
              onKeyDown={(e) => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                e.preventDefault();
                const delta =
                  (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 5 : 1);
                const nextMinutes = Math.max(
                  1,
                  Math.min(maxMinutes, ord.orderedAtMinutes + delta),
                );
                setVitrineOrderArrivalMinutes(ord.id, nextMinutes);
                props.onSeekStation(
                  "pack",
                  Math.min(props.run.end, nextMinutes * 60),
                );
              }}
              onClick={() => {
                if (suppressClickOrderRef.current === ord.id) {
                  suppressClickOrderRef.current = null;
                  return;
                }
                props.onSeekStation("pack", seekTime);
              }}
            >
              {draggingOrderId === ord.id && (
                <span
                  className="workflow-marker-drag-badge"
                  role="status"
                  aria-label={words.dragging(ord.id, clock(ord.orderedAt))}
                >
                  {snappedWaveNumber !== null
                    ? words.wave(clock(ord.orderedAt), snappedWaveNumber)
                    : clock(ord.orderedAt)}
                </span>
              )}
              <span>{ord.id.replace("ORD-", "#")}</span>
            </button>
          );
        })}
        <PlaybackCursor end={end} />
      </div>
    </div>
  );
}

function sceneCaption(state: PlaybackState): string {
  const messages = MESSAGES[portalLanguage()];
  switch (state.scene) {
    case "idle":
    case "loading":
      return messages.loading;
    case "unavailable":
      return messages.unavailable;
    case "ready":
    case "disposed":
      return state.notice;
    default:
      return assertNever(state.scene, "Unexpected workflow scene state");
  }
}

function timelineSelection(run: Run, state: PlaybackState): string {
  const messages = MESSAGES[portalLanguage()];
  const selection = state.selection;
  if (selection.kind === "station") {
    return `${stationName(selection.id)} · ${equipmentSummary(equipmentAt(run, selection.id, state.time))}`;
  }
  const { batch, task, resource } = selectionContext(
    run,
    selection,
    state.time,
  );
  if (selection.kind === "task" && task !== null) {
    const kind = taskAt(run, task, state.time).kind;
    return `${batchName(run, task.batch)} · ${describeStep(task)} · ${messages.taskState?.[kind] ?? kind} · ${resource?.name ?? messages.unattended}`;
  }
  if (selection.kind === "resource" && resource !== null) {
    if (task === null) return `${resource.name} · ${messages.available}`;
    return `${resource.name} · ${batchName(run, task.batch)} · ${describeStep(task)}`;
  }
  if (batch !== null)
    return `${batchName(run, batch.id)} · ${describeStep(batchAt(run, batch, state.time))}`;
  return messages.selectHint;
}
