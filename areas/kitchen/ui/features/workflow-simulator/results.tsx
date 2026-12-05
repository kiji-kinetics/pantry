import React from "react";
import {
  batchTimeline,
  finishDifference,
  largestWait,
} from "@kiji-kinetics/production-simulation/simulator/demo";
import {
  clock,
  metrics,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  exportVitrineShiftServiceCsv,
  exportVitrineShiftServiceJson,
  summarizeVitrineShiftService,
} from "@kiji-kinetics/production-simulation/recipes/bakery/shift-report";
import {
  type Batch,
  type Interval,
  type Run,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { downloadBakeryFile } from "../shared/file-download";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { batchName, describeStep, durationText } from "./shift-words";
import { vitrineDemand } from "./vitrine-demand-store";

const MESSAGES = defineMessages({
  en: {
    experiment: "Experiment comparison",
    beforeAfter: "Before and after",
    finishTime: "Finish time",
    unfinished: "Unfinished",
    before: (value: string) => `Before: ${value}`,
    lateBatches: "Late batches",
    ofTotal: (total: number) => `of ${total} total`,
    allComplete: "All complete",
    stoppedEarly: "Stopped early",
    fulfillment: "Order fulfillment",
    orders: (fulfilled: number, total: number) =>
      `${fulfilled}/${total} orders`,
    peakWait: "Café bar peak wait",
    cups: (served: number, total: number) => `${served}/${total} cups`,
    exportReport: "Export shift service report",
    exportJson: "Export shift JSON",
    exportCsv: "Export shift CSV",
    applyHint: "Apply your input changes to update this comparison.",
    delays: "Delays by batch",
    bottleneck: (wait: string) => `Bottleneck: ${wait}`,
    baseline: (description: string) => `Baseline: ${description}`,
    useAsBaseline: "Use current run as baseline",
    batchComparison: "Batch comparison",
    current: "Current",
    batch: "Batch",
    baselineColumn: "Baseline",
    change: "Change",
    added: "Added batch",
    removed: "Removed batch",
    absent: "Absent",
    late: (time: string) => `${time} late`,
    onTime: "On time",
    due: (finish: string, due: string) => `${finish} · due ${due}`,
    noWaiting: "No recorded waiting.",
    wait: (time: string, at: string) => `${time} wait · ${at}`,
    run: (workers: number, bake: number, batches: number, normal: boolean) =>
      `${workers} ${workers === 1 ? "worker" : "workers"}, ${bake} min bake, ${batches} batches, ${normal ? "normal shift" : "oven outage"}`,
    difference: null as
      ((baseline: number | null, current: number | null) => string) | null,
  },
  ja: {
    experiment: "試行の比較",
    beforeAfter: "変更の前と後",
    finishTime: "終了時刻",
    unfinished: "未完了",
    before: (value) => `変更前: ${value}`,
    lateBatches: "遅れたバッチ",
    ofTotal: (total) => `全${total}件中`,
    allComplete: "すべて完了",
    stoppedEarly: "途中で停止",
    fulfillment: "注文のお渡し率",
    orders: (fulfilled, total) => `${total}件中${fulfilled}件`,
    peakWait: "カフェバーの最大待ち時間",
    cups: (served, total) => `${total}杯中${served}杯`,
    exportReport: "シフトの接客レポートを書き出す",
    exportJson: "シフトを JSON で書き出す",
    exportCsv: "シフトを CSV で書き出す",
    applyHint: "条件の変更を適用すると、この比較が更新されます。",
    delays: "バッチごとの遅延",
    bottleneck: (wait) => `ボトルネック: ${wait}`,
    baseline: (description) => `基準: ${description}`,
    useAsBaseline: "今の実行を基準にする",
    batchComparison: "バッチの比較",
    current: "現在",
    batch: "バッチ",
    baselineColumn: "基準",
    change: "差",
    added: "追加したバッチ",
    removed: "削除したバッチ",
    absent: "なし",
    late: (time) => `${time}遅れ`,
    onTime: "予定どおり",
    due: (finish, due) => `${finish} · 期限 ${due}`,
    noWaiting: "記録された待ちはありません。",
    wait: (time, at) => `${time}待ち · ${at}`,
    run: (workers, bake, batches, normal) =>
      `作業者${workers}人、焼成${bake}分、${batches}バッチ、${normal ? "通常のシフト" : "オーブン停止"}`,
    difference: (baseline, current) => {
      if (baseline === null || current === null) return "終了時刻なし";
      if (current === baseline) return "同じ終了時刻";
      return `${durationText(current - baseline)}${current < baseline ? "早い" : "遅い"}`;
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The change of a finish, from the model's words or the catalogue's. */
function finishChange(
  messages: Messages,
  baseline: number | null,
  current: number | null,
): string {
  return (
    messages.difference?.(baseline, current) ??
    finishDifference(baseline, current)
  );
}

type ComparisonProps = {
  /** A new language renders the comparison again. */
  readonly language: Language;
  readonly run: Run;
  readonly baseline: Run;
  readonly hasDraft: boolean;
  readonly onPinBaseline: () => void;
  readonly onInspect: (interval: Interval) => void;
};

export class RunComparison extends React.PureComponent<ComparisonProps> {
  render(): React.ReactNode {
    const { run, baseline, hasDraft, onPinBaseline } = this.props;
    const messages = MESSAGES[this.props.language];
    const baselineMetrics = metrics(baseline);
    const currentMetrics = metrics(run);
    const baselineService = summarizeVitrineShiftService(
      baseline,
      baseline.end,
      vitrineDemand(),
    );
    const currentService = summarizeVitrineShiftService(
      run,
      run.end,
      vitrineDemand(),
    );
    const hasBaselineDiff =
      baseline.end !== run.end ||
      baseline.kind !== run.kind ||
      baselineMetrics.late !== currentMetrics.late ||
      baselineMetrics.unfinished !== currentMetrics.unfinished ||
      baselineService.fulfillmentRatePercent !==
        currentService.fulfillmentRatePercent ||
      baseline.variant !== run.variant;
    const batches = new Set([
      ...baseline.batches.map(batchId),
      ...run.batches.map(batchId),
    ]);
    return (
      <>
        <section aria-label={messages.experiment}>
          <p
            className="workflow-comparison-result"
            role="status"
            data-changed={hasBaselineDiff}
          >
            {finishChange(
              messages,
              baseline.kind === "complete" ? baseline.end : null,
              run.kind === "complete" ? run.end : null,
            )}
          </p>
          <div
            className="workflow-comparison-metrics"
            aria-label={messages.beforeAfter}
          >
            <div>
              <span>{messages.finishTime}</span>
              <strong>
                {run.kind === "complete" ? clock(run.end) : messages.unfinished}
              </strong>
              {hasBaselineDiff && (
                <small>
                  {messages.before(
                    baseline.kind === "complete"
                      ? clock(baseline.end)
                      : messages.unfinished,
                  )}
                </small>
              )}
            </div>
            <div>
              <span>{messages.lateBatches}</span>
              <strong>{currentMetrics.late}</strong>
              <small>
                {hasBaselineDiff
                  ? messages.before(String(baselineMetrics.late))
                  : messages.ofTotal(run.batches.length)}
              </small>
            </div>
            <div>
              <span>{messages.unfinished}</span>
              <strong>{currentMetrics.unfinished}</strong>
              <small>
                {hasBaselineDiff
                  ? messages.before(String(baselineMetrics.unfinished))
                  : currentMetrics.unfinished === 0
                    ? messages.allComplete
                    : messages.stoppedEarly}
              </small>
            </div>
            <div>
              <span>{messages.fulfillment}</span>
              <strong>{currentService.fulfillmentRatePercent}%</strong>
              <small>
                {hasBaselineDiff
                  ? messages.before(
                      `${baselineService.fulfillmentRatePercent}%`,
                    )
                  : messages.orders(
                      currentService.fulfilledOrders,
                      currentService.totalOrders,
                    )}
              </small>
            </div>
            <div>
              <span>{messages.peakWait}</span>
              <strong>{currentService.maxBeverageWaitSeconds}s</strong>
              <small>
                {hasBaselineDiff
                  ? messages.before(
                      `${baselineService.maxBeverageWaitSeconds}s`,
                    )
                  : messages.cups(
                      currentService.servedBeverageCups,
                      currentService.totalBeverageCups,
                    )}
              </small>
            </div>
          </div>
          <div className="workflow-presets" aria-label={messages.exportReport}>
            <button
              type="button"
              onClick={() =>
                downloadBakeryFile(
                  `shift-customer-report-${currentService.rushPreset}.json`,
                  exportVitrineShiftServiceJson(run, run.end, vitrineDemand()),
                )
              }
            >
              {messages.exportJson}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBakeryFile(
                  `shift-customer-report-${currentService.rushPreset}.csv`,
                  exportVitrineShiftServiceCsv(run, run.end, vitrineDemand()),
                  "text/csv;charset=utf-8",
                )
              }
            >
              {messages.exportCsv}
            </button>
          </div>
          {hasDraft && (
            <p className="workflow-panel-intro">{messages.applyHint}</p>
          )}
        </section>
        <section
          className="workflow-delays-section"
          aria-label={messages.delays}
        >
          <div className="workflow-delays-header">
            <h3>{messages.delays}</h3>
            <span className="workflow-delays-bottleneck">
              {messages.bottleneck(largestWait(run))}
            </span>
          </div>
          <div className="workflow-delay-list">
            {run.batches.map(this.renderDeadline.bind(this))}
          </div>
        </section>
        <div className="workflow-baseline">
          <p>{messages.baseline(runDescription(messages, baseline))}</p>
          <button
            type="button"
            className="workflow-pin-baseline"
            onClick={onPinBaseline}
            disabled={hasDraft}
          >
            {messages.useAsBaseline}
          </button>
        </div>
        <details className="workflow-baseline-drawer">
          <summary>{messages.batchComparison}</summary>
          <dl className="workflow-comparison-inputs">
            <dt>{messages.current}</dt>
            <dd>{runDescription(messages, run)}</dd>
          </dl>
          <div className="workflow-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">{messages.batch}</th>
                  <th scope="col">{messages.baselineColumn}</th>
                  <th scope="col">{messages.current}</th>
                  <th scope="col">{messages.change}</th>
                </tr>
              </thead>
              <tbody>
                {Array.from(batches).map(this.renderBatch.bind(this))}
              </tbody>
            </table>
          </div>
        </details>
      </>
    );
  }

  private renderBatch(id: string): React.ReactNode {
    const { run, baseline } = this.props;
    const messages = MESSAGES[this.props.language];
    const existed = baseline.batches.some(hasBatchId.bind(null, id));
    const exists = run.batches.some(hasBatchId.bind(null, id));
    let difference: string;
    if (!existed) {
      difference = messages.added;
    } else if (!exists) {
      difference = messages.removed;
    } else {
      difference = finishChange(
        messages,
        finishTime(baseline, id),
        finishTime(run, id),
      );
    }
    return (
      <tr key={id}>
        <th scope="row">{batchName({ unit: "batch" }, id)}</th>
        <td>{existed ? finishLabel(baseline, id) : messages.absent}</td>
        <td>{exists ? finishLabel(run, id) : messages.absent}</td>
        <td>{difference}</td>
      </tr>
    );
  }

  private renderDeadline(batch: Batch): React.ReactNode {
    return (
      <BatchDeadline
        key={batch.id}
        language={this.props.language}
        run={this.props.run}
        batch={batch}
        onInspect={this.props.onInspect}
      />
    );
  }
}

type DeadlineProps = {
  readonly language: Language;
  readonly run: Run;
  readonly batch: Batch;
  readonly onInspect: (interval: Interval) => void;
};

class BatchDeadline extends React.PureComponent<DeadlineProps> {
  render(): React.ReactNode {
    const { run, batch } = this.props;
    const messages = MESSAGES[this.props.language];
    const finish = finishTime(run, batch.id);
    let status = messages.unfinished;
    let tone = "failed";
    if (finish !== null) {
      if (finish > batch.deadline) {
        status = messages.late(durationText(finish - batch.deadline));
        tone = "late";
      } else {
        status = messages.onTime;
        tone = "completed";
      }
    }
    const waits = batchTimeline(run, batch.id).filter(isWait);
    return (
      <details className="workflow-batch-delay">
        <summary>
          <span className="workflow-batch-delay-title">
            <strong>{batchName({ unit: "batch" }, batch.id)}</strong>
            <small>
              {messages.due(finishLabel(run, batch.id), clock(batch.deadline))}
            </small>
          </span>
          <span className="workflow-status-pill" data-tone={tone}>
            {status}
          </span>
        </summary>
        <div className="workflow-wait-links">
          {waits.length ? (
            waits.map(this.renderWait.bind(this))
          ) : (
            <p className="workflow-no-waits">{messages.noWaiting}</p>
          )}
        </div>
      </details>
    );
  }

  private renderWait(interval: Interval): React.ReactNode {
    const elapsed = Math.min(interval.end, this.props.run.end) - interval.start;
    const messages = MESSAGES[this.props.language];
    return (
      <button
        key={interval.start}
        type="button"
        onClick={this.props.onInspect.bind(null, interval)}
      >
        <span>{describeStep(interval)}</span>
        <small>
          {messages.wait(durationText(elapsed), clock(interval.start))}
        </small>
      </button>
    );
  }
}

function batchId(batch: Batch): string {
  return batch.id;
}

function hasBatchId(id: string, batch: Batch): boolean {
  return batch.id === id;
}

function isWait(interval: Interval): boolean {
  return interval.kind === "wait";
}

function runDescription(messages: Messages, run: Run): string {
  return messages.run(
    run.settings.workerCount,
    run.settings.bake,
    run.settings.batchCount,
    run.variant === "normal",
  );
}

function finishTime(run: Run, id: string): number | null {
  for (const item of run.completions) {
    if (item.batch === id) {
      return item.time;
    }
  }
  return null;
}

export function finishLabel(run: Run, id: string): string {
  const time = finishTime(run, id);
  return time === null ? MESSAGES[portalLanguage()].unfinished : clock(time);
}
