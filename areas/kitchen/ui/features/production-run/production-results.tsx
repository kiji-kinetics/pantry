import {
  blankMeasuredSixHourShiftTemplate,
  compareMeasuredSixHourShift,
  compareShiftMetric,
  parseMeasuredSixHourShift,
} from "@kiji-kinetics/production-simulation/recipes/bakery/shift-report";
import React from "react";
import type {
  ProductionReport,
  OrderResult,
  ReportedQuantity,
  StockBalance,
} from "@kiji-kinetics/production-simulation";
import type {
  ShiftReport,
  ShiftHour,
  ShiftMetric,
  Measurement,
  MeasuredSixHourShift,
  MeasuredSixHourMetricComparison,
} from "@kiji-kinetics/production-simulation/recipes/bakery/shift-report";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { downloadBakeryFile } from "../shared/file-download";
import { AppliancePhysicsReportSection } from "./appliance-physics-report";
import type { ApplianceScheduleFeedbackResult } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-schedule-feedback";
import { seconds } from "./oven-logistics";
import type { ApplianceReportState } from "./recipe-appliance-report";
import type { Variant } from "@kiji-kinetics/type-utils";

const MAX_SIX_HOUR_MEASUREMENT_BYTES = 1024 * 1024;

type Band = MeasuredSixHourMetricComparison["shopBandStatus"];

/*
 * The words of the Results panel (Plan 101). Product names, metric labels,
 * reasons and the basis of each metric come from the engine and stay as
 * they are.
 */
const MESSAGES = defineMessages({
  en: {
    retained: "This retained build does not expose order and material results.",
    title: "Production results",
    summary: (seconds: string, orders: number) =>
      `From 0 to ${seconds} seconds. ${orders} orders completed. Open orders retain their original arrival time.`,
    elapsed: "Elapsed:",
    completedOrders: "Completed orders:",
    activeStock: "Active stock:",
    leadTimes: "Order lead times",
    order: "Order",
    state: "State",
    arrival: "Arrival (s)",
    leadTime: "Lead time or current age (s)",
    noOrders: "No customer or production orders recorded in this interval.",
    output: "Reported output",
    destination: "Destination",
    role: "Role",
    product: "Product",
    quantity: "Quantity",
    perSecond: "Per second",
    noOutput: "No reported output recorded in this interval.",
    material: "Material in the factory",
    remaining: "Remaining quantity",
    held: "Held quantity",
    noMaterial: "No remaining or held material recorded in this interval.",
    hideDepleted: (count: number) =>
      `Hide ${count} depleted materials (0 balance)`,
    showDepleted: (count: number) =>
      `Show ${count} depleted materials (0 balance)`,
    currentAge: (age: string) => `${age} (current age)`,
    failedAt: (at: string) => `Failed at ${at}`,
    orderState: {
      open: "open",
      completed: "completed",
      failed: "failed",
    } satisfies Record<OrderResult["kind"], string>,
    noElapsed: "No elapsed time",
    unavailableReason: (reason: string) => `Unavailable: ${reason}`,
    evidence: "6-hour shift evidence",
    completedShift: "Completed shift",
    partialShift: "Partial shift",
    assumed: "Assumed timings / Uncalibrated",
    planning:
      ". Assumed timings / Uncalibrated. Reference ranges are planning assumptions.",
    observed: (count: number) => `0 / ${count} observed`,
    inRange: (within: number, count: number) =>
      `${within} / ${count} in assumed range`,
    hourly: "Hourly task activity",
    hour: "Hour",
    starts: "Starts",
    completions: "Completions",
    busy: "Worker busy (s)",
    share: "Activity share (%)",
    metricsCaption: "Observed metrics and assumed ranges",
    metric: "Metric",
    observedColumn: "Observed",
    assumedRange: "Assumed range",
    comparison: "Comparison",
    basis: "Basis",
    trace: "Accepted task dependency trace",
    traceSummary: (events: number, links: number) => (
      <>
        <strong>{events}</strong> recorded task events and{" "}
        <strong>{links}</strong> execution and prerequisite links. This view has
        no lot lineage or appliance recovery evidence.
      </>
    ),
    tooLarge: "Choose a 6-hour measured-shift JSON file smaller than 1 MiB.",
    unreadable: "The 6-hour measured-shift file could not be read.",
    shopComparison: "6-hour shop shift comparison",
    compareNote:
      "Compare observed shop metrics and carryover counts with this simulated shift. The file stays in this browser tab.",
    importFile: "Import measured 6-hour shift JSON",
    template: "Download blank 6-hour measurement template",
    reading: "Reading 6-hour shop measurements…",
    unchanged: (message: string) => `${message} Current results are unchanged.`,
    site: "Site",
    shift: "Shift",
    start: "Start",
    reorder: "Reorder threshold",
    opening: "Opening shelf",
    ending: "Ending shelf",
    coldHold: "Max cold hold",
    units: (count: number) => `${count} units`,
    observation: "6-hour shop shift observation against simulated run",
    shopObserved: "Shop observed",
    simulated: "Simulated",
    signedError: "Signed error (sim − shop)",
    shopBand: "Shop vs assumed band",
    notGiven: "Not given",
    band: {
      "within-assumption": "Within assumed range",
      "outside-assumption": "Outside assumed range",
    } satisfies Record<Exclude<Band, "unavailable">, string>,
    hourNumber: (hour: number) => `Hour ${hour}`,
  },
  ja: {
    retained: "この保存済みビルドには、注文と材料の結果がありません。",
    title: "製造の結果",
    summary: (seconds, orders) =>
      `0〜${seconds}秒。完了した注文は${orders}件です。未完了の注文は元の到着時刻のままです。`,
    elapsed: "経過:",
    completedOrders: "完了した注文:",
    activeStock: "在庫のある材料:",
    leadTimes: "注文のリードタイム",
    order: "注文",
    state: "状態",
    arrival: "到着(s)",
    leadTime: "リードタイムまたは経過時間(s)",
    noOrders: "この期間に記録されたお客様または製造の注文はありません。",
    output: "報告された出来高",
    destination: "行き先",
    role: "役割",
    product: "商品",
    quantity: "数量",
    perSecond: "毎秒",
    noOutput: "この期間に記録された出来高はありません。",
    material: "厨房の材料",
    remaining: "残量",
    held: "確保済みの量",
    noMaterial: "この期間に記録された残りの材料や確保済みの材料はありません。",
    hideDepleted: (count) => `使い切った材料${count}件を隠す(残量0)`,
    showDepleted: (count) => `使い切った材料${count}件を表示(残量0)`,
    currentAge: (age) => `${age}(経過中)`,
    failedAt: (at) => `${at}で失敗`,
    orderState: {
      open: "未完了",
      completed: "完了",
      failed: "失敗",
    },
    noElapsed: "経過時間なし",
    unavailableReason: (reason) => `利用できません: ${reason}`,
    evidence: "6時間シフトの記録",
    completedShift: "完了したシフト",
    partialShift: "途中のシフト",
    assumed: "仮定の所要時間 / 未校正",
    planning: "。仮定の所要時間 / 未校正。基準の範囲は計画上の仮定です。",
    observed: (count) => `0 / ${count}件を観測`,
    inRange: (within, count) => `${within} / ${count}件が仮定の範囲内`,
    hourly: "1時間ごとの作業",
    hour: "時間",
    starts: "開始",
    completions: "完了",
    busy: "作業者の稼働(s)",
    share: "作業の割合(%)",
    metricsCaption: "観測した指標と仮定の範囲",
    metric: "指標",
    observedColumn: "観測値",
    assumedRange: "仮定の範囲",
    comparison: "比較",
    basis: "根拠",
    trace: "作業の依存関係の記録",
    traceSummary: (events, links) => (
      <>
        記録した作業イベントは<strong>{events}</strong>
        件、実行と前提のつながりは<strong>{links}</strong>
        件です。この表示にはロットの系譜と機器の復旧の記録はありません。
      </>
    ),
    tooLarge: "1 MiB未満の6時間シフトの測定JSONファイルを選んでください。",
    unreadable: "6時間シフトの測定ファイルを読み込めませんでした。",
    shopComparison: "6時間の店舗シフトとの比較",
    compareNote:
      "店舗で観測した指標と持ち越し数を、このシミュレーションのシフトと比べます。ファイルはこのブラウザのタブから出ません。",
    importFile: "6時間シフトの測定JSONを読み込む",
    template: "6時間の測定用の空のテンプレートをダウンロード",
    reading: "6時間の店舗の測定値を読み込み中…",
    unchanged: (message) => `${message} 現在の結果は変わっていません。`,
    site: "店舗",
    shift: "シフト",
    start: "開始",
    reorder: "発注の目安",
    opening: "開店時の棚",
    ending: "閉店時の棚",
    coldHold: "最長の冷蔵保管",
    units: (count) => `${count}個`,
    observation: "6時間の店舗シフトの観測とシミュレーションの比較",
    shopObserved: "店舗の観測値",
    simulated: "シミュレーション",
    signedError: "差(シミュレーション − 店舗)",
    shopBand: "店舗と仮定の範囲",
    notGiven: "未記入",
    band: {
      "within-assumption": "仮定の範囲内",
      "outside-assumption": "仮定の範囲外",
    },
    hourNumber: (hour) => `${hour}時間目`,
  },
});

type Words = (typeof MESSAGES)["en"];

/** The words of a band: inside or outside the assumed range, or unavailable. */
function bandLabel(band: Band): string {
  const language = portalLanguage();
  return band === "unavailable"
    ? COMMON_MESSAGES[language].unavailable
    : MESSAGES[language].band[band];
}

export function ProductionResults({
  time,
  results,
  shift,
  applianceReport,
  selectedTask,
  selectTask,
  rerunApplianceReport,
  applianceFeedback,
  applyApplianceFeedback,
}: Readonly<{
  time: number;
  results: ProductionReport | null;
  shift: ShiftReport;
  applianceReport?: ApplianceReportState;
  selectedTask?: string | null;
  selectTask?: (task: string) => void;
  rerunApplianceReport?: () => void;
  applianceFeedback?: ApplianceScheduleFeedbackResult | null;
  applyApplianceFeedback?: () => void;
}>): React.ReactNode {
  const [showDepletedStock, setShowDepletedStock] = React.useState(false);
  const messages = useMessages(MESSAGES);
  if (results === null) return <p>{messages.retained}</p>;
  const sortedReported = [...results.reported].sort((a, b) => {
    const aActive = a.amount > 0 ? 0 : 1;
    const bActive = b.amount > 0 ? 0 : 1;
    return aActive - bActive;
  });
  const activeStock = results.stock.filter(
    (s) => s.remaining > 0 || s.held > 0,
  );
  const depletedStock = results.stock.filter(
    (s) => s.remaining === 0 && s.held === 0,
  );
  const visibleStock =
    showDepletedStock || activeStock.length === 0
      ? [...activeStock, ...depletedStock]
      : activeStock;
  return (
    <section
      aria-label={messages.title}
      className="production-results-panel"
      data-time={time}
    >
      <div className="production-results-header">
        <div>
          <h3>{messages.title}</h3>
          <p>{messages.summary(seconds(time), results.ordersCompleted)}</p>
        </div>
        <div className="production-results-pills">
          <span className="production-results-pill">
            {messages.elapsed} <strong>{seconds(time)} s</strong>
          </span>
          <span className="production-results-pill">
            {messages.completedOrders}{" "}
            <strong>{results.ordersCompleted}</strong>
          </span>
          <span className="production-results-pill">
            {messages.activeStock} <strong>{activeStock.length}</strong>
          </span>
        </div>
      </div>
      <div className="oven-logistics-scroll" tabIndex={0}>
        <ShiftResults report={shift} />
        {applianceReport !== undefined &&
          selectTask !== undefined &&
          rerunApplianceReport !== undefined && (
            <AppliancePhysicsReportSection
              state={applianceReport}
              selectedTask={selectedTask ?? null}
              selectTask={selectTask}
              rerun={rerunApplianceReport}
              feedback={applianceFeedback}
              applyFeedback={applyApplianceFeedback}
            />
          )}
        <div className="production-table-card">
          <table className="oven-workspace-cells production-data-table">
            <caption>{messages.leadTimes}</caption>
            <thead>
              <tr>
                <th>{messages.order}</th>
                <th>{messages.state}</th>
                <th className="num-col">{messages.arrival}</th>
                <th className="num-col">{messages.leadTime}</th>
              </tr>
            </thead>
            <tbody>
              {results.orders.length > 0 ? (
                results.orders.map(orderRow.bind(null, messages))
              ) : (
                <tr>
                  <td colSpan={4} className="production-empty-cell">
                    {messages.noOrders}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="production-table-card">
          <table className="oven-workspace-cells production-data-table">
            <caption>{messages.output}</caption>
            <thead>
              <tr>
                <th>{messages.destination}</th>
                <th>{messages.role}</th>
                <th>{messages.product}</th>
                <th className="num-col">{messages.quantity}</th>
                <th className="num-col">{messages.perSecond}</th>
              </tr>
            </thead>
            <tbody>
              {sortedReported.length > 0 ? (
                sortedReported.map(outputRow.bind(null, messages))
              ) : (
                <tr>
                  <td colSpan={5} className="production-empty-cell">
                    {messages.noOutput}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="production-table-card">
          <table className="oven-workspace-cells production-data-table">
            <caption>{messages.material}</caption>
            <thead>
              <tr>
                <th>{messages.product}</th>
                <th className="num-col">{messages.remaining}</th>
                <th className="num-col">{messages.held}</th>
              </tr>
            </thead>
            <tbody>
              {visibleStock.length > 0 ? (
                visibleStock.map(stockRow)
              ) : (
                <tr>
                  <td colSpan={3} className="production-empty-cell">
                    {messages.noMaterial}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {activeStock.length > 0 && depletedStock.length > 0 ? (
            <div className="production-table-footer">
              <button
                type="button"
                className="secondary production-stock-toggle"
                onClick={() => setShowDepletedStock((prev) => !prev)}
              >
                {showDepletedStock
                  ? messages.hideDepleted(depletedStock.length)
                  : messages.showDepleted(depletedStock.length)}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
function orderDuration(messages: Words, order: OrderResult): string {
  switch (order.kind) {
    case "open":
      return messages.currentAge(seconds(order.age));
    case "completed":
      return seconds(order.leadTime);
    case "failed":
      return messages.failedAt(seconds(order.failedAt));
    default:
      return assertNever(order);
  }
}
function orderRow(messages: Words, order: OrderResult): React.ReactNode {
  return (
    <tr key={order.instance} data-order={order.instance}>
      <td>{order.instance}</td>
      <td>
        <span className="production-order-badge" data-state={order.kind}>
          {messages.orderState[order.kind]}
        </span>
      </td>
      <td className="num-col">{seconds(order.arrivedAt)}</td>
      <td className="num-col">{orderDuration(messages, order)}</td>
    </tr>
  );
}
function outputRow(messages: Words, total: ReportedQuantity): React.ReactNode {
  return (
    <tr
      key={total.destination}
      data-zero={total.amount === 0 ? "true" : undefined}
    >
      <td>{total.destination}</td>
      <td>{total.role}</td>
      <td>{total.product}</td>
      <td className="num-col">
        {total.amount} {total.unit}
      </td>
      <td className="num-col">
        {total.rate === null
          ? messages.noElapsed
          : `${total.rate.toFixed(6)} ${total.unit}/s`}
      </td>
    </tr>
  );
}
function stockRow(stock: StockBalance): React.ReactNode {
  const isZero = stock.remaining === 0 && stock.held === 0;
  return (
    <tr key={stock.product} data-zero={isZero ? "true" : undefined}>
      <td>{stock.product}</td>
      <td className="num-col">
        {stock.remaining} {stock.unit}
      </td>
      <td className="num-col">
        {stock.held} {stock.unit}
      </td>
    </tr>
  );
}
function measurementText(measurement: Measurement): string {
  if (measurement.kind === "unavailable")
    return MESSAGES[portalLanguage()].unavailableReason(measurement.reason);
  return measurement.value.toFixed(2);
}

function ShiftResults({
  report,
}: Readonly<{ report: ShiftReport }>): React.ReactNode {
  if (report.kind === "not-applicable") return null;
  if (report.kind === "unavailable") return <p>{report.reason}</p>;
  const { measurements, trace } = report;
  const withinCount = measurements.metrics.filter(
    (m) => compareShiftMetric(m) === "within-assumption",
  ).length;
  const observedCount = measurements.metrics.filter(
    (m) => m.measurement.kind === "observed",
  ).length;
  const messages = MESSAGES[portalLanguage()];
  const phase =
    measurements.phase === "complete"
      ? messages.completedShift
      : messages.partialShift;
  return (
    <section aria-label={messages.evidence} className="shift-evidence-panel">
      <div className="shift-evidence-header">
        <div>
          <h4>{messages.evidence}</h4>
          <p className="shift-evidence-subtitle">
            {phase}
            {messages.planning}
          </p>
        </div>
        <div className="shift-evidence-badges">
          <span
            className="shift-band-badge"
            data-band={
              measurements.phase === "complete"
                ? "within-assumption"
                : "unavailable"
            }
          >
            {phase}
          </span>
          <span className="shift-band-badge" data-band="outside-assumption">
            {messages.assumed}
          </span>
          <span className="shift-band-badge" data-band="unavailable">
            {observedCount === 0
              ? messages.observed(measurements.metrics.length)
              : messages.inRange(withinCount, measurements.metrics.length)}
          </span>
        </div>
      </div>
      <div className="shift-evidence-table">
        <table className="oven-workspace-cells shift-hourly-table">
          <caption>{messages.hourly}</caption>
          <thead>
            <tr>
              <th>{messages.hour}</th>
              <th className="num-col">{messages.starts}</th>
              <th className="num-col">{messages.completions}</th>
              <th className="num-col">{messages.busy}</th>
              <th className="num-col">{messages.share}</th>
            </tr>
          </thead>
          <tbody>
            {measurements.hours.map(hourlySliceRow.bind(null, messages))}
          </tbody>
        </table>
      </div>
      <div className="shift-evidence-table">
        <table className="oven-workspace-cells shift-metrics-table">
          <caption>{messages.metricsCaption}</caption>
          <thead>
            <tr>
              <th>{messages.metric}</th>
              <th className="num-col">{messages.observedColumn}</th>
              <th className="num-col">{messages.assumedRange}</th>
              <th>{messages.comparison}</th>
              <th>{messages.basis}</th>
            </tr>
          </thead>
          <tbody>
            {measurements.metrics.map(metricRow.bind(null, messages))}
          </tbody>
        </table>
      </div>
      <div className="shift-trace-card">
        <h4>{messages.trace}</h4>
        {trace.kind === "unavailable" ? (
          <p className="shift-trace-empty">{trace.reason}</p>
        ) : (
          <p className="shift-trace-summary">
            {messages.traceSummary(trace.nodes.length, trace.edges.length)}
          </p>
        )}
      </div>
      <SixHourMeasuredShiftPanel
        key={`${measurements.phase}-${measurements.elapsedSeconds}-${observedCount}`}
        measurements={measurements}
      />
    </section>
  );
}

type SixHourImportState =
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "reading" }>
  | Readonly<{ kind: "invalid"; message: string }>
  | Readonly<{ kind: "ready"; shift: MeasuredSixHourShift }>;

class SixHourMeasuredShiftPanel extends React.Component<
  Readonly<{
    measurements: Variant<ShiftReport, "available">["measurements"];
  }>,
  Readonly<{ imported: SixHourImportState }>
> {
  state: Readonly<{ imported: SixHourImportState }> = {
    imported: { kind: "empty" },
  };

  private downloadTemplate(): void {
    downloadBakeryFile(
      "six-hour-measured-shift.json",
      `${JSON.stringify(blankMeasuredSixHourShiftTemplate(), null, 2)}\n`,
      "application/json;charset=utf-8",
    );
  }

  private async importFile(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file === undefined) return;
    if (file.size > MAX_SIX_HOUR_MEASUREMENT_BYTES) {
      this.setState({
        imported: {
          kind: "invalid",
          message: MESSAGES[portalLanguage()].tooLarge,
        },
      });
      return;
    }
    this.setState({ imported: { kind: "reading" } });
    try {
      const parsed = parseMeasuredSixHourShift(await file.text());
      this.setState({
        imported: parsed.ok
          ? { kind: "ready", shift: parsed.value }
          : { kind: "invalid", message: parsed.error },
      });
    } catch {
      this.setState({
        imported: {
          kind: "invalid",
          message: MESSAGES[portalLanguage()].unreadable,
        },
      });
    }
  }

  render(): React.ReactNode {
    const { imported } = this.state;
    const comparison =
      imported.kind === "ready"
        ? compareMeasuredSixHourShift(this.props.measurements, imported.shift)
        : null;
    const messages = MESSAGES[portalLanguage()];
    return (
      <section aria-label={messages.shopComparison} className="shift-measured">
        <h4>{messages.shopComparison}</h4>
        <p>{messages.compareNote}</p>
        <div className="shift-measured-actions">
          <label className="shift-measured-import">
            {messages.importFile}
            <input
              aria-label={messages.importFile}
              className="visually-hidden"
              type="file"
              accept=".json,application/json"
              onChange={this.importFile.bind(this)}
            />
          </label>
          <button
            className="secondary"
            type="button"
            onClick={this.downloadTemplate.bind(this)}
          >
            {messages.template}
          </button>
        </div>
        {imported.kind === "reading" ? (
          <p role="status">{messages.reading}</p>
        ) : null}
        {imported.kind === "invalid" ? (
          <p role="alert">{messages.unchanged(imported.message)}</p>
        ) : null}
        {comparison !== null ? (
          <div aria-live="polite" className="shift-measured-result">
            <dl className="shift-measured-facts">
              <div>
                <dt>{messages.site}</dt>
                <dd>{comparison.site}</dd>
              </div>
              <div>
                <dt>{messages.shift}</dt>
                <dd>{comparison.shiftId}</dd>
              </div>
              <div>
                <dt>{messages.start}</dt>
                <dd>{startText(messages, comparison.startTime)}</dd>
              </div>
              <div>
                <dt>{messages.reorder}</dt>
                <dd>
                  {messages.units(comparison.carryover.reorderThresholdUnits)}
                </dd>
              </div>
              <div>
                <dt>{messages.opening}</dt>
                <dd>
                  {messages.units(comparison.carryover.openingRetailUnits)}
                </dd>
              </div>
              <div>
                <dt>{messages.ending}</dt>
                <dd>
                  {messages.units(comparison.carryover.endingRetailUnits)}
                </dd>
              </div>
              <div>
                <dt>{messages.coldHold}</dt>
                <dd>
                  {comparison.carryover.maxRefrigeratedHoldHoursObserved} h
                </dd>
              </div>
            </dl>
            <p className="shift-measured-limit">
              {comparison.calibrationStatus}.
            </p>
            <div className="shift-measured-table" tabIndex={0}>
              <table className="oven-workspace-cells">
                <caption>{messages.observation}</caption>
                <thead>
                  <tr>
                    <th>{messages.metric}</th>
                    <th className="num-col">{messages.shopObserved}</th>
                    <th className="num-col">{messages.simulated}</th>
                    <th className="num-col">{messages.signedError}</th>
                    <th>{messages.shopBand}</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.metrics.map(
                    measuredMetricRow.bind(null, messages),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>
    );
  }
}

/** A shop value with its unit; a long time reads in hours and minutes. */
function measuredText(measurement: Measurement, unit: string): string {
  return measurement.kind === "unavailable"
    ? measurementText(measurement)
    : quantityText(measurement.value, unit);
}

/** Simulated minus shop; a value that rounds to zero has no sign. */
function signedText(error: number, unit: string): string {
  const text = quantityText(error, unit);
  return error > 0 && text !== quantityText(0, unit) ? `+${text}` : text;
}

function quantityText(value: number, unit: string): string {
  const rounded = Math.round(value * 100) / 100;
  if (unit === "s" && Math.abs(rounded) >= 60) {
    const sign = rounded < 0 ? "-" : "";
    const total = Math.round(Math.abs(rounded));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return hours > 0
      ? `${sign}${String(hours)} h ${String(minutes)} min`
      : `${sign}${String(minutes)} min ${String(total % 60)} s`;
  }
  // -0.001 rounds to -0, which toFixed writes as "-0.00".
  return `${(rounded === 0 ? 0 : rounded).toFixed(2)} ${unit}`;
}

/**
 * The shift's start as the file writes it, in the shop's own date and time and
 * not moved to this browser's time zone.
 */
function startText(messages: Words, start: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/u.exec(start);
  if (parts === null) return start === "" ? messages.notGiven : start;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  return new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0),
  ).toLocaleString(portalLocale(), {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function measuredMetricRow(
  messages: Words,
  item: MeasuredSixHourMetricComparison,
): React.ReactNode {
  return (
    <tr key={item.id} data-measured-metric={item.id}>
      <td>{item.label}</td>
      <td
        className={
          item.shopObserved.kind === "observed" ? "num-col" : "unavailable-col"
        }
      >
        {measuredText(item.shopObserved, item.unit)}
      </td>
      <td
        className={
          item.simulated.kind === "observed" ? "num-col" : "unavailable-col"
        }
      >
        {measuredText(item.simulated, item.unit)}
      </td>
      <td className="num-col">
        {item.signedError === null
          ? COMMON_MESSAGES[portalLanguage()].unavailable
          : signedText(item.signedError, item.unit)}
      </td>
      <td data-band={item.shopBandStatus}>
        <span className="shift-band-badge" data-band={item.shopBandStatus}>
          {bandLabel(item.shopBandStatus)}
        </span>
      </td>
    </tr>
  );
}

function hourlySliceRow(messages: Words, hour: ShiftHour): React.ReactNode {
  return (
    <tr key={hour.hour}>
      <td>{messages.hourNumber(hour.hour)}</td>
      <td className="num-col">{hour.starts}</td>
      <td className="num-col">{hour.completions}</td>
      <td className="num-col">{hour.workerBusySeconds.toFixed(1)}</td>
      <td
        className={
          hour.actionShare.kind === "observed" ? "num-col" : "unavailable-col"
        }
      >
        {measurementText(hour.actionShare)}
      </td>
    </tr>
  );
}
function metricRow(messages: Words, metric: ShiftMetric): React.ReactNode {
  const status = compareShiftMetric(metric);
  return (
    <tr key={metric.id} data-metric={metric.id}>
      <td>{metric.label}</td>
      <td
        className={
          metric.measurement.kind === "observed" ? "num-col" : "unavailable-col"
        }
      >
        {measurementText(metric.measurement)}{" "}
        {metric.measurement.kind === "observed" ? metric.unit : ""}
      </td>
      <td className="num-col">
        {metric.lower}–{metric.upper} {metric.unit}
      </td>
      <td data-band={status}>
        <span className="shift-band-badge" data-band={status}>
          {bandLabel(status)}
        </span>
      </td>
      <td className="basis-col">{metric.basis}</td>
    </tr>
  );
}
