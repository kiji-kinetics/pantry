import type React from "react";
import type {
  CompiledScenario,
  HostView,
  WaitInterval,
} from "@kiji-kinetics/production-simulation";
import { canonicalJson } from "@kiji-kinetics/std";
import { downloadBakeryFile } from "../workflow-simulator/file-download";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";

/** Compact, read-only results. Recording packs and host histories stay with the run. */
export type FactoryResult = Readonly<{
  orders: OrderMetrics;
  identity: string;
  group: string;
  bundle: string;
  arrivalSeconds: number;
  bufferSlots: number;
  holds: string;
  controlRevision: number;
  endSeconds: number;
  output: number;
  fullBufferSeconds: number;
  sourceBlockedSeconds: number;
  carrierWaitSeconds: number;
  bakerOccupiedSeconds: number;
}>;

type OrderMetrics =
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{
      kind: "available";
      completed: number;
      meanLeadSeconds: number | null;
      maximumLeadSeconds: number | null;
      drainSeconds: number | null;
    }>;

function orderMetrics(view: HostView): OrderMetrics {
  if (view.production.kind === "unavailable") return { kind: "unavailable" };
  let count = 0;
  let total = 0;
  let maximum = 0;
  let lastArrival: number | null = null;
  for (const order of view.production.orders) {
    lastArrival =
      lastArrival === null
        ? order.arrivedAt
        : Math.max(lastArrival, order.arrivedAt);
    if (order.kind !== "completed") continue;
    count += 1;
    total += order.leadTime;
    maximum = Math.max(maximum, order.leadTime);
  }
  return {
    kind: "available",
    completed: count,
    meanLeadSeconds: count === 0 ? null : total / count / 1e6,
    maximumLeadSeconds: count === 0 ? null : maximum / 1e6,
    drainSeconds: lastArrival === null ? null : (view.time - lastArrival) / 1e6,
  };
}

/** Only completed fixed-route runs with complete accepted histories can enter a comparison. */
export function factoryResult(
  scenario: CompiledScenario,
  bundle: string,
  view: HostView,
): FactoryResult | null {
  if (
    scenario.id !== "plan-70-recurring-cold-cell" ||
    view.status.kind !== "completed"
  )
    return null;
  if (
    view.storageHistory.kind !== "available" ||
    view.resourceHistory.kind !== "available" ||
    view.schedulingHistory.kind !== "available"
  )
    return null;
  for (const history of [
    view.storageHistory,
    view.resourceHistory,
    view.schedulingHistory,
  ])
    if (history.after !== 0 || history.through !== view.time) return null;
  const arrival = scenario.arrivals[0];
  if (scenario.arrivals.length !== 1 || arrival?.kind !== "periodic")
    return null;
  let slots = 0;
  let full = 0;
  let baker: number | null = null;
  let output: number | null = null;
  for (const store of view.storageHistory.storages)
    if (store.storage === "intermediate-buffer") {
      slots = store.slots;
      full = store.fullSeconds;
    }
  for (const resource of view.resourceHistory.resources)
    if (resource.resource === "baker") baker = resource.occupiedUnitSeconds;
  for (const total of view.totals)
    if (total.destination === "completed-items" && total.unit === "each")
      output = total.amount;
  if (slots === 0 || baker === null || output === null) return null;
  // Only buffer capacity and planned availability may differ within a group.
  // Recipe, arrivals, equipment, limits, stock and retained engine must match.
  const { sources, storages, availability, workflows, ...common } = scenario;
  const group = canonicalJson({
    common,
    bundle,
    storages: storages.map(comparisonStorage),
    workflows: workflows.map(comparisonWorkflow),
  });
  return {
    orders: orderMetrics(view),
    identity: canonicalJson({
      bundle,
      scenario,
      controlRevision: view.controlRevision,
      events: view.events,
    }),
    group,
    bundle,
    arrivalSeconds: arrival.interval / 1e6,
    bufferSlots: slots,
    holds: availability.map(holdLabel).join(", ") || "None",
    controlRevision: view.controlRevision,
    endSeconds: view.time / 1e6,
    output,
    fullBufferSeconds: full,
    sourceBlockedSeconds: sumWaits(
      view.schedulingHistory.waits,
      "to-buffer",
      "destination",
      "intermediate-buffer",
    ),
    carrierWaitSeconds: sumWaits(
      view.schedulingHistory.waits,
      "admit",
      "carrier",
      "tray-store",
    ),
    bakerOccupiedSeconds: baker,
  };
}
function comparisonStorage(
  store: CompiledScenario["storages"][number],
): unknown {
  if (store.id === "intermediate-buffer")
    return { id: store.id, cell: store.cell, capacity: { kind: "carriers" } };
  return store;
}
function comparisonWorkflow(
  workflow: CompiledScenario["workflows"][number],
): unknown {
  return { id: workflow.id, demand: workflow.demand, tasks: workflow.tasks };
}
function holdLabel(hold: CompiledScenario["availability"][number]): string {
  return `${hold.resource} ${hold.interval.start / 1e6}–${hold.interval.end / 1e6} s`;
}
function sumWaits(
  waits: readonly WaitInterval[],
  key: string,
  kind: "destination" | "carrier",
  storage: string,
): number {
  let duration = 0;
  for (const wait of waits) {
    if (!wait.task.endsWith(`/${key}`)) continue;
    for (const blocker of wait.blockers)
      if (
        (kind === "destination" &&
          blocker.kind === "destination" &&
          blocker.storage === storage) ||
        (kind === "carrier" &&
          blocker.kind === "carrier" &&
          blocker.store === storage)
      ) {
        duration += wait.end - wait.start;
        break;
      }
  }
  return duration / 1e6;
}

/** The words of the route comparison. Exported results keep English. */
const MESSAGES = defineMessages({
  en: {
    label: "Factory comparisons",
    title: "Compare completed routes",
    keep: "Keep a completed result, then close this run and choose another case. Results remain while this workspace stays open. Export them before leaving.",
    same: "Each table uses the same arrivals, recipe, equipment, and engine. Compare buffer sizes with the same receiving hold. Overload cases have a separate table.",
    keepButton: "Keep completed result",
    export: "Export comparison results",
    clear: "Clear comparison results",
    note: "Times cover the whole run. Wait totals use task-seconds and can overlap. Buffer-full time includes reserved slots. Output measures completed items; end time includes tray return.",
    table: (seconds: number) => `Comparison at ${seconds} second arrivals`,
    caption: (seconds: number) => `Arrivals every ${seconds} s · engine`,
    columns: [
      "Buffer slots",
      "Receiving hold",
      "Output (items)",
      "End (s)",
      "Mean lead (s)",
      "Maximum lead (s)",
      "Drain after last arrival (s)",
      "Buffer full (s)",
      "Source blocked (task-s)",
      "Tray wait (task-s)",
      "Baker occupied (s)",
      "Control revision",
    ] as readonly string[],
    unavailable: "Unavailable in retained build",
    noOrders: "No orders",
  },
  ja: {
    label: "厨房の比較",
    title: "完了した経路を比べる",
    keep: "完了した結果を残してから、この実行を閉じて別のケースを選んでください。結果はこのワークスペースを開いているあいだ残ります。離れる前にエクスポートしてください。",
    same: "各表は同じ到着、レシピ、設備、エンジンを使います。同じ受け取り待ちでバッファの大きさを比べます。過負荷のケースは別の表です。",
    keepButton: "完了した結果を残す",
    export: "比較の結果をエクスポート",
    clear: "比較の結果を消去",
    note: "時間は実行全体の値です。待ちの合計は作業秒で、重なることがあります。バッファが満杯の時間には予約済みの枠を含みます。出来高は完了した品数で、終了時刻には天板の返却を含みます。",
    table: (seconds) => `${seconds}秒ごとの到着での比較`,
    caption: (seconds) => `${seconds}秒ごとに到着 · エンジン`,
    columns: [
      "バッファの枠",
      "受け取り待ち",
      "出来高(品)",
      "終了(s)",
      "平均リードタイム(s)",
      "最長リードタイム(s)",
      "最後の到着後の払い出し(s)",
      "バッファ満杯(s)",
      "元の停止(作業秒)",
      "天板待ち(作業秒)",
      "ベーカーの稼働(s)",
      "操作の版",
    ],
    unavailable: "保存済みビルドでは利用できません",
    noOrders: "注文なし",
  },
});

type Props = Readonly<{
  results: readonly FactoryResult[];
  current: FactoryResult | null;
  capture(result: FactoryResult): void;
  clear(): void;
}>;
export function FactoryComparison(props: Props): React.ReactNode {
  const groups = new Map<string, FactoryResult[]>();
  for (const result of props.results) {
    const group = groups.get(result.group) ?? [];
    group.push(result);
    groups.set(result.group, group);
  }
  const messages = useMessages(MESSAGES);
  return (
    <section aria-label={messages.label}>
      <h3>{messages.title}</h3>
      <p>{messages.keep}</p>
      <p>{messages.same}</p>
      <button
        disabled={props.current === null}
        onClick={captureCurrent.bind(null, props)}
      >
        {messages.keepButton}
      </button>
      <button
        disabled={props.results.length === 0}
        onClick={exportResults.bind(null, props.results)}
      >
        {messages.export}
      </button>
      <button disabled={props.results.length === 0} onClick={props.clear}>
        {messages.clear}
      </button>
      {Array.from(groups.values()).map(comparisonTable.bind(null, messages))}
      <p>{messages.note}</p>
    </section>
  );
}
function captureCurrent(props: Props): void {
  if (props.current !== null) props.capture(props.current);
}
function exportResults(results: readonly FactoryResult[]): void {
  downloadBakeryFile(
    "factory-comparisons.json",
    JSON.stringify(results, null, 2),
  );
}
type Words = (typeof MESSAGES)["en"];

function comparisonTable(
  messages: Words,
  results: FactoryResult[],
): React.ReactNode {
  const first = results[0];
  if (first === undefined) return null;
  return (
    <div
      key={first.group}
      className="oven-logistics-scroll"
      tabIndex={0}
      aria-label={messages.table(first.arrivalSeconds)}
    >
      <table className="oven-workspace-cells">
        <caption>
          {messages.caption(first.arrivalSeconds)} {first.bundle.slice(0, 12)}
        </caption>
        <thead>
          <tr>{messages.columns.map(columnHeading)}</tr>
        </thead>
        <tbody>{results.map(resultRow.bind(null, messages))}</tbody>
      </table>
    </div>
  );
}
function columnHeading(column: string): React.ReactNode {
  return <th key={column}>{column}</th>;
}
function resultRow(messages: Words, result: FactoryResult): React.ReactNode {
  return (
    <tr key={result.identity} data-comparison-result={result.arrivalSeconds}>
      <td>{result.bufferSlots}</td>
      <td>{result.holds}</td>
      <td>{result.output}</td>
      <td>{result.endSeconds.toFixed(3)}</td>
      <td>{orderMetric(messages, result.orders, "meanLeadSeconds")}</td>
      <td>{orderMetric(messages, result.orders, "maximumLeadSeconds")}</td>
      <td>{orderMetric(messages, result.orders, "drainSeconds")}</td>
      <td>{result.fullBufferSeconds.toFixed(3)}</td>
      <td>{result.sourceBlockedSeconds.toFixed(3)}</td>
      <td>{result.carrierWaitSeconds.toFixed(3)}</td>
      <td>{result.bakerOccupiedSeconds.toFixed(3)}</td>
      <td>{result.controlRevision}</td>
    </tr>
  );
}

function orderMetric(
  messages: Words,
  metrics: OrderMetrics,
  key: "meanLeadSeconds" | "maximumLeadSeconds" | "drainSeconds",
): string {
  if (metrics.kind === "unavailable") return messages.unavailable;
  const value = metrics[key];
  return value === null ? messages.noOrders : value.toFixed(3);
}
