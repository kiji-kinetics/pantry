import React from "react";
import { Select } from "@kiji-kinetics/ui/select";

import {
  batchTimeline,
  duration,
  machineSummary,
} from "@kiji-kinetics/production-simulation/simulator/demo";
import { finishLabel } from "../results";
import {
  VITRINE_ORDER_CHANNELS,
  VITRINE_RUSH_PRESETS,
} from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-demand";
import {
  batchAt,
  clock,
  humanResource,
  machineAt,
  outageAt,
  taskAt,
  workerTasks,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  distance,
  station,
  stations,
  type Station,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import {
  exportVitrineShiftServiceCsv,
  exportVitrineShiftServiceJson,
  summarizeVitrineShiftService,
} from "@kiji-kinetics/production-simulation/recipes/bakery/shift-report";
import { transferZoneHandoff } from "@kiji-kinetics/production-simulation/recipes/bakery/kitchen-zones";
import { vitrineStockAt } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-stock";
import {
  type Batch,
  type Interval,
  type OvenCycle,
  type Run,
  type BakeryTask,
  type HumanResource,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import {
  type CafeBeverageRecipeId,
  type VitrineCustomerOrder,
  type VitrineOrderChannel,
  type VitrineRefillWave,
} from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-types";
import { getLiveStationWalkLegs } from "../bakery-appliance-layout";
import { downloadBakeryFile } from "../../shared/file-download";
import { selectionContext } from "@kiji-kinetics/production-simulation/simulator/selection";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type { InspectorView, SimulatorConnection } from "../simulator-state";
import { OrderScheduleControls } from "./order-arrivals";
import { DockHeader, SegmentedControl, taskStatusLabel } from "./shared";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { MachineState } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { SIMULATOR_WORDS } from "../../shared/simulator-words";
import {
  staffRoleShort,
  staffRoleTitle,
  stationZoneName,
} from "../station-names";
import {
  describeStep,
  durationJapanese,
  stationName,
  substepAt,
} from "../shift-words";
import {
  DETAILS_MESSAGES,
  beverageItems,
  channelItems,
  channelName,
  orderBeverage,
  presetDescription,
  presetName,
  vitrineText,
} from "./details-messages";
import {
  applyRecommendedVitrineCapacity,
  getActiveVitrineChannelFilter,
  getActiveVitrineRushPreset,
  getAutoScaleVitrineBatches,
  getSnapVitrineOrdersToWaves,
  getVitrineDemandRevision,
  removeCustomVitrineOrder,
  setActiveVitrineChannelFilter,
  setActiveVitrineRushPreset,
  setAutoScaleVitrineBatches,
  setSnapVitrineOrdersToWaves,
  setVitrineOrderArrivalMinutes,
  setVitrineOrderItems,
  subscribeVitrineRushPreset,
  vitrineDemand,
} from "../vitrine-demand-store";

/** Minutes and seconds, as "12分30秒". */
const MESSAGES = defineMessages({
  en: {
    inspector: "Selection inspector",
    closeInspector: "Close Inspector",
    ovenOut: "Oven unavailable for new work. Existing bake continues.",
    ovenCycles: "Shared oven cycles",
    ovenCycleCount: (count: number) => `Shared oven cycles (${count})`,
    noCycle: "No bake cycle started within this shift.",
    cycleColumns: {
      cycle: "Cycle",
      batches: "Batches",
      trays: "Trays",
      start: "Start",
      ends: "Bake ends",
    },
    cycle: (id: number) => `Cycle ${id}`,
    beyondShift: " (beyond shift)",
    demandPreset: "Customer demand preset",
    presetTitle: (
      description: string,
      batches: number,
      workers: number,
      trays: number,
    ) =>
      `${description} · Recommended: ${batches} batches · ${workers} workers · ${trays} oven trays`,
    autoScaleTitle:
      "Automatically scale batches, workers, and oven trays when switching customer rush presets",
    report: "Shift customer and bar report",
    reportHeading: (percent: number) =>
      `Shift customer & bar report (${percent}% fulfilled)`,
    fulfillmentRate: "Fulfillment rate",
    fulfillment: (
      percent: number,
      fulfilled: number,
      total: number,
      waiting: number,
    ) => `${percent}% (${fulfilled}/${total} orders · ${waiting} waiting)`,
    stockoutWait: "Vitrine stockout wait",
    stockout: (delayed: number, mean: number, max: number) =>
      `${delayed} delayed · mean ${mean}s · max ${max}s`,
    barService: "Café bar service",
    bar: (served: number, total: number, mean: number, peak: number) =>
      `${served}/${total} cups · mean wait ${mean}s · peak wait ${peak}s`,
    reportExports: "Shift customer report exports",
    reportJson: "Report JSON",
    reportJsonLabel: "Download shift customer report JSON",
    reportJsonTitle:
      "Download customer order and beverage service shift report as JSON",
    reportCsv: "Report CSV",
    reportCsvLabel: "Download shift customer report CSV",
    reportCsvTitle:
      "Download customer order and beverage service shift report as CSV",
    downloadedJson: (file: string, percent: number) =>
      `Downloaded ${file} (${percent}% fulfilled).`,
    downloadedCsv: (file: string, orders: number) =>
      `Downloaded ${file} (${orders} orders).`,
    refillWaves: "Vitrine refill waves",
    refillWaveCount: (count: number) => `Vitrine refill waves (${count})`,
    waveColumns: {
      wave: "Wave",
      batch: "Batch",
      yield: "Yield",
      start: "Refill start",
      stocked: "Stocked",
    },
    wave: (wave: number) => `Wave ${wave}`,
    waveYield: (loose: number, boxes: number) =>
      `+${loose} loose · +${boxes} ballotin`,
    customerOrders: "Customer vitrine orders",
    customerOrderCount: (
      fulfilled: number,
      total: number,
      custom: number | null,
    ) =>
      `Customer orders (${fulfilled}/${total} fulfilled${custom === null ? "" : ` · ${custom} custom`})`,
    snapLabel: "Snap dragged order markers to refill waves",
    snapTitle:
      "Snap dragged timeline order markers to the nearest refill wave completion (or hold Alt while dragging)",
    snap: "Snap to waves",
    removeLabel: (id: string) => `Remove ${id}`,
    removeTitle: (id: string) => `Remove custom order ${id}`,
    filterLabel: "Filter customer orders by channel",
    allOrders: (count: number) => `All (${count})`,
    orderColumns: {
      order: "Order",
      channel: "Channel",
      items: "Items",
      beverage: "Beverage",
      time: "Time",
      status: "Status",
    },
    items: {
      boxAndLoose: (boxes: number, loose: number) =>
        `${boxes} box + ${loose} loose`,
      boxes: (boxes: number) =>
        `${boxes} ballotin box${boxes === 1 ? "" : "es"}`,
      loose: (loose: number) => `${loose} loose pcs`,
    },
    orderStatus: {
      fulfilledWave: (wave: number) => `Fulfilled (Wave ${wave})`,
      fulfilled: "Fulfilled",
      waiting: "Waiting refill",
      upcoming: "Upcoming",
    },
    drinkStatus: {
      served: (seconds: number) => `Served (${seconds} s)`,
      brewing: "Brewing",
      queued: "Queued at bar",
      upcoming: "Upcoming",
    },
    channelTitle: (id: string) => `Select order channel for ${id}`,
    boxesLabel: (id: string) => `Ballotin boxes for ${id}`,
    boxesTitle: (id: string) => `Ballotin gift boxes (5 pcs) for ${id}`,
    looseLabel: (id: string) => `Loose pieces for ${id}`,
    looseTitle: (id: string) => `Loose financier pieces for ${id}`,
    cups: (id: string) => `Beverage cups for ${id}`,
    beverageTitle: (id: string) => `Select the drink recipe for ${id}`,
    arrivalLabel: (id: string) => `Arrival minute for ${id}`,
    arrivalTitle: (id: string, minutes: number) =>
      `Arrival minute from 06:00 for ${id} (default ${minutes} min)`,
    worker: "Worker",
    staffRole: "Staff role",
    assignedZone: "Assigned zone",
    homeStation: "Home station",
    zoneHandoffs: "Zone handoffs",
    crossZone: (count: number) =>
      `${count} cross-zone pass${count === 1 ? "" : "es"}`,
    status: "Status",
    available: "Available",
    working: "Working",
    currentStep: "Current step",
    batch: "Batch",
    batchLink: (id: string) => `Batch ${id} ↗`,
    equipment: "Equipment",
    zoneHandoff: "Zone handoff",
    window: "Window",
    now: "Now",
    applianceSink: "Appliance / sink",
    assignedTasks: (count: number) => `Assigned tasks (${count})`,
    station: "Station",
    kitchenZone: "Kitchen zone",
    machineState: {
      idle: "idle",
      running: "running",
      ready: "ready",
      fault: "fault",
    } satisfies Record<MachineState, string>,
    activity: "Activity",
    batchesHere: "Batches here",
    none: "None",
    waiting: "Waiting",
    customerDemand: "Customer demand",
    batchScaling: "Batch scaling",
    scaling: (
      scheduled: number,
      recommended: number,
      deficit: number,
      auto: boolean,
    ) =>
      `${scheduled} / ${recommended} recommended batches (${deficit > 0 ? `${deficit}-batch deficit · ` : "Demand covered · "}${auto ? "Auto-scale on" : "Auto-scale off"})`,
    capacity: "Staff & oven capacity",
    stockStatus: "Vitrine stock status",
    looseTrays: "Vitrine loose trays",
    looseStock: (
      pieces: number,
      capacity: number,
      sold: number,
      restocked: number,
    ) =>
      `${pieces} / ${capacity} loose financiers (${sold} sold, +${restocked} restocked)`,
    ballotins: "Vitrine ballotin boxes",
    ballotinStock: (
      boxes: number,
      capacity: number,
      sold: number,
      restocked: number,
    ) =>
      `${boxes} / ${capacity} 5-pc boxes (${sold} sold, +${restocked} restocked)`,
    barDrinks: "Café bar drinks",
    arrivalSchedule: "Order arrival schedule",
    handoff3d: "3D handoff (x, z)",
    walk3d: (from: string, to: string) => `3D walk (${from} → ${to})`,
    walkLeg: (metres: string, seconds: number, summary: string) =>
      `${metres} m · ${seconds} s (${summary})`,
    unfinished: "Unfinished",
    late: (seconds: number) => `${duration(seconds)} late`,
    onTime: "On time",
    size: "Size",
    sizeValue: (quantity: number, trays: number) =>
      `${quantity} financiers · ${trays} trays`,
    dueBy: "Due by",
    expectedFinish: "Expected finish",
    mass: "Mass",
    waits: "Waits",
    task: "Task",
    assignment: "Assignment",
    robot: "Robot arm and cell",
    noWorker: "No worker needed",
    refillWave: "Vitrine refill wave",
    refillWaveValue: (wave: number) =>
      `Wave ${wave} · +5 loose financiers & +2 gold-ribbon ballotins (15 pcs)`,
    starts: "Starts",
    approachWalk: "Approach walk",
    walkSeconds: (metres: string, seconds: number) =>
      `${metres} m (${seconds} s)`,
    pickup: "Pickup / handoff",
    walkDistance: "3D walk distance",
    carry: (metres: string, seconds: number) =>
      `${metres} m (${seconds} s carry)`,
    plannedFinish: "Planned finish",
    assignedTask: (batch: string, step: string, time: string) =>
      `Batch ${batch}: ${step} · ${time}`,
    batchChip: (id: string) => `Batch ${id}`,
    waitButton: (seconds: number, start: string) =>
      `${duration(seconds)} wait · ${start}`,
  },
  ja: {
    inspector: "選択の詳細",
    closeInspector: "詳細を閉じる",
    ovenOut:
      "オーブンは新しい作業に使えません。焼成中のものはそのまま続きます。",
    ovenCycles: "共用オーブンのサイクル",
    ovenCycleCount: (count) => `共用オーブンのサイクル（${count}）`,
    noCycle: "このシフトでは焼成サイクルが始まりません。",
    cycleColumns: {
      cycle: "サイクル",
      batches: "バッチ",
      trays: "天板",
      start: "開始",
      ends: "焼成終了",
    },
    cycle: (id) => `サイクル${id}`,
    beyondShift: "（シフト終了後）",
    demandPreset: "客数のプリセット",
    presetTitle: (description, batches, workers, trays) =>
      `${description} · 推奨: ${batches}バッチ・作業者${workers}人・オーブン天板${trays}枚`,
    autoScaleTitle:
      "客数のプリセットを切り替えるとき、バッチ数、作業者数、オーブン天板数を自動で調整します",
    report: "シフトの注文とバーのレポート",
    reportHeading: (percent) =>
      `シフトの注文とバーのレポート（${percent}%お渡し済み）`,
    fulfillmentRate: "お渡し率",
    fulfillment: (percent, fulfilled, total, waiting) =>
      `${percent}%（注文${total}件中${fulfilled}件・${waiting}件待ち）`,
    stockoutWait: "ショーケースの品切れ待ち",
    stockout: (delayed, mean, max) =>
      `${delayed}件遅延・平均${mean}秒・最大${max}秒`,
    barService: "カフェバーの提供",
    bar: (served, total, mean, peak) =>
      `${total}杯中${served}杯・平均待ち${mean}秒・最大待ち${peak}秒`,
    reportExports: "シフトの注文レポートの書き出し",
    reportJson: "レポート JSON",
    reportJsonLabel: "シフトの注文レポートをJSONでダウンロード",
    reportJsonTitle:
      "注文とドリンク提供のシフトレポートをJSONでダウンロードします",
    reportCsv: "レポート CSV",
    reportCsvLabel: "シフトの注文レポートをCSVでダウンロード",
    reportCsvTitle:
      "注文とドリンク提供のシフトレポートをCSVでダウンロードします",
    downloadedJson: (file, percent) =>
      `${file}をダウンロードしました（${percent}%お渡し済み）。`,
    downloadedCsv: (file, orders) =>
      `${file}をダウンロードしました（注文${orders}件）。`,
    refillWaves: "ショーケースの補充",
    refillWaveCount: (count) => `ショーケースの補充（${count}回）`,
    waveColumns: {
      wave: "補充",
      batch: "バッチ",
      yield: "補充数",
      start: "補充開始",
      stocked: "陳列完了",
    },
    wave: (wave) => `${wave}回目`,
    waveYield: (loose, boxes) => `バラ+${loose}個・バロタン+${boxes}箱`,
    customerOrders: "ショーケースの注文",
    customerOrderCount: (fulfilled, total, custom) =>
      `注文（${total}件中${fulfilled}件お渡し済み${custom === null ? "" : `・追加${custom}件`}）`,
    snapLabel: "ドラッグした注文の印を補充に合わせる",
    snapTitle:
      "タイムラインでドラッグした注文の印を、いちばん近い補充の完了時刻に合わせます（ドラッグ中にAltキーを押しても合わせます）",
    snap: "補充に合わせる",
    removeLabel: (id) => `${id}を削除`,
    removeTitle: (id) => `追加した注文${id}を削除`,
    filterLabel: "注文経路で注文を絞り込む",
    allOrders: (count) => `すべて（${count}）`,
    orderColumns: {
      order: "注文",
      channel: "注文経路",
      items: "品目",
      beverage: "ドリンク",
      time: "時刻",
      status: "状態",
    },
    items: {
      boxAndLoose: (boxes, loose) => `${boxes}箱＋バラ${loose}個`,
      boxes: (boxes) => `バロタン${boxes}箱`,
      loose: (loose) => `バラ${loose}個`,
    },
    orderStatus: {
      fulfilledWave: (wave) => `お渡し済み（${wave}回目の補充）`,
      fulfilled: "お渡し済み",
      waiting: "補充待ち",
      upcoming: "これから",
    },
    drinkStatus: {
      served: (seconds) => `提供済み（${seconds}秒）`,
      brewing: "抽出中",
      queued: "バーで待ち",
      upcoming: "これから",
    },
    channelTitle: (id) => `${id}の注文経路を選ぶ`,
    boxesLabel: (id) => `${id}のバロタンの箱数`,
    boxesTitle: (id) => `${id}のバロタン（5個入りギフト箱）`,
    looseLabel: (id) => `${id}のバラの個数`,
    looseTitle: (id) => `${id}のバラのフィナンシェ`,
    cups: (id) => `${id}のドリンクの杯数`,
    beverageTitle: (id) => `${id}のドリンクを選ぶ`,
    arrivalLabel: (id) => `${id}の来店時刻（分）`,
    arrivalTitle: (id, minutes) =>
      `${id}の来店時刻。06:00からの分数です（初期値${minutes}分）`,
    worker: "作業者",
    staffRole: "担当",
    assignedZone: "担当ゾーン",
    homeStation: "持ち場",
    zoneHandoffs: "ゾーン間の受け渡し",
    crossZone: (count) => `ゾーンをまたぐ受け渡し${count}回`,
    status: "状態",
    available: "空き",
    working: "作業中",
    currentStep: "現在のステップ",
    batch: "バッチ",
    batchLink: (id) => `バッチ${id} ↗`,
    equipment: "設備",
    zoneHandoff: "ゾーン間の受け渡し",
    window: "時間帯",
    now: "現在",
    applianceSink: "機器・シンク",
    assignedTasks: (count) => `割り当てられた作業（${count}）`,
    station: "ステーション",
    kitchenZone: "厨房のゾーン",
    machineState: {
      idle: "待機",
      running: "稼働中",
      ready: "準備完了",
      fault: "故障",
    },
    activity: "動き",
    batchesHere: "ここにあるバッチ",
    none: "なし",
    waiting: "待ち",
    customerDemand: "客数",
    batchScaling: "バッチ数の調整",
    scaling: (scheduled, recommended, deficit, auto) =>
      `推奨${recommended}バッチ中${scheduled}バッチ（${deficit > 0 ? `${deficit}バッチ不足・` : "需要を満たしています・"}${auto ? "自動調整オン" : "自動調整オフ"}）`,
    capacity: "人員とオーブンの能力",
    stockStatus: "ショーケースの在庫状況",
    looseTrays: "ショーケースのバラ",
    looseStock: (pieces, capacity, sold, restocked) =>
      `バラのフィナンシェ ${pieces} / ${capacity}個（${sold}個販売・${restocked}個補充）`,
    ballotins: "ショーケースのバロタン",
    ballotinStock: (boxes, capacity, sold, restocked) =>
      `5個入りの箱 ${boxes} / ${capacity}箱（${sold}箱販売・${restocked}箱補充）`,
    barDrinks: "カフェバーのドリンク",
    arrivalSchedule: "注文の到着予定",
    handoff3d: "3Dの受け渡し位置（x, z）",
    walk3d: (from, to) => `3Dの歩行（${from} → ${to}）`,
    walkLeg: (metres, seconds, summary) =>
      `${metres} m・${seconds}秒（${summary}）`,
    unfinished: "未完了",
    late: (seconds) => `${durationJapanese(seconds)}遅れ`,
    onTime: "予定どおり",
    size: "量",
    sizeValue: (quantity, trays) => `フィナンシェ${quantity}個・天板${trays}枚`,
    dueBy: "期限",
    expectedFinish: "完了見込み",
    mass: "重量",
    waits: "待ち",
    task: "作業",
    assignment: "担当",
    robot: "ロボットアームとセル",
    noWorker: "作業者は不要",
    refillWave: "ショーケースの補充",
    refillWaveValue: (wave) =>
      `${wave}回目・バラのフィナンシェ+5個、金リボンのバロタン+2箱（15個）`,
    starts: "開始",
    approachWalk: "移動",
    walkSeconds: (metres, seconds) => `${metres} m（${seconds}秒）`,
    pickup: "受け取り・受け渡し",
    walkDistance: "3Dの歩行距離",
    carry: (metres, seconds) => `${metres} m（運搬${seconds}秒）`,
    plannedFinish: "完了予定",
    assignedTask: (batch, step, time) => `バッチ${batch}: ${step} · ${time}`,
    batchChip: (id) => `バッチ${id}`,
    waitButton: (seconds, start) =>
      `${durationJapanese(seconds)}待ち · ${start}`,
  },
});

type InspectorState = Pick<
  InspectorView,
  "selection" | "time" | "shift" | "variant"
>;

type InspectorActions = Pick<
  WorkflowSimulatorActions,
  "closeDock" | "select" | "observeOperation" | "goTo" | "inspectInterval"
>;

type Props = Readonly<{
  connection: SimulatorConnection;
  run: Run;
  open: boolean;
  state: InspectorState;
  actions: InspectorActions;
  /** The floor plan renders its selection and fit details into this. */
  layoutDetails: React.RefObject<HTMLDivElement | null>;
  openInputs: () => void;
}>;

export function InspectorDock(props: Props): React.ReactNode {
  const text = useMessages(MESSAGES);
  const details = useMessages(DETAILS_MESSAGES);
  const words = useMessages(SIMULATOR_WORDS);
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getActiveVitrineRushPreset,
    getActiveVitrineRushPreset,
  );
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getAutoScaleVitrineBatches,
    getAutoScaleVitrineBatches,
  );
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getVitrineDemandRevision,
    getVitrineDemandRevision,
  );
  const kind = props.state.selection.kind;
  const activeTab =
    kind === "resource"
      ? "workers"
      : kind === "station"
        ? "equipment"
        : "batches";
  const firstBatch = props.run.batches[0]?.id ?? "A";
  const firstWorker = props.run.resources[0]?.id ?? "human-1";
  const firstStation = stations[0]?.id ?? "stage";

  return (
    <section
      id="workflow-dock-inspector"
      className="workflow-dock workflow-dock-right workflow-inspector"
      hidden={!props.open}
      aria-label={text.inspector}
    >
      <DockHeader
        label={words.details}
        id="workflow-heading-Inspector"
        closeLabel={text.closeInspector}
        onClose={props.actions.closeDock}
      />
      <SegmentedControl
        ariaLabel={details.category}
        value={activeTab}
        options={[
          {
            value: "inputs",
            label: details.tabs.inputs,
            onSelect: props.openInputs,
          },
          {
            value: "batches",
            label: details.tabs.batches,
            onSelect: props.actions.select.bind(null, {
              kind: "batch",
              id: firstBatch,
            }),
          },
          {
            value: "workers",
            label: details.tabs.workers,
            onSelect: props.actions.select.bind(null, {
              kind: "resource",
              id: firstWorker,
            }),
          },
          {
            value: "equipment",
            label: details.tabs.equipment,
            onSelect: props.actions.select.bind(null, {
              kind: "station",
              id: firstStation,
            }),
          },
        ]}
      />
      {activeTab === "batches" && (
        <div className="workflow-batches workflow-entity-chips">
          {props.run.batches.map(renderBatchButton.bind(null, props))}
        </div>
      )}
      {activeTab === "workers" && (
        <div className="workflow-batches workflow-entity-chips">
          {props.run.resources.map(renderWorker.bind(null, props))}
        </div>
      )}
      {activeTab === "equipment" && (
        <div className="workflow-batches workflow-entity-chips">
          {stations.map(renderStation.bind(null, props))}
        </div>
      )}
      <Inspection {...props} />
      {props.state.selection.kind === "station" &&
      props.state.selection.id === "bake" ? (
        <OvenDetails {...props} />
      ) : null}
      {props.state.selection.kind === "station" &&
      props.state.selection.id === "pack" ? (
        <VitrineDetails {...props} />
      ) : null}
      <div
        className="workflow-layout-details"
        hidden={activeTab !== "equipment"}
        ref={props.layoutDetails}
      />
    </section>
  );
}

function OvenDetails(props: Props): React.ReactNode {
  const text = useMessages(MESSAGES);
  const run = props.run;
  return (
    <>
      {outageAt(run, props.state.time) && (
        <p className="workflow-notice">{text.ovenOut}</p>
      )}
      <section className="portal-band" aria-label={text.ovenCycles}>
        <h3>{text.ovenCycleCount(run.cycles.length)}</h3>
        {run.cycles.length === 0 ? (
          <p>{text.noCycle}</p>
        ) : (
          <div className="workflow-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">{text.cycleColumns.cycle}</th>
                  <th scope="col">{text.cycleColumns.batches}</th>
                  <th scope="col">{text.cycleColumns.trays}</th>
                  <th scope="col">{text.cycleColumns.start}</th>
                  <th scope="col">{text.cycleColumns.ends}</th>
                </tr>
              </thead>
              <tbody>{run.cycles.map(renderCycle.bind(null, props))}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function VitrineDetails(props: Props): React.ReactNode {
  const text = useMessages(MESSAGES);
  const details = useMessages(DETAILS_MESSAGES);
  const [reportNotice, setReportNotice] = React.useState<string | null>(null);
  const channelFilter = getActiveVitrineChannelFilter();
  const snapToWaves = getSnapVitrineOrdersToWaves();
  const stock = vitrineStockAt(props.run, props.state.time, vitrineDemand());
  const stockText = vitrineText(stock, props.run.end);
  const visibleOrders =
    channelFilter === "all"
      ? stock.orders
      : stock.orders.filter((o) => o.channel === channelFilter);
  const shiftServiceReport = summarizeVitrineShiftService(
    props.run,
    props.state.time,
    vitrineDemand(stock.rushPreset),
  );
  const hasCapacityDeficit =
    stock.batchDeficit > 0 ||
    stock.workerDeficit > 0 ||
    stock.ovenTrayDeficit > 0;
  return (
    <>
      <div className="workflow-presets" aria-label={text.demandPreset}>
        {VITRINE_RUSH_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={stock.rushPreset === preset.id}
            title={text.presetTitle(
              presetDescription(preset),
              preset.recommendedBatchCount,
              preset.recommendedWorkerCount,
              preset.recommendedOvenTrays,
            )}
            onClick={setActiveVitrineRushPreset.bind(null, preset.id)}
          >
            {presetName(preset)} ({preset.orderCount})
          </button>
        ))}
        <button
          type="button"
          aria-pressed={stock.autoScaleBatches}
          title={text.autoScaleTitle}
          onClick={() => setAutoScaleVitrineBatches(!stock.autoScaleBatches)}
        >
          {details.autoScale}
        </button>
        {hasCapacityDeficit && (
          <button
            type="button"
            title={stockText.capacity}
            onClick={applyRecommendedVitrineCapacity}
          >
            {details.applyRecommended(
              stock.recommendedBatchCount,
              stock.recommendedWorkerCount,
              stock.recommendedOvenTrays,
            )}
          </button>
        )}
      </div>
      {stock.waitingOrders.length > 0 && (
        <p className="workflow-notice">{stockText.status}</p>
      )}
      <section className="portal-band" aria-label={text.report}>
        <h3>{text.reportHeading(shiftServiceReport.fulfillmentRatePercent)}</h3>
        <dl className="workflow-plan61a-dl">
          <dt>{text.fulfillmentRate}</dt>
          <dd>
            {text.fulfillment(
              shiftServiceReport.fulfillmentRatePercent,
              shiftServiceReport.fulfilledOrders,
              shiftServiceReport.totalOrders,
              shiftServiceReport.waitingOrders,
            )}
          </dd>
          <dt>{text.stockoutWait}</dt>
          <dd>
            {text.stockout(
              shiftServiceReport.stockoutOrderCount,
              shiftServiceReport.meanStockoutWaitSeconds,
              shiftServiceReport.maxStockoutWaitSeconds,
            )}
          </dd>
          <dt>{text.barService}</dt>
          <dd>
            {text.bar(
              shiftServiceReport.servedBeverageCups,
              shiftServiceReport.totalBeverageCups,
              shiftServiceReport.meanBeverageWaitSeconds,
              shiftServiceReport.maxBeverageWaitSeconds,
            )}
          </dd>
        </dl>
        <div className="workflow-presets" aria-label={text.reportExports}>
          <button
            type="button"
            aria-label={text.reportJsonLabel}
            title={text.reportJsonTitle}
            onClick={() => {
              const payload = exportVitrineShiftServiceJson(
                props.run,
                props.state.time,
                vitrineDemand(stock.rushPreset),
              );
              downloadBakeryFile(
                `shift-customer-report-${stock.rushPreset}.json`,
                payload,
              );
              setReportNotice(
                text.downloadedJson(
                  `shift-customer-report-${stock.rushPreset}.json`,
                  shiftServiceReport.fulfillmentRatePercent,
                ),
              );
            }}
          >
            {text.reportJson}
          </button>
          <button
            type="button"
            aria-label={text.reportCsvLabel}
            title={text.reportCsvTitle}
            onClick={() => {
              const csv = exportVitrineShiftServiceCsv(
                props.run,
                props.state.time,
                vitrineDemand(stock.rushPreset),
              );
              downloadBakeryFile(
                `shift-customer-report-${stock.rushPreset}.csv`,
                csv,
                "text/csv;charset=utf-8",
              );
              setReportNotice(
                text.downloadedCsv(
                  `shift-customer-report-${stock.rushPreset}.csv`,
                  shiftServiceReport.totalOrders,
                ),
              );
            }}
          >
            {text.reportCsv}
          </button>
        </div>
        {reportNotice !== null && <p role="status">{reportNotice}</p>}
      </section>
      <section className="portal-band" aria-label={text.refillWaves}>
        <h3>{text.refillWaveCount(stock.refillWaves.length)}</h3>
        <div className="workflow-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{text.waveColumns.wave}</th>
                <th scope="col">{text.waveColumns.batch}</th>
                <th scope="col">{text.waveColumns.yield}</th>
                <th scope="col">{text.waveColumns.start}</th>
                <th scope="col">{text.waveColumns.stocked}</th>
              </tr>
            </thead>
            <tbody>
              {stock.refillWaves.map(renderRefillWaveRow.bind(null, props))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="portal-band" aria-label={text.customerOrders}>
        <h3>
          {text.customerOrderCount(
            stock.fulfilledOrders.length,
            stock.orders.length,
            stock.hasCustomArrivals ? stock.customArrivalCount : null,
          )}
        </h3>
        <OrderScheduleControls
          vitrine={stock}
          afterReset={
            <button
              type="button"
              aria-pressed={snapToWaves}
              aria-label={text.snapLabel}
              title={text.snapTitle}
              onClick={() => setSnapVitrineOrdersToWaves(!snapToWaves)}
            >
              {text.snap}
            </button>
          }
          end={stock.orders
            .filter((o) => o.isCustomOrder)
            .map((o) => (
              <button
                key={`remove-${o.id}`}
                type="button"
                aria-label={text.removeLabel(o.id)}
                title={text.removeTitle(o.id)}
                onClick={() => removeCustomVitrineOrder(o.id)}
              >
                {text.removeLabel(o.id)}
              </button>
            ))}
        />
        <div className="workflow-presets" aria-label={text.filterLabel}>
          <button
            type="button"
            data-channel-filter="all"
            aria-pressed={channelFilter === "all"}
            onClick={() => setActiveVitrineChannelFilter("all")}
          >
            {text.allOrders(stock.orders.length)}
          </button>
          {VITRINE_ORDER_CHANNELS.map((ch) => {
            const count = stock.orders.filter(
              (o) => o.channel === ch.id,
            ).length;
            return (
              <button
                key={ch.id}
                type="button"
                data-channel-filter={ch.id}
                aria-pressed={channelFilter === ch.id}
                onClick={() =>
                  setActiveVitrineChannelFilter(
                    channelFilter === ch.id ? "all" : ch.id,
                  )
                }
              >
                {channelName(ch)} ({count})
              </button>
            );
          })}
        </div>
        <div className="workflow-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{text.orderColumns.order}</th>
                <th scope="col">{text.orderColumns.channel}</th>
                <th scope="col">{text.orderColumns.items}</th>
                <th scope="col">{text.orderColumns.beverage}</th>
                <th scope="col">{text.orderColumns.time}</th>
                <th scope="col">{text.orderColumns.status}</th>
              </tr>
            </thead>
            <tbody>
              {visibleOrders.map(renderCustomerOrderRow.bind(null, props))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function renderRefillWaveRow(
  props: Props,
  wave: VitrineRefillWave,
): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  return (
    <tr key={wave.waveNumber}>
      <td>{text.wave(wave.waveNumber)}</td>
      <td>
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.select.bind(null, {
            kind: "batch",
            id: wave.batchId,
          })}
        >
          {text.batchLink(wave.batchId)}
        </button>
      </td>
      <td>{text.waveYield(wave.loosePiecesAdded, wave.ballotinBoxesAdded)}</td>
      <td>
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.goTo.bind(null, wave.refillStart)}
        >
          {clock(wave.refillStart)}
        </button>
      </td>
      <td>
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.goTo.bind(null, wave.completedAt)}
        >
          {clock(wave.completedAt)}
        </button>
      </td>
    </tr>
  );
}

function renderCustomerOrderRow(
  props: Props,
  ord: VitrineCustomerOrder,
): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  const details = DETAILS_MESSAGES[portalLanguage()];
  const channels = channelItems();
  const beverages = beverageItems();
  const itemSummary =
    ord.ballotinBoxes > 0 && ord.loosePieces > 0
      ? text.items.boxAndLoose(ord.ballotinBoxes, ord.loosePieces)
      : ord.ballotinBoxes > 0
        ? text.items.boxes(ord.ballotinBoxes)
        : text.items.loose(ord.loosePieces);
  const statusLabel =
    ord.status === "fulfilled"
      ? ord.fulfilledByWave !== null
        ? text.orderStatus.fulfilledWave(ord.fulfilledByWave)
        : text.orderStatus.fulfilled
      : ord.status === "waiting-refill"
        ? text.orderStatus.waiting
        : text.orderStatus.upcoming;
  const bevStatusLabel =
    ord.beverageStatus === "served"
      ? text.drinkStatus.served(ord.beverageWaitSeconds)
      : ord.beverageStatus === "brewing"
        ? text.drinkStatus.brewing
        : ord.beverageStatus === "queued-bar"
          ? text.drinkStatus.queued
          : text.drinkStatus.upcoming;
  return (
    <tr key={ord.id}>
      <td title={ord.label}>{ord.id}</td>
      <td>
        <div>{channelName({ id: ord.channel, label: ord.channelLabel })}</div>
        <Select.Root
          items={channels}
          value={ord.channel}
          onValueChange={(value) => {
            if (value === null) return;
            setVitrineOrderItems(ord.id, {
              channel: value as VitrineOrderChannel,
            });
          }}
        >
          <Select.Trigger
            aria-label={details.channelFor(ord.id)}
            title={text.channelTitle(ord.id)}
            style={{ marginTop: "0.2rem", maxWidth: "7.8rem" }}
          >
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {channels.map((ch) => (
              <Select.Item key={ch.value} value={ch.value}>
                {ch.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </td>
      <td>
        <div>{itemSummary}</div>
        <div
          style={{
            display: "flex",
            gap: "0.25rem",
            alignItems: "center",
            marginTop: "0.2rem",
          }}
        >
          <input
            type="number"
            aria-label={text.boxesLabel(ord.id)}
            min={0}
            max={8}
            step={1}
            value={ord.ballotinBoxes}
            title={text.boxesTitle(ord.id)}
            style={{ width: "3.1rem" }}
            onChange={(e) => {
              const val = Number(e.currentTarget.value);
              if (Number.isFinite(val) && val >= 0) {
                setVitrineOrderItems(ord.id, { ballotinBoxes: val });
              }
            }}
          />
          <small>{details.box}</small>
          <input
            type="number"
            aria-label={text.looseLabel(ord.id)}
            min={0}
            max={24}
            step={1}
            value={ord.loosePieces}
            title={text.looseTitle(ord.id)}
            style={{ width: "3.3rem" }}
            onChange={(e) => {
              const val = Number(e.currentTarget.value);
              if (Number.isFinite(val) && val >= 0) {
                setVitrineOrderItems(ord.id, { loosePieces: val });
              }
            }}
          />
          <small>{details.pieces}</small>
        </div>
      </td>
      <td title={ord.beverageEquipment}>
        <div>
          {orderBeverage(ord)} · {bevStatusLabel}
        </div>
        <div
          style={{
            display: "flex",
            gap: "0.25rem",
            alignItems: "center",
            marginTop: "0.2rem",
          }}
        >
          <input
            type="number"
            aria-label={text.cups(ord.id)}
            min={1}
            max={6}
            step={1}
            value={ord.beverageCount}
            title={text.cups(ord.id)}
            style={{ width: "2.9rem" }}
            onChange={(e) => {
              const val = Number(e.currentTarget.value);
              if (Number.isFinite(val) && val >= 1) {
                setVitrineOrderItems(ord.id, { beverageCount: val });
              }
            }}
          />
          <small>×</small>
          <Select.Root
            items={beverages}
            value={ord.beverageRecipe}
            onValueChange={(value) => {
              if (value === null) return;
              setVitrineOrderItems(ord.id, {
                beverageRecipe: value as CafeBeverageRecipeId,
              });
            }}
          >
            <Select.Trigger
              aria-label={details.beverageFor(ord.id)}
              title={text.beverageTitle(ord.id)}
              style={{ maxWidth: "10.5rem" }}
            >
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {beverages.map((bev) => (
                <Select.Item key={bev.value} value={bev.value}>
                  {bev.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </div>
      </td>
      <td>
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.goTo.bind(null, ord.orderedAt)}
        >
          {clock(ord.orderedAt)}
        </button>{" "}
        <input
          type="number"
          className="workflow-order-arrival-input"
          aria-label={text.arrivalLabel(ord.id)}
          min={1}
          max={180}
          step={1}
          value={ord.orderedAtMinutes}
          title={text.arrivalTitle(ord.id, ord.defaultOrderedAtMinutes)}
          style={{ width: "3.6rem", marginLeft: "0.25rem" }}
          onChange={(e) => {
            const val = Number(e.currentTarget.value);
            if (Number.isFinite(val) && val >= 1) {
              setVitrineOrderArrivalMinutes(ord.id, val);
            }
          }}
        />
        <small>{details.minutes}</small>
      </td>
      <td>{statusLabel}</td>
    </tr>
  );
}

function Inspection(props: Props): React.ReactNode {
  const text = useMessages(MESSAGES);
  const selection = props.state.selection;
  const context = selectionContext(props.run, selection, props.state.time);
  if (selection.kind === "task") {
    return context.task === null ? null : (
      <TaskInspection {...props} task={context.task} />
    );
  }
  if (selection.kind === "resource") {
    if (context.resource === null) return null;
    const assigned = workerTasks(props.run, context.resource.id);
    const zoneHandoffTasks = assigned.filter(
      (t) =>
        t.kind === "transfer" &&
        transferZoneHandoff(t.from, t.station, props.run.resources.length)
          .isZoneBoundary,
    );
    return (
      <>
        <dl>
          <dt>{text.worker}</dt>
          <dd>{context.resource.name}</dd>
          <dt>{text.staffRole}</dt>
          <dd>{staffRoleTitle(context.resource)}</dd>
          <dt>{text.assignedZone}</dt>
          <dd>{stationZoneName(context.resource.homeStation)}</dd>
          <dt>{text.homeStation}</dt>
          <dd>{stationName(context.resource.homeStation)}</dd>
          <dt>{text.zoneHandoffs}</dt>
          <dd>{text.crossZone(zoneHandoffTasks.length)}</dd>
          <dt>{text.status}</dt>
          <dd>
            <span
              className="workflow-status-pill"
              data-tone={context.task === null ? "completed" : "running"}
            >
              {context.task === null ? text.available : text.working}
            </span>
          </dd>
          {context.task !== null && (
            <>
              <dt>{text.currentStep}</dt>
              <dd>
                <button
                  type="button"
                  className="workflow-step-jump"
                  onClick={props.actions.inspectInterval.bind(
                    null,
                    context.task,
                  )}
                >
                  {describeStep(context.task)} ↗
                </button>
              </dd>
              <dt>{text.batch}</dt>
              <dd>
                <button
                  type="button"
                  className="workflow-step-jump"
                  onClick={props.actions.select.bind(null, {
                    kind: "batch",
                    id: context.task.batch,
                  })}
                >
                  {text.batchLink(context.task.batch)}
                </button>
              </dd>
              <dt>{text.equipment}</dt>
              <dd>
                {context.task.kind === "transfer"
                  ? `${stationName(context.task.from)} → ${stationName(context.task.station)}`
                  : stationName(context.task.station)}
              </dd>
              {context.task.kind === "transfer" && (
                <>
                  <dt>{text.zoneHandoff}</dt>
                  <dd>
                    {
                      transferZoneHandoff(
                        context.task.from,
                        context.task.station,
                        props.run.resources.length,
                      ).summary
                    }
                  </dd>
                </>
              )}
              <dt>{text.window}</dt>
              <dd>
                {clock(context.task.start)} → {clock(context.task.end)}
              </dd>
              {context.task.kind === "process" && (
                <>
                  <dt>{text.now}</dt>
                  <dd>{substepAt(context.task, props.state.time).label}</dd>
                  <dt>{text.applianceSink}</dt>
                  <dd>{substepAt(context.task, props.state.time).equipment}</dd>
                </>
              )}
            </>
          )}
        </dl>
        <details>
          <summary>{text.assignedTasks(assigned.length)}</summary>
          <ol className="workflow-assigned-tasks">
            {assigned.map(renderAssignedTask.bind(null, props))}
          </ol>
        </details>
      </>
    );
  }
  if (selection.kind === "station") {
    const status = machineAt(props.run, selection.id, props.state.time);
    const liveStation = station(selection.id, props.run.layout);
    const walkLegs = getLiveStationWalkLegs().filter(
      (leg) => leg.from === selection.id || leg.to === selection.id,
    );
    const vitrine =
      selection.id === "pack"
        ? vitrineStockAt(props.run, props.state.time, vitrineDemand())
        : null;
    const vitrineLines =
      vitrine === null ? null : vitrineText(vitrine, props.run.end);
    return (
      <dl>
        <dt>{text.station}</dt>
        <dd>{stationName(liveStation.id)}</dd>
        <dt>{text.kitchenZone}</dt>
        <dd>{stationZoneName(selection.id)}</dd>
        <dt>{text.status}</dt>
        <dd>{text.machineState[status.state]}</dd>
        <dt>{text.activity}</dt>
        <dd>{machineSummary(props.run, selection.id, props.state.time)}</dd>
        <dt>{text.batchesHere}</dt>
        <dd>{status.occupants.join(", ") || text.none}</dd>
        <dt>{text.waiting}</dt>
        <dd>{status.queue.join(", ") || text.none}</dd>
        {vitrine !== null && vitrineLines !== null && (
          <>
            <dt>{text.customerDemand}</dt>
            <dd>{vitrineLines.demand}</dd>
            <dt>{text.batchScaling}</dt>
            <dd>
              {text.scaling(
                vitrine.scheduledBatchCount,
                vitrine.recommendedBatchCount,
                vitrine.batchDeficit,
                vitrine.autoScaleBatches,
              )}
            </dd>
            <dt>{text.capacity}</dt>
            <dd>{vitrineLines.capacity}</dd>
            <dt>{text.stockStatus}</dt>
            <dd>{vitrineLines.status}</dd>
            <dt>{text.looseTrays}</dt>
            <dd>
              {text.looseStock(
                vitrine.loosePieces,
                vitrine.looseCapacity,
                vitrine.soldLoosePieces,
                vitrine.restockedLoosePieces,
              )}
            </dd>
            <dt>{text.ballotins}</dt>
            <dd>
              {text.ballotinStock(
                vitrine.ballotinBoxes,
                vitrine.ballotinCapacity,
                vitrine.soldBallotinBoxes,
                vitrine.restockedBallotinBoxes,
              )}
            </dd>
            <dt>{text.barDrinks}</dt>
            <dd>{vitrineLines.bar}</dd>
            <dt>{text.arrivalSchedule}</dt>
            <dd>{vitrineLines.arrivals}</dd>
          </>
        )}
        <dt>{text.handoff3d}</dt>
        <dd>
          {liveStation.handoff[0].toFixed(2)} m,{" "}
          {liveStation.handoff[1].toFixed(2)} m
        </dd>
        {walkLegs.map((leg) => (
          <React.Fragment key={`${leg.from}-${leg.to}`}>
            <dt>{text.walk3d(stationName(leg.from), stationName(leg.to))}</dt>
            <dd>
              {text.walkLeg(
                leg.distanceMeters.toFixed(2),
                leg.walkSeconds,
                leg.handoffSummary,
              )}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    );
  }

  const batch = props.run.batches.find(hasBatchId.bind(null, selection.id));
  if (!batch) {
    return null;
  }
  const current = batchAt(props.run, batch, props.state.time);
  const finish = batchFinishTime(props.run, batch.id);
  const isLate = finish !== null && finish > batch.deadline;
  const delayStatus =
    finish === null
      ? text.unfinished
      : isLate
        ? text.late(finish - batch.deadline)
        : text.onTime;
  const waits = batchTimeline(props.run, batch.id).filter(isWaitInterval);
  const stepSnapshot =
    current.kind === "process" || current.kind === "transfer"
      ? taskAt(props.run, current, props.state.time)
      : null;

  return (
    <>
      <dl>
        <dt>{text.size}</dt>
        <dd>{text.sizeValue(batch.quantity, batch.trays)}</dd>
        <dt>{text.currentStep}</dt>
        <dd>
          {current.kind === "process" || current.kind === "transfer" ? (
            <button
              type="button"
              className="workflow-step-jump"
              onClick={props.actions.inspectInterval.bind(null, current)}
            >
              {describeStep(current)} ↗
            </button>
          ) : (
            describeStep(current)
          )}
        </dd>
        {stepSnapshot !== null ? (
          <>
            <dt>{text.status}</dt>
            <dd>
              <span
                className="workflow-status-pill"
                data-tone={stepSnapshot.kind}
              >
                {taskStatusLabel(stepSnapshot.kind)}
              </span>
            </dd>
          </>
        ) : null}
        <dt>{text.dueBy}</dt>
        <dd>{clock(batch.deadline)}</dd>
        <dt>{text.expectedFinish}</dt>
        <dd className="workflow-finish-cell">
          <span>{finishLabel(props.run, batch.id)}</span>
          {finish !== null && (
            <span
              className="workflow-status-pill"
              data-tone={isLate ? "late" : "completed"}
            >
              {delayStatus}
            </span>
          )}
        </dd>
        {(current.kind === "process" || current.kind === "transfer") &&
        current.attended ? (
          <>
            <dt>{text.worker}</dt>
            <dd>{humanResource(props.run, current.executor).name}</dd>
          </>
        ) : null}
        {current.kind === "process" && (
          <>
            <dt>{text.now}</dt>
            <dd>{substepAt(current, props.state.time).label}</dd>
            <dt>{text.mass}</dt>
            <dd>{substepAt(current, props.state.time).massNote}</dd>
          </>
        )}
      </dl>
      {waits.length > 0 && (
        <section aria-label={text.waits}>
          <h3>
            {text.waits} <span className="workflow-count">{waits.length}</span>
          </h3>
          <div className="workflow-wait-links">
            {waits.map(renderWaitButton.bind(null, props))}
          </div>
        </section>
      )}
    </>
  );
}

function TaskInspection(
  props: Props & Readonly<{ task: BakeryTask }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const task = props.task;
  const status = taskAt(props.run, task, props.state.time);
  return (
    <dl>
      <dt>{text.task}</dt>
      <dd>{describeStep(task)}</dd>
      <dt>{text.status}</dt>
      <dd>
        <span className="workflow-status-pill" data-tone={status.kind}>
          {taskStatusLabel(status.kind)}
        </span>
      </dd>
      <dt>{text.batch}</dt>
      <dd>
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.select.bind(null, {
            kind: "batch",
            id: task.batch,
          })}
        >
          {text.batchLink(task.batch)}
        </button>
      </dd>
      <dt>{text.assignment}</dt>
      <dd>
        {task.attended ? (
          <button
            type="button"
            className="workflow-step-jump"
            onClick={props.actions.select.bind(null, {
              kind: "resource",
              id: task.executor,
            })}
          >
            {humanResource(props.run, task.executor).name} ·{" "}
            {staffRoleShort(humanResource(props.run, task.executor))} ↗
          </button>
        ) : task.kind === "native" ? (
          text.robot
        ) : (
          text.noWorker
        )}
      </dd>
      <dt>{text.equipment}</dt>
      <dd>
        {task.kind === "transfer"
          ? `${stationName(task.from)} → ${stationName(task.station)}`
          : stationName(task.station)}
      </dd>
      {task.kind === "transfer" && (
        <>
          <dt>{text.zoneHandoff}</dt>
          <dd>
            {
              transferZoneHandoff(
                task.from,
                task.station,
                props.run.resources.length,
              ).summary
            }
          </dd>
        </>
      )}
      {task.kind === "process" && (
        <>
          <dt>{text.kitchenZone}</dt>
          <dd>{stationZoneName(task.station)}</dd>
          <dt>{text.now}</dt>
          <dd>{substepAt(task, props.state.time).label}</dd>
          <dt>{text.mass}</dt>
          <dd>{substepAt(task, props.state.time).massNote}</dd>
          {task.operation === "pack" && (
            <>
              <dt>{text.refillWave}</dt>
              <dd>
                {text.refillWaveValue(
                  vitrineStockAt(
                    props.run,
                    props.state.time,
                    vitrineDemand(),
                  ).refillWaves.find((w) => w.batchId === task.batch)
                    ?.waveNumber ?? 1,
                )}
              </dd>
            </>
          )}
        </>
      )}
      <dt>{text.starts}</dt>
      <dd>
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.goTo.bind(null, task.start)}
        >
          {clock(task.start)}
        </button>
      </dd>
      {task.kind === "process" && task.attended && (
        <>
          <dt>{text.approachWalk}</dt>
          <dd>
            {text.walkSeconds(
              distance(task.emptyRoute).toFixed(2),
              Math.max(0, task.arrival - task.start),
            )}
          </dd>
        </>
      )}
      {task.kind === "transfer" && (
        <>
          <dt>{text.pickup}</dt>
          <dd>
            <button
              type="button"
              className="workflow-step-jump"
              onClick={props.actions.goTo.bind(null, task.pickup)}
            >
              {clock(task.pickup)}
            </button>
          </dd>
          <dt>{text.walkDistance}</dt>
          <dd>
            {text.carry(
              distance(task.route).toFixed(2),
              Math.max(0, task.loadedEnd - task.pickup),
            )}
          </dd>
          <dt>{text.approachWalk}</dt>
          <dd>
            {text.walkSeconds(
              distance(task.emptyRoute).toFixed(2),
              Math.max(0, task.pickupStart - task.start),
            )}
          </dd>
        </>
      )}
      <dt>{text.plannedFinish}</dt>
      <dd>
        {clock(task.end)}
        {task.end > props.run.end ? text.beyondShift : ""}
      </dd>
    </dl>
  );
}

function renderAssignedTask(props: Props, task: BakeryTask): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  return (
    <li key={task.id}>
      <button onClick={props.actions.inspectInterval.bind(null, task)}>
        {text.assignedTask(task.batch, describeStep(task), clock(task.start))}
      </button>
    </li>
  );
}

function renderWorker(props: Props, resource: HumanResource): React.ReactNode {
  const activeTask = selectionContext(
    props.run,
    { kind: "resource", id: resource.id },
    props.state.time,
  ).task;
  const tone = activeTask !== null ? "running" : "completed";
  return (
    <button
      key={resource.id}
      type="button"
      className="workflow-entity-chip"
      aria-pressed={
        props.state.selection.kind === "resource" &&
        props.state.selection.id === resource.id
      }
      onClick={props.actions.select.bind(null, {
        kind: "resource",
        id: resource.id,
      })}
    >
      <span className="workflow-chip-dot" data-tone={tone} aria-hidden="true" />
      {resource.name} · {staffRoleShort(resource)}
    </button>
  );
}

function renderBatchButton(props: Props, batch: Batch): React.ReactNode {
  const selectedId =
    props.state.selection.kind === "batch"
      ? props.state.selection.id
      : props.state.selection.kind === "task"
        ? selectionContext(props.run, props.state.selection, props.state.time)
            .batch?.id
        : null;
  const current = batchAt(props.run, batch, props.state.time);
  const tone =
    current.kind === "process" || current.kind === "transfer"
      ? "running"
      : current.kind === "wait"
        ? "late"
        : current.kind === "complete"
          ? "completed"
          : "idle";
  return (
    <button
      key={batch.id}
      type="button"
      className="workflow-entity-chip"
      aria-pressed={selectedId === batch.id}
      onClick={props.actions.select.bind(null, {
        kind: "batch",
        id: batch.id,
      })}
    >
      <span className="workflow-chip-dot" data-tone={tone} aria-hidden="true" />
      {MESSAGES[portalLanguage()].batchChip(batch.id)}
    </button>
  );
}

function renderCycle(props: Props, cycle: OvenCycle): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  return (
    <tr key={cycle.id}>
      <th scope="row">
        <button
          type="button"
          className="workflow-step-jump"
          onClick={props.actions.goTo.bind(null, cycle.start)}
        >
          {text.cycle(cycle.id)}
        </button>
      </th>
      <td>{cycle.batches.join(", ")}</td>
      <td>
        {cycle.trays} / {props.run.settings.ovenTrays}
      </td>
      <td>{clock(cycle.start)}</td>
      <td>
        {clock(cycle.end)}
        {cycle.end > props.run.end ? text.beyondShift : ""}
      </td>
    </tr>
  );
}

function renderStation(props: Props, item: Station): React.ReactNode {
  const status = machineAt(props.run, item.id, props.state.time);
  const tone =
    item.id === "bake" && outageAt(props.run, props.state.time)
      ? "failed"
      : status.occupants.length > 0
        ? "running"
        : status.queue.length > 0
          ? "late"
          : "idle";
  return (
    <button
      key={item.id}
      type="button"
      className="workflow-entity-chip"
      aria-pressed={
        props.state.selection.kind === "station" &&
        props.state.selection.id === item.id
      }
      onClick={props.actions.select.bind(null, {
        kind: "station",
        id: item.id,
      })}
    >
      <span className="workflow-chip-dot" data-tone={tone} aria-hidden="true" />
      {stationName(item.id)}
    </button>
  );
}

function renderWaitButton(props: Props, interval: Interval): React.ReactNode {
  const elapsed = Math.min(interval.end, props.run.end) - interval.start;
  return (
    <button
      key={interval.start}
      type="button"
      onClick={props.actions.inspectInterval.bind(null, interval)}
    >
      <span>{describeStep(interval)}</span>
      <small>
        {MESSAGES[portalLanguage()].waitButton(elapsed, clock(interval.start))}
      </small>
    </button>
  );
}

function isWaitInterval(interval: Interval): boolean {
  return interval.kind === "wait";
}

function batchFinishTime(run: Run, id: string): number | null {
  for (const item of run.completions) {
    if (item.batch === id) {
      return item.time;
    }
  }
  return null;
}

function hasBatchId(id: string, batch: Batch): boolean {
  return batch.id === id;
}
