import type {
  Blocker,
  CarrierStoreView,
  LogisticsView,
  QueueView,
  ResourceView,
  TaskView,
} from "@kiji-kinetics/production-simulation";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { ovenText } from "./oven-messages";
import type React from "react";

type AllocationKind = ResourceView["allocations"][number]["kind"];

/** The words of the logistics tables and of a task's state and blockers. */
const MESSAGES = defineMessages({
  en: {
    unavailable:
      "This retained execution build does not expose logistics observations. Its saved run can continue with cell progress.",
    label: "Committed logistics",
    intro:
      "Tasks, queues, and capacity share the simulation time above. Queue counts use tasks. A task can wait in several queues.",
    queues: "Waiting queues",
    type: "Type",
    destination: "Destination or resource",
    waitingTasks: "Waiting tasks",
    noQueue: "No tasks wait for capacity or a cell.",
    allocations: "Resource allocations",
    resource: "Resource",
    capacityUnits: "Capacity units",
    availability: "Availability",
    allocationColumn: "Allocations",
    position: "Position / cycle",
    carriers: "Carrier storage",
    storage: "Storage",
    carrierSlots: "Carrier slots",
    occupied: "Occupied",
    reserved: "Reserved for arrival",
    tasks: "Workflow tasks",
    instance: "Instance / task",
    state: "State",
    time: "Time (seconds)",
    blockers: "Blockers",
    taskCount: (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`,
    queueKind: {
      resource: "resource",
      storage: "storage",
      cell: "cell",
    } satisfies Record<QueueView["kind"], string>,
    allocation: (units: number, kind: AllocationKind, since: string) =>
      `${units} ${kind} since ${since} s`,
    resourceKind: {
      capacity: "capacity",
      batch: "batch",
      worker: "worker",
    } satisfies Record<ResourceView["kind"], string>,
    admission: "Admission enabled",
    withheld: "Admission withheld",
    unallocated: "Unallocated",
    batchPhase: {
      idle: "idle",
      loading: "loading",
      running: "running",
      unloading: "unloading",
    } satisfies Record<NonNullable<ResourceView["batchPhase"]>, string>,
    empty: "Empty",
    none: "None",
    taskState: {
      waiting: "waiting",
      reserved: "reserved",
      skipped: "skipped",
      executing: "executing",
      completed: "completed",
      "recovery-required": "recovery-required",
      recovering: "recovering",
      "recovery-failed": "recovery-failed",
      failed: "failed",
      cancelled: "cancelled",
    } satisfies Record<TaskView["kind"], string>,
    waitingSince: (since: string) => `Waiting since ${since}`,
    reservedAt: (at: string) => `Reserved at ${at}`,
    skipped: (at: string, inspection: string, outcome: "accept" | "reject") =>
      `Skipped at ${at} after ${inspection}: ${outcome}`,
    awaitsPhysics: (start: string) => `Started ${start}; end awaits physics`,
    scheduledEnd: (start: string, end: string) =>
      `${start} → ${end} (scheduled end)`,
    startedFailed: (start: string, failed: string) =>
      `Started ${start}; failed ${failed}`,
    failedResolved: (failed: string, resolved: string) =>
      `Failed ${failed}; resolved ${resolved}`,
    cancelled: (at: string, cause: string) => `Cancelled ${at} by ${cause}`,
    blocker: {
      release: (at: string) => `Release at ${at} seconds`,
      inspection: (task: string) => `Inspection required: ${task}`,
      prerequisite: (task: string) => `Prerequisite: ${task}`,
      workers: (workers: string) => `No available worker: ${workers}`,
      resource: (resource: string, reason: string) =>
        `Resource ${resource}: ${reason}`,
      batchCycle: (resource: string, reason: string) =>
        `Batch resource ${resource}: ${reason}`,
      configuration: (resource: string, required: string, current: string) =>
        `Resource ${resource}: requires ${required}, currently ${current}`,
      material: (amount: number, unit: string, product: string) =>
        `Missing ${amount} ${unit} of ${product}`,
      carrier: (store: string) => `No available carrier in ${store}`,
      destination: (storage: string) =>
        `Destination ${storage}: capacity unavailable`,
      cellSlot: (cell: string) => `Cell ${cell}: carrier slot occupied`,
      cellState: (cell: string) => `Cell ${cell}: physical state unavailable`,
    },
    requestedBy: "Requested by ",
    atRisk: "At risk",
    selected: "Selected oven task",
    checkFailed: (appliance: string) =>
      `Appliance check failed (${appliance}):`,
  },
  ja: {
    unavailable:
      "この保持された実行ビルドは、物流の観測を出しません。保存した実行は、セルの進み具合のまま続けられます。",
    label: "確定した物流",
    intro:
      "作業、待ち行列、容量は、上のシミュレーション時刻を共有します。待ち行列の数は作業の数です。1つの作業が複数の待ち行列で待つこともあります。",
    queues: "待ち行列",
    type: "種類",
    destination: "行き先またはリソース",
    waitingTasks: "待っている作業",
    noQueue: "容量やセルを待っている作業はありません。",
    allocations: "リソースの割り当て",
    resource: "リソース",
    capacityUnits: "容量の単位数",
    availability: "受け入れ",
    allocationColumn: "割り当て",
    position: "位置 / サイクル",
    carriers: "キャリアの置き場",
    storage: "置き場",
    carrierSlots: "キャリアの枠",
    occupied: "使用中",
    reserved: "到着用に予約",
    tasks: "ワークフローの作業",
    instance: "インスタンス / 作業",
    state: "状態",
    time: "時刻 (秒)",
    blockers: "待ちの理由",
    taskCount: (count) => `${count}件`,
    queueKind: { resource: "リソース", storage: "置き場", cell: "セル" },
    allocation: (units, kind, since) =>
      `${units} ${ALLOCATION_JA[kind]} (${since} s から)`,
    resourceKind: { capacity: "容量", batch: "バッチ", worker: "作業者" },
    admission: "受け入れ可",
    withheld: "受け入れ停止",
    unallocated: "割り当てなし",
    batchPhase: {
      idle: "待機",
      loading: "投入中",
      running: "稼働中",
      unloading: "取り出し中",
    },
    empty: "空",
    none: "なし",
    taskState: {
      waiting: "待ち",
      reserved: "予約済み",
      skipped: "省略",
      executing: "実行中",
      completed: "完了",
      "recovery-required": "復旧が必要",
      recovering: "復旧中",
      "recovery-failed": "復旧に失敗",
      failed: "失敗",
      cancelled: "取り消し",
    },
    waitingSince: (since) => `${since} から待ち`,
    reservedAt: (at) => `${at} に予約`,
    skipped: (at, inspection, outcome) =>
      `${inspection} の後、${at} に省略: ${outcome === "accept" ? "合格" : "不合格"}`,
    awaitsPhysics: (start) => `${start} に開始。終了は物理演算を待っています`,
    scheduledEnd: (start, end) => `${start} → ${end} (予定の終了)`,
    startedFailed: (start, failed) => `${start} に開始。${failed} に失敗`,
    failedResolved: (failed, resolved) =>
      `${failed} に失敗。${resolved} に解決`,
    cancelled: (at, cause) => `${at} に取り消し (${cause})`,
    blocker: {
      release: (at) => `${at} 秒に開放`,
      inspection: (task) => `検査が必要: ${task}`,
      prerequisite: (task) => `前提の作業: ${task}`,
      workers: (workers) => `空いている作業者がいません: ${workers}`,
      resource: (resource, reason) => `リソース ${resource}: ${reason}`,
      batchCycle: (resource, reason) =>
        `バッチのリソース ${resource}: ${reason}`,
      configuration: (resource, required, current) =>
        `リソース ${resource}: ${required} が必要、現在は ${current}`,
      material: (amount, unit, product) =>
        `${product} が ${amount} ${unit} 足りません`,
      carrier: (store) => `${store} に空いているキャリアがありません`,
      destination: (storage) => `行き先 ${storage}: 容量がありません`,
      cellSlot: (cell) => `セル ${cell}: キャリアの枠が使用中`,
      cellState: (cell) => `セル ${cell}: 物理状態が分かりません`,
    },
    requestedBy: "依頼元: ",
    atRisk: "リスクあり",
    selected: "選んだオーブンの作業",
    checkFailed: (appliance) => `機器の確認に失敗 (${appliance}):`,
  },
});

const ALLOCATION_JA: Readonly<Record<AllocationKind, string>> = {
  reserved: "予約",
  occupied: "使用中",
  held: "保持",
};

/** The words of the logistics views in the Portal's language. */
export function logisticsText(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

export type TaskSelection = Readonly<{
  selected: string | null;
  select(task: string): void;
  /** Tasks flagged at risk by recipe appliance physics (Refactor 16, step 15B / D3). */
  atRisk?: ReadonlyMap<string, ApplianceTaskRisk>;
}>;

type Props = TaskSelection & Readonly<{ view: LogisticsView }>;

export function OvenLogistics(props: Props) {
  const { view } = props;
  const text = MESSAGES[portalLanguage()];
  if (view.kind === "unavailable") return <p>{text.unavailable}</p>;
  return (
    <section aria-label={text.label}>
      <h3>{ovenText().panel.logistics}</h3>
      <p>{text.intro}</p>
      <div
        className="oven-logistics-scroll"
        tabIndex={0}
        aria-label={text.queues}
      >
        <table className="oven-workspace-cells">
          <caption>{text.queues}</caption>
          <thead>
            <tr>
              <th>{text.type}</th>
              <th>{text.destination}</th>
              <th>{text.waitingTasks}</th>
            </tr>
          </thead>
          <tbody>{view.queues.map(queueRow.bind(null, props))}</tbody>
        </table>
        {view.queues.length === 0 && <p>{text.noQueue}</p>}
      </div>
      <div
        className="oven-logistics-scroll"
        tabIndex={0}
        aria-label={text.allocations}
      >
        <table className="oven-workspace-cells">
          <caption>{text.allocations}</caption>
          <thead>
            <tr>
              <th>{text.resource}</th>
              <th>{text.capacityUnits}</th>
              <th>{text.availability}</th>
              <th>{text.allocationColumn}</th>
              <th>{text.position}</th>
            </tr>
          </thead>
          <tbody>{view.resources.map(resourceRow.bind(null, props))}</tbody>
        </table>
      </div>
      <div
        className="oven-logistics-scroll"
        tabIndex={0}
        aria-label={text.carriers}
      >
        <table className="oven-workspace-cells">
          <caption>{text.carriers}</caption>
          <thead>
            <tr>
              <th>{text.storage}</th>
              <th>{text.carrierSlots}</th>
              <th>{text.occupied}</th>
              <th>{text.reserved}</th>
            </tr>
          </thead>
          <tbody>{view.carrierStores.map(storageRow.bind(null, props))}</tbody>
        </table>
      </div>
      <div
        className="oven-logistics-scroll"
        tabIndex={0}
        aria-label={text.tasks}
      >
        <table className="oven-workspace-cells">
          <caption>{text.tasks}</caption>
          <thead>
            <tr>
              <th>{text.instance}</th>
              <th>{text.state}</th>
              <th>{text.time}</th>
              <th>{text.blockers}</th>
            </tr>
          </thead>
          <tbody>{view.tasks.map(taskRow.bind(null, props))}</tbody>
        </table>
      </div>
    </section>
  );
}

function taskAnchor(task: string): string {
  return `oven-task-${encodeURIComponent(task)}`;
}

function taskLink(selection: TaskSelection, task: string): React.ReactNode {
  return (
    <a
      key={task}
      href={`#${taskAnchor(task)}`}
      onClick={selection.select.bind(null, task)}
    >
      {task}
    </a>
  );
}

function queueRow(selection: TaskSelection, queue: QueueView): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  return (
    <tr
      key={`${queue.kind}:${queue.id}`}
      data-queue={queue.id}
      data-kind={queue.kind}
    >
      <td>{text.queueKind[queue.kind]}</td>
      <td>{queue.id}</td>
      <td>
        <span>{text.taskCount(queue.tasks.length)}</span>
        <ul>{queue.tasks.map(queueTask.bind(null, selection))}</ul>
      </td>
    </tr>
  );
}

function queueTask(selection: TaskSelection, task: string): React.ReactNode {
  return <li key={task}>{taskLink(selection, task)}</li>;
}

function allocation(
  selection: TaskSelection,
  allocation: ResourceView["allocations"][number],
): React.ReactNode {
  return (
    <li key={`${allocation.task}:${allocation.kind}`}>
      {taskLink(selection, allocation.task)}:{" "}
      {MESSAGES[portalLanguage()].allocation(
        allocation.units,
        allocation.kind,
        seconds(allocation.since),
      )}
    </li>
  );
}

function resourceRow(
  selection: TaskSelection,
  resource: ResourceView,
): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  return (
    <tr key={resource.id} data-resource={resource.id}>
      <td>
        {resource.id} ({text.resourceKind[resource.kind]})
      </td>
      <td>{resource.capacity}</td>
      <td>{resource.available ? text.admission : text.withheld}</td>
      <td>
        {resource.allocations.length === 0 ? (
          text.unallocated
        ) : (
          <ul>{resource.allocations.map(allocation.bind(null, selection))}</ul>
        )}
      </td>
      <td>
        {resource.position}
        {resource.batchPhase !== null &&
          ` / ${text.batchPhase[resource.batchPhase]}`}
      </td>
    </tr>
  );
}

function reservation(
  selection: TaskSelection,
  reservation: CarrierStoreView["reservations"][number],
): React.ReactNode {
  return (
    <li key={reservation.task}>
      {reservation.carrier}: {taskLink(selection, reservation.task)}
    </li>
  );
}

function storageRow(
  selection: TaskSelection,
  storage: CarrierStoreView,
): React.ReactNode {
  const text = MESSAGES[portalLanguage()];
  return (
    <tr key={storage.id} data-storage={storage.id}>
      <td>{storage.id}</td>
      <td>{storage.capacity}</td>
      <td>
        {storage.occupants.length}: {storage.occupants.join(", ") || text.empty}
      </td>
      <td>
        {storage.reservations.length === 0 ? (
          text.none
        ) : (
          <ul>{storage.reservations.map(reservation.bind(null, selection))}</ul>
        )}
      </td>
    </tr>
  );
}

export function seconds(time: number): string {
  return (time / 1_000_000).toFixed(3);
}

export function taskTime(task: TaskView): string {
  const text = MESSAGES[portalLanguage()];
  switch (task.kind) {
    case "waiting":
      return text.waitingSince(seconds(task.since));
    case "reserved":
      return text.reservedAt(seconds(task.reservedAt));
    case "skipped":
      return text.skipped(
        seconds(task.completedAt),
        task.inspection,
        task.outcome,
      );
    case "executing":
      return task.completesAt === null
        ? text.awaitsPhysics(seconds(task.startedAt))
        : text.scheduledEnd(seconds(task.startedAt), seconds(task.completesAt));
    case "completed":
      return `${seconds(task.startedAt)} → ${seconds(task.completedAt)}`;
    case "recovery-required":
    case "recovering":
    case "recovery-failed":
      return text.startedFailed(
        seconds(task.startedAt),
        seconds(task.failedAt),
      );
    case "failed":
      return text.failedResolved(
        seconds(task.failedAt),
        seconds(task.resolvedAt),
      );
    case "cancelled":
      return text.cancelled(seconds(task.cancelledAt), task.cause);
    default:
      return assertNever(task);
  }
}

function blockerItem(blocker: Blocker, index: number): React.ReactNode {
  return <li key={index}>{blockerDescription(blocker)}</li>;
}

export function blockerDescription(blocker: Blocker): string {
  const text = MESSAGES[portalLanguage()].blocker;
  switch (blocker.kind) {
    case "release":
      return text.release(seconds(blocker.at));
    case "inspection":
      return text.inspection(blocker.task);
    case "prerequisite":
      return text.prerequisite(blocker.task);
    case "workers":
      return text.workers(blocker.workers.join(", "));
    case "resource":
      return text.resource(blocker.resource, blocker.reason);
    case "batch-cycle":
      return text.batchCycle(blocker.resource, blocker.reason);
    case "configuration":
      return text.configuration(
        blocker.resource,
        blocker.required,
        blocker.current,
      );
    case "material":
      return text.material(
        blocker.missing.amount,
        blocker.missing.unit,
        blocker.product,
      );
    case "carrier":
      return text.carrier(blocker.store);
    case "destination":
      return text.destination(blocker.storage);
    case "cell-slot":
      return text.cellSlot(blocker.cell);
    case "cell-state":
      return text.cellState(blocker.cell);
    default:
      return assertNever(blocker);
  }
}

function taskRow(selection: TaskSelection, task: TaskView): React.ReactNode {
  const risk = selection.atRisk?.get(task.id);
  const text = MESSAGES[portalLanguage()];
  return (
    <tr
      key={task.id}
      id={taskAnchor(task.id)}
      data-task={task.id}
      data-kind={task.kind}
      data-at-risk={risk !== undefined ? "true" : undefined}
      data-selected={selection.selected === task.id}
    >
      <td>
        <button
          aria-pressed={selection.selected === task.id}
          onClick={selection.select.bind(null, task.id)}
        >
          {taskSubject(task.subject)}
        </button>
        {task.subject.kind === "changeover" && (
          <p>
            {text.requestedBy}
            {taskLink(selection, task.subject.cause)}
          </p>
        )}
      </td>
      <td>
        {text.taskState[task.kind]}
        {risk !== undefined && (
          <>
            {" "}
            <span
              className="appliance-risk-badge"
              data-risk="at-risk"
              title={risk.reason}
            >
              {text.atRisk}
            </span>
          </>
        )}
      </td>
      <td>{taskTime(task)}</td>
      <td>
        {task.kind === "waiting" ? (
          <ul>{task.blockers.map(blockerItem)}</ul>
        ) : risk !== undefined ? (
          <span className="appliance-risk-inline">{risk.reason}</span>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}

function taskSubject(subject: TaskView["subject"]): React.ReactNode {
  switch (subject.kind) {
    case "workflow":
      return (
        <>
          {subject.instance}
          <br />
          {subject.key}
        </>
      );
    case "changeover":
      return (
        <>
          {subject.resource}
          <br />
          {subject.from} → {subject.to}
        </>
      );
    default:
      return assertNever(subject);
  }
}

export function SelectedOvenTask(
  props: Readonly<{ task: TaskView; risk?: ApplianceTaskRisk | undefined }>,
) {
  const { task, risk } = props;
  const text = MESSAGES[portalLanguage()];
  return (
    <section
      aria-label={text.selected}
      data-selected-task={task.id}
      data-at-risk={risk !== undefined ? "true" : undefined}
    >
      <h3>{task.id}</h3>
      <p>
        {text.taskState[task.kind]} · {taskTime(task)}
        {risk !== undefined && (
          <>
            {" "}
            <span className="appliance-risk-badge" data-risk="at-risk">
              {text.atRisk}
            </span>
          </>
        )}
      </p>
      {risk !== undefined && (
        <p className="appliance-risk-detail" data-task-at-risk={task.id}>
          <strong>{text.checkFailed(risk.appliance)}</strong> {risk.reason}
        </p>
      )}
      {task.kind === "waiting" && <ul>{task.blockers.map(blockerItem)}</ul>}
    </section>
  );
}
