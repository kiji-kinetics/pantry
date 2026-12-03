import type React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type {
  CarrierStoreView,
  CompiledScenario,
  HostView,
  ResourceView,
  TaskView,
} from "@kiji-kinetics/production-simulation";
import { seconds, type TaskSelection } from "./oven-logistics";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The words of the factory overview. Store, task and resource ids stay. */
const MESSAGES = defineMessages({
  en: {
    title: "Factory overview",
    committed: (at: string) =>
      `Committed at ${at} seconds. Positions show tray custody and reserved arrivals. Each cell has its own physical world.`,
    route: "Transfer route",
    routeNote:
      "Arrows show planned transfers, including tray return. Task buttons show current waits and work.",
    shared: "Shared resources and equipment",
    sharedFloor: "Shared floor",
    slots: (occupied: number, reserved: number, capacity: number) =>
      `${occupied} occupied + ${reserved} reserved / ${capacity} slots`,
    present: (occupants: string) => `Present: ${occupants}`,
    empty: "Empty",
    waiting: "Waiting for a slot or tray:",
    reserved: "Reserved arrival:",
    physical: "Physical transfer",
    declared: "Declared handling",
    noTransfer: "No active transfer",
    noInterval: "No accepted capacity interval",
    lastInterval: (from: string, to: string, units: string) =>
      `Last interval ${from}–${to} s: ${units}`,
    enabled: "Admission enabled",
    withheld: "Admission withheld",
    capacity: (capacity: number) => `${capacity} capacity`,
    noAllocation: "No current allocation",
  },
  ja: {
    title: "厨房の概要",
    committed: (at) =>
      `${at}秒で確定。各位置に天板の所在と予約済みの到着を表示します。各セルにはそれぞれの物理空間があります。`,
    route: "移送の経路",
    routeNote:
      "矢印は天板の返却を含む予定の移送です。作業のボタンは現在の待ちと作業を表します。",
    shared: "共有の設備",
    sharedFloor: "共有の床",
    slots: (occupied, reserved, capacity) =>
      `使用中${occupied} + 予約${reserved} / ${capacity}枠`,
    present: (occupants) => `あるもの: ${occupants}`,
    empty: "空",
    waiting: "枠または天板を待っている作業:",
    reserved: "予約済みの到着:",
    physical: "物理的な移送",
    declared: "申告した取り扱い",
    noTransfer: "進行中の移送はありません",
    noInterval: "確定した容量の区間はありません",
    lastInterval: (from, to, units) => `最後の区間 ${from}–${to} s: ${units}`,
    enabled: "受け付け可",
    withheld: "受け付け停止中",
    capacity: (capacity) => `容量${capacity}`,
    noAllocation: "現在の割り当てはありません",
  },
});

type Props = TaskSelection &
  Readonly<{
    scenario: CompiledScenario;
    view: Pick<HostView, "time" | "logistics" | "schedulingHistory">;
  }>;

/** A logical floor plan. Every occupant and reservation comes from the host. */
export function FactoryOverview(props: Props): React.ReactNode {
  const { view } = props;
  if (
    props.scenario.id !== "plan-70-recurring-cold-cell" ||
    view.logistics.kind !== "available"
  )
    return null;
  const messages = MESSAGES[portalLanguage()];
  return (
    <section aria-label={messages.title} data-time={view.time}>
      <h3>{messages.title}</h3>
      <p>{messages.committed(seconds(view.time))}</p>
      <div className="factory-positions">
        {view.logistics.carrierStores.map(positionCard.bind(null, props))}
      </div>
      <h4>{messages.route}</h4>
      <p>{messages.routeNote}</p>
      <ol className="factory-transfers">{transferRoute(props)}</ol>
      <h4>{messages.shared}</h4>
      <div className="factory-positions">
        {view.logistics.resources.map(resourceCard.bind(null, props))}
      </div>
    </section>
  );
}

function taskButton(selection: TaskSelection, task: string): React.ReactNode {
  return (
    <button
      key={task}
      aria-pressed={selection.selected === task}
      onClick={selection.select.bind(null, task)}
    >
      {task}
    </button>
  );
}

function positionCard(props: Props, store: CarrierStoreView): React.ReactNode {
  let cell: string | null = null;
  for (const definition of props.scenario.storages)
    if (definition.id === store.id) cell = definition.cell;
  const waiting: React.ReactNode[] = [];
  if (props.view.logistics.kind === "available")
    for (const queue of props.view.logistics.queues)
      if (queue.kind === "storage" && queue.id === store.id)
        for (const task of queue.tasks) waiting.push(taskButton(props, task));
  const messages = MESSAGES[portalLanguage()];
  return (
    <article
      key={store.id}
      data-factory-position={store.id}
      data-full={
        store.occupants.length + store.reservations.length === store.capacity
      }
    >
      <h4>{store.id}</h4>
      <p>{cell ?? messages.sharedFloor}</p>
      <p>
        {messages.slots(
          store.occupants.length,
          store.reservations.length,
          store.capacity,
        )}
      </p>
      <p>{messages.present(store.occupants.join(", ") || messages.empty)}</p>
      {store.reservations.map(reservationCard.bind(null, props))}
      {waiting.length > 0 && (
        <div>
          <p>{messages.waiting}</p>
          {waiting}
        </div>
      )}
    </article>
  );
}

function reservationCard(
  selection: TaskSelection,
  reservation: CarrierStoreView["reservations"][number],
): React.ReactNode {
  return (
    <p key={reservation.task}>
      {MESSAGES[portalLanguage()].reserved} {reservation.carrier}{" "}
      {taskButton(selection, reservation.task)}
    </p>
  );
}

function transferRoute(props: Props): React.ReactNode[] {
  const messages = MESSAGES[portalLanguage()];
  const route: React.ReactNode[] = [];
  for (const workflow of props.scenario.workflows)
    for (const definition of workflow.tasks)
      for (const [index, move] of definition.carriers.entries()) {
        if (move.kind !== "move") continue;
        const tasks: React.ReactNode[] = [];
        if (props.view.logistics.kind === "available")
          for (const task of props.view.logistics.tasks)
            if (
              task.subject.kind === "workflow" &&
              task.subject.key === definition.key &&
              activeTask(task)
            )
              tasks.push(
                <li key={task.id}>
                  {taskButton(props, task.id)}: {task.kind}
                </li>,
              );
        route.push(
          <li
            key={`${workflow.id}/${definition.key}/${index}`}
            data-factory-transfer={definition.key}
          >
            <strong>
              {move.from} → {move.to}
            </strong>
            <p>
              {definition.key} ·{" "}
              {definition.executor.kind === "native"
                ? messages.physical
                : messages.declared}
            </p>
            {tasks.length > 0 ? <ul>{tasks}</ul> : <p>{messages.noTransfer}</p>}
          </li>,
        );
      }
  return route;
}

function activeTask(task: TaskView): boolean {
  switch (task.kind) {
    case "waiting":
      for (const blocker of task.blockers)
        if (blocker.kind === "prerequisite" || blocker.kind === "release")
          return false;
      return true;
    case "reserved":
    case "executing":
    case "recovery-required":
    case "recovering":
    case "recovery-failed":
      return true;
    case "completed":
    case "skipped":
    case "failed":
    case "cancelled":
      return false;
    default:
      return assertNever(task);
  }
}

function resourceCard(props: Props, resource: ResourceView): React.ReactNode {
  const tasks: React.ReactNode[] = [];
  for (const allocation of resource.allocations)
    tasks.push(
      <li key={allocation.task}>
        {taskButton(props, allocation.task)}: {allocation.kind} (
        {allocation.units})
      </li>,
    );
  const messages = MESSAGES[portalLanguage()];
  let classification = messages.noInterval;
  if (props.view.schedulingHistory.kind === "available")
    for (const entry of props.view.schedulingHistory.resources) {
      if (entry.resource !== resource.id) continue;
      const last = entry.intervals.at(-1);
      if (last !== undefined)
        classification = messages.lastInterval(
          seconds(last.start),
          seconds(last.end),
          Object.entries(last.units)
            .filter(positiveCategory)
            .map(categoryLabel)
            .join(", "),
        );
    }
  return (
    <article key={resource.id} data-factory-resource={resource.id}>
      <h4>{resource.id}</h4>
      <p>
        {resource.available ? messages.enabled : messages.withheld} ·{" "}
        {messages.capacity(resource.capacity)}
      </p>
      {tasks.length > 0 ? <ul>{tasks}</ul> : <p>{messages.noAllocation}</p>}
      <p>{classification}</p>
    </article>
  );
}
function positiveCategory(entry: [string, number]): boolean {
  return entry[1] > 0;
}
function categoryLabel(entry: [string, number]): string {
  return `${entry[1]} ${entry[0]}`;
}
