import React from "react";
import {
  Check,
  Circle,
  Clock,
  LoaderCircle,
  TriangleAlert,
  ArrowUpRight,
} from "lucide-react";
import type { HostView, TaskView } from "@kiji-kinetics/production-simulation";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import { assertNever } from "@kiji-kinetics/std";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  type TraceStatus,
} from "@kiji-kinetics/ui/trace";
import { blockerDescription, taskTime } from "./oven-logistics";
import "@kiji-kinetics/ui/operations-trace.css";
import "./production-activity-trace.css";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The group of the tasks that change equipment over, by its key. */
const CHANGEOVERS = "Equipment changeovers";

/** The words of the task trace. Task and step names come from the engine. */
const MESSAGES = defineMessages({
  en: {
    unavailable:
      "Task activity is unavailable in this retained simulation build.",
    label: "Production activity",
    activity: "Task activity",
    simulation: "Simulation ·",
    none: "No tasks have entered this run.",
    unresolved:
      "An execution outcome is unresolved. The simulation must reconcile its accepted state before it can continue.",
    changeovers: CHANGEOVERS,
    task: {
      queued: "Queued",
      waiting: "Waiting",
      reserved: "Reserved",
      completed: "Completed",
      skipped: "Skipped after inspection",
      recoveryRequired: "Recovery required",
      recovery: (state: string) => `Recovery · ${state}`,
      recoveryFailed: "Recovery failed",
      failed: "Failed · resolved",
      cancelled: "Cancelled",
    },
    execution: {
      advancing: "In progress",
      paused: "Paused",
      "pause-requested": "Pause requested",
      blocked: "Blocked",
      "awaiting-inspection": "Awaiting inspection",
      "stopped-at-limit": "Execution limit reached",
      ready: "Ready",
      completed: "Run ended",
    },
    change: (resource: string, from: string, to: string) =>
      `Change ${resource} from ${from} to ${to}`,
    capacity: (units: number) => `${units} capacity units`,
    atRisk: "At risk",
    time: "Time (seconds):",
    atRiskOn: (appliance: string) => `At risk (${appliance}):`,
    blockers: "Task blockers",
    allocations: "Resource allocations",
    prerequisites: "Prerequisites",
    recorded: "Simulation result recorded",
    inspect: "Inspect task",
    reviewRecovery: "Review recovery",
  },
  ja: {
    unavailable:
      "この保存済みのシミュレーションビルドでは、作業の記録を表示できません。",
    label: "製造の作業",
    activity: "作業の記録",
    simulation: "シミュレーション ·",
    none: "この実行に入った作業はまだありません。",
    unresolved:
      "実行の結果が確定していません。シミュレーションを続ける前に、確定した状態と照合する必要があります。",
    changeovers: "設備の段取り替え",
    task: {
      queued: "順番待ち",
      waiting: "待ち",
      reserved: "予約済み",
      completed: "完了",
      skipped: "検品後にスキップ",
      recoveryRequired: "復旧が必要",
      recovery: (state) => `復旧 · ${state}`,
      recoveryFailed: "復旧に失敗",
      failed: "失敗 · 解決済み",
      cancelled: "取り消し",
    },
    execution: {
      advancing: "進行中",
      paused: "一時停止中",
      "pause-requested": "一時停止を待っています",
      blocked: "停止中",
      "awaiting-inspection": "検品待ち",
      "stopped-at-limit": "実行の上限に到達",
      ready: "準備完了",
      completed: "実行終了",
    },
    change: (resource, from, to) => `${resource}を${from}から${to}に切り替え`,
    capacity: (units) => `容量${units}単位`,
    atRisk: "要注意",
    time: "時間(秒):",
    atRiskOn: (appliance) => `要注意(${appliance}):`,
    blockers: "作業を止めているもの",
    allocations: "設備の割り当て",
    prerequisites: "前提条件",
    recorded: "シミュレーションの結果を記録しました",
    inspect: "作業を確認",
    reviewRecovery: "復旧を確認",
  },
});

type Props = Readonly<{
  view: HostView;
  select(task: string): void;
  reviewRecovery(): void;
  atRisk?: ReadonlyMap<string, ApplianceTaskRisk>;
}>;

/** The accepted simulation view owns every state. This component never dispatches work. */
export function ProductionActivityTrace(props: Props): React.ReactNode {
  const messages = MESSAGES[portalLanguage()];
  if (props.view.logistics.kind === "unavailable")
    return <p>{messages.unavailable}</p>;
  const tasks = props.view.logistics.tasks;
  const groups = new Map<string, TaskView[]>();
  for (const task of tasks) {
    const groupId =
      task.subject.kind === "workflow" ? task.subject.instance : CHANGEOVERS;
    const group = groups.get(groupId) ?? [];
    group.push(task);
    groups.set(groupId, group);
  }
  return (
    <Trace
      className="operations-trace production-activity-trace"
      aria-label={messages.label}
    >
      <p className="operations-trace-context">
        {messages.activity}{" "}
        <span>
          {messages.simulation}{" "}
          <span className="production-activity-seconds">
            {(props.view.time / 1_000_000).toFixed(1)}
          </span>{" "}
          s
        </span>
      </p>
      {tasks.length === 0 && <p>{messages.none}</p>}
      {Array.from(groups.entries()).map(renderGroup.bind(null, props))}
      {props.view.cells.some(unresolvedCell) && (
        <p role="status">{messages.unresolved}</p>
      )}
    </Trace>
  );
}

function renderGroup(
  props: Props,
  [identity, tasks]: [string, TaskView[]],
): React.ReactNode {
  return (
    <section
      key={identity}
      className="production-activity-group"
      aria-label={groupTitle(identity)}
    >
      <h4>{groupTitle(identity)}</h4>
      <Trace>{tasks.map(renderTask.bind(null, props))}</Trace>
    </section>
  );
}

function groupTitle(identity: string): string {
  if (identity === CHANGEOVERS) return MESSAGES[portalLanguage()].changeovers;
  const match = /^(.*)#(\d+)$/u.exec(identity);
  if (match)
    return `${displayName(match[1] ?? identity)} · ${Number(match[2]) + 1}`;
  return displayName(identity);
}
function displayName(value: string): string {
  const label = value.replaceAll("-", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function unresolvedCell(cell: HostView["cells"][number]): boolean {
  return cell.hold === "unresolved";
}

function taskLabel(task: TaskView, view: HostView): string {
  const words = MESSAGES[portalLanguage()].task;
  switch (task.kind) {
    case "waiting":
      return task.blockers.length === 0 ? words.queued : words.waiting;
    case "reserved":
      return words.reserved;
    case "executing":
      return executionLabel(view);
    case "completed":
      return words.completed;
    case "skipped":
      return words.skipped;
    case "recovery-required":
      return words.recoveryRequired;
    case "recovering":
      return words.recovery(executionLabel(view));
    case "recovery-failed":
      return words.recoveryFailed;
    case "failed":
      return words.failed;
    case "cancelled":
      return words.cancelled;
    default:
      return assertNever(task);
  }
}
function executionLabel(view: HostView): string {
  const words = MESSAGES[portalLanguage()].execution;
  const kind = view.status.kind;
  switch (kind) {
    case "advancing":
    case "awaiting-execution":
      return words.advancing;
    case "paused":
    case "pause-requested":
    case "blocked":
    case "awaiting-inspection":
    case "stopped-at-limit":
    case "ready":
    case "completed":
      return words[kind];
    default:
      return assertNever(kind);
  }
}
function isAdvancing(view: HostView): boolean {
  return (
    view.status.kind === "advancing" ||
    view.status.kind === "awaiting-execution"
  );
}
function taskStatus(task: TaskView, view: HostView): TraceStatus {
  switch (task.kind) {
    case "executing":
    case "recovering":
      return isAdvancing(view) ? "running" : "pending";
    case "completed":
      return "completed";
    case "recovery-required":
    case "recovery-failed":
    case "failed":
      return "error";
    case "waiting":
    case "reserved":
    case "cancelled":
    case "skipped":
      return "pending";
    default:
      return assertNever(task);
  }
}
function taskIcon(task: TaskView, status: TraceStatus): typeof Check {
  if (status === "error") return TriangleAlert;
  if (status === "running") return LoaderCircle;
  if (task.kind === "completed") return Check;
  if (task.kind === "waiting" || task.kind === "reserved") return Clock;
  return Circle;
}
function taskTitle(task: TaskView): string {
  switch (task.subject.kind) {
    case "workflow":
      return displayName(task.subject.key);
    case "changeover":
      return MESSAGES[portalLanguage()].change(
        task.subject.resource,
        task.subject.from,
        task.subject.to,
      );
    default:
      return assertNever(task.subject);
  }
}
function prerequisiteLabel(
  tasks: readonly TaskView[],
  current: TaskView,
  identity: string,
): string {
  for (const target of tasks) {
    if (target.id !== identity) continue;
    if (
      target.subject.kind === "workflow" &&
      (current.subject.kind !== "workflow" ||
        current.subject.instance !== target.subject.instance)
    )
      return `${taskTitle(target)} · ${groupTitle(target.subject.instance)}`;
    return taskTitle(target);
  }
  return identity;
}
function renderTask(props: Props, task: TaskView): React.ReactNode {
  const messages = MESSAGES[portalLanguage()];
  const status = taskStatus(task, props.view);
  const Icon = taskIcon(task, status);
  const risk = props.atRisk?.get(task.id);
  const blockers: React.ReactNode[] = [];
  if (task.kind === "waiting")
    for (const [index, blocker] of task.blockers.entries())
      blockers.push(<li key={index}>{blockerDescription(blocker)}</li>);
  const resources: React.ReactNode[] = [];
  if (props.view.logistics.kind === "available")
    for (const resource of props.view.logistics.resources)
      for (const allocation of resource.allocations)
        if (allocation.task === task.id)
          resources.push(
            <li key={resource.id}>
              {resource.id} · {allocation.kind} ·{" "}
              {messages.capacity(allocation.units)}
            </li>,
          );
  const prerequisites: React.ReactNode[] = [];
  if (
    props.view.logistics.kind === "available" &&
    props.view.logistics.dependencies !== null
  )
    for (const dependency of props.view.logistics.dependencies)
      if (dependency.task === task.id)
        prerequisites.push(
          <li key={dependency.prerequisite}>
            <button
              type="button"
              className="production-task-button"
              onClick={props.select.bind(null, dependency.prerequisite)}
            >
              {prerequisiteLabel(
                props.view.logistics.tasks,
                task,
                dependency.prerequisite,
              )}
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </li>,
        );
  return (
    <TraceCollapsible
      key={task.id}
      defaultOpen={status === "error"}
      data-task-id={task.id}
      data-at-risk={risk !== undefined ? "true" : undefined}
    >
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon spinning={status === "running"}>
            <Icon />
          </TraceIcon>
          <TraceTitle>{taskTitle(task)}</TraceTitle>
          <TraceDescription>
            <span>{taskLabel(task, props.view)}</span>
            {risk !== undefined && (
              <span className="appliance-risk-badge" data-risk="at-risk">
                {messages.atRisk}
              </span>
            )}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <p className="production-task-time">
          {messages.time} {taskTime(task)}
        </p>
        {risk !== undefined && (
          <p className="appliance-risk-detail" data-task-at-risk={task.id}>
            <strong>{messages.atRiskOn(risk.appliance)}</strong> {risk.reason}
          </p>
        )}
        {blockers.length > 0 && (
          <ul aria-label={messages.blockers}>{blockers}</ul>
        )}
        {resources.length > 0 && (
          <>
            <h4>{messages.allocations}</h4>
            <ul>{resources}</ul>
          </>
        )}
        {prerequisites.length > 0 && (
          <>
            <h4>{messages.prerequisites}</h4>
            <ul className="production-task-prerequisites">{prerequisites}</ul>
          </>
        )}
        {task.kind === "completed" && (
          <p className="operations-trace-receipt">
            <Check size={14} />
            {messages.recorded}
          </p>
        )}
        <div className="operations-trace-actions">
          <button
            className="production-task-button"
            type="button"
            onClick={props.select.bind(null, task.id)}
          >
            {messages.inspect}
          </button>
          {(task.kind === "recovery-required" ||
            task.kind === "recovery-failed") && (
            <button
              className="production-task-button"
              type="button"
              onClick={props.reviewRecovery}
            >
              {messages.reviewRecovery}
            </button>
          )}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
