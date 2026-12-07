import React from "react";
import {
  applianceTaskRisk,
  type ApplianceTaskRisk,
  type ExecutedApplianceTaskRecord,
} from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import type { ApplianceScheduleFeedbackResult } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-schedule-feedback";
import type { ApplianceReportState } from "./recipe-appliance-report";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";

/** The words of the appliance checks. Task ids and the engine's reasons stay. */
const MESSAGES = defineMessages({
  en: {
    title: "Appliance physics report",
    note: "MuJoCo appliance checks run after the schedule finishes. A failed check marks its task as at risk and does not fail the schedule task.",
    running: (completed: number, total: number) =>
      `Running ${completed} / ${total}`,
    checks: (count: number) => `${count} checks`,
    appliances: (count: number) => `${count} appliances`,
    atRiskCount: (count: number) => `${count} at risk`,
    peak: (watts: number) => `Peak draw ${watts} W`,
    yield: (percent: string) => `First-pass yield ${percent}%`,
    unavailable: "Verification unavailable",
    verifying: (completed: number, total: number) =>
      `Verifying recipe steps against MuJoCo appliance models: ${completed} of ${total} completed…`,
    retry: "Retry appliance checks",
    atRiskLabel: "At-risk appliance tasks",
    atRiskHeading: (count: number) => `Tasks marked at risk (${count})`,
    atRisk: "At risk",
    spec: (range: string) => ` (spec ${range})`,
    table: "Appliance physics checks",
    task: "Task",
    appliance: "Appliance",
    category: "Category",
    simSeconds: "Sim (s)",
    temperature: "Temp (°C)",
    check: "Check",
    finding: "Finding",
    checkpoint: "Checkpoint",
    rerun: "Re-run appliance checks",
    applyFeedback: (deltaS: number, count: number) =>
      deltaS > 0
        ? `Apply physics to schedule (+${deltaS} s across ${count} tasks)`
        : `Apply model calibration (${count} tasks)`,
    feedbackAligned: "Schedule durations fit MuJoCo appliance checks.",
    pass: "Pass",
  },
  ja: {
    title: "機器の物理チェック",
    note: "スケジュールが終わった後に、MuJoCo で機器をチェックします。チェックに失敗した作業は要注意になりますが、スケジュールの作業は失敗になりません。",
    running: (completed, total) => `実行中 ${completed} / ${total}`,
    checks: (count) => `チェック${count}件`,
    appliances: (count) => `機器${count}台`,
    atRiskCount: (count) => `要注意${count}件`,
    peak: (watts) => `最大消費電力 ${watts} W`,
    yield: (percent) => `一発合格率 ${percent}%`,
    unavailable: "検証できません",
    verifying: (completed, total) =>
      `レシピのステップを MuJoCo の機器モデルで検証中: ${total}件中${completed}件が完了…`,
    retry: "機器のチェックを再試行",
    atRiskLabel: "要注意の機器作業",
    atRiskHeading: (count) => `要注意の作業(${count}件)`,
    atRisk: "要注意",
    spec: (range) => `(仕様 ${range})`,
    table: "機器の物理チェック",
    task: "作業",
    appliance: "機器",
    category: "種類",
    simSeconds: "シミュレーション(s)",
    temperature: "温度(°C)",
    check: "チェック",
    finding: "結果",
    checkpoint: "チェックポイント",
    rerun: "機器のチェックを再実行",
    applyFeedback: (deltaS, count) =>
      deltaS > 0
        ? `物理結果をスケジュールへ反映（${count}件 · +${deltaS} 秒）`
        : `モデル校正をスケジュールへ反映（${count}件）`,
    feedbackAligned: "スケジュール時間は MuJoCo 機器チェックの範囲内です。",
    pass: "合格",
  },
});

type Props = Readonly<{
  state: ApplianceReportState;
  selectedTask: string | null;
  selectTask: (task: string) => void;
  rerun: () => void;
  feedback?: ApplianceScheduleFeedbackResult | null;
  applyFeedback?: () => void;
}>;

/**
 * Displays recipe appliance physics checks in the Portal Kitchen run view
 * (Refactor 16, step 15B). Failed checks mark tasks as at risk without failing
 * the completed schedule task (D3).
 */
export function AppliancePhysicsReportSection({
  state,
  selectedTask,
  selectTask,
  rerun,
  feedback = null,
  applyFeedback,
}: Props): React.ReactNode {
  const messages = useMessages(MESSAGES);
  if (state.kind === "idle" || state.kind === "not-applicable") return null;

  return (
    <section
      aria-label={messages.title}
      className="appliance-report-panel"
      data-appliance-report-state={state.kind}
    >
      <div className="shift-evidence-header">
        <div>
          <h4>{messages.title}</h4>
          <p className="shift-evidence-subtitle">{messages.note}</p>
        </div>
        <div className="shift-evidence-badges">
          {state.kind === "running" && (
            <span className="shift-band-badge" data-band="unavailable">
              {messages.running(state.completed, state.total)}
            </span>
          )}
          {state.kind === "ready" && (
            <>
              <span
                className="shift-band-badge"
                data-band="within-assumption"
                data-appliance-checks={state.report.taskCount}
              >
                {messages.checks(state.report.taskCount)}
              </span>
              <span
                className="shift-band-badge"
                data-band="unavailable"
                data-appliance-count={state.report.applianceCount}
              >
                {messages.appliances(state.report.applianceCount)}
              </span>
              <span
                className="shift-band-badge"
                data-band={
                  state.atRisk.size > 0
                    ? "outside-assumption"
                    : "within-assumption"
                }
                data-appliance-at-risk={state.atRisk.size}
              >
                {messages.atRiskCount(state.atRisk.size)}
              </span>
              <span className="shift-band-badge" data-band="unavailable">
                {messages.peak(
                  state.report.facilityUtilities.peakTotalPowerWatts,
                )}
              </span>
              <span className="shift-band-badge" data-band="unavailable">
                {messages.yield(
                  state.report.massBalance.firstPassYieldPercent.toFixed(1),
                )}
              </span>
            </>
          )}
          {state.kind === "failed" && (
            <span className="shift-band-badge" data-band="outside-assumption">
              {messages.unavailable}
            </span>
          )}
        </div>
      </div>

      {state.kind === "running" && (
        <p role="status" className="appliance-report-status">
          {messages.verifying(state.completed, state.total)}
        </p>
      )}

      {state.kind === "failed" && (
        <div className="appliance-report-error" role="alert">
          <p>{state.message}</p>
          <button type="button" className="secondary" onClick={rerun}>
            {messages.retry}
          </button>
        </div>
      )}

      {state.kind === "ready" && (
        <>
          {state.atRisk.size > 0 && (
            <div
              className="appliance-risk-callout"
              aria-label={messages.atRiskLabel}
            >
              <h5>{messages.atRiskHeading(state.atRisk.size)}</h5>
              <ul>
                {[...state.atRisk.values()].map((risk) => (
                  <li key={risk.taskId} data-at-risk-item={risk.taskId}>
                    <button
                      type="button"
                      className="appliance-task-link"
                      aria-pressed={selectedTask === risk.taskId}
                      onClick={selectTask.bind(null, risk.taskId)}
                    >
                      {risk.taskId}
                    </button>{" "}
                    <span className="appliance-risk-badge" data-risk="at-risk">
                      {messages.atRisk}
                    </span>{" "}
                    <span className="appliance-risk-meta">
                      {risk.appliance} · {risk.gateKind}
                      {risk.measured !== null ? ` · ${risk.measured}` : ""}
                      {risk.targetSpecRange !== null
                        ? messages.spec(risk.targetSpecRange)
                        : ""}
                    </span>
                    <p className="appliance-risk-reason">{risk.reason}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="production-table-card">
            <table
              className="oven-workspace-cells production-data-table"
              aria-label={messages.table}
            >
              <caption>{messages.table}</caption>
              <thead>
                <tr>
                  <th>{messages.task}</th>
                  <th>{messages.appliance}</th>
                  <th>{messages.category}</th>
                  <th className="num-col">{messages.simSeconds}</th>
                  <th className="num-col">{messages.temperature}</th>
                  <th>{messages.check}</th>
                  <th>{messages.finding}</th>
                  <th>{messages.checkpoint}</th>
                </tr>
              </thead>
              <tbody>
                {state.report.records.map((record) => (
                  <ApplianceCheckRow
                    key={`${record.index}-${record.taskId}`}
                    record={record}
                    risk={applianceTaskRisk(record)}
                    selected={selectedTask === record.taskId}
                    selectTask={selectTask}
                  />
                ))}
              </tbody>
            </table>
            <div className="production-table-footer">
              <button
                type="button"
                className="secondary production-stock-toggle"
                onClick={rerun}
              >
                {messages.rerun}
              </button>
              {feedback !== null &&
                applyFeedback !== undefined &&
                (feedback.changed ? (
                  <button
                    type="button"
                    className="factory-primary"
                    data-apply-appliance-feedback=""
                    data-feedback-delta-s={feedback.totalDeltaSeconds}
                    data-feedback-adjusted={feedback.adjustments.length}
                    onClick={applyFeedback}
                  >
                    {messages.applyFeedback(
                      feedback.totalDeltaSeconds,
                      Math.max(
                        feedback.adjustments.length,
                        feedback.calibratedTaskCount,
                      ),
                    )}
                  </button>
                ) : (
                  <span
                    className="shift-band-badge"
                    data-band="within-assumption"
                    data-appliance-feedback-aligned=""
                  >
                    {messages.feedbackAligned}
                  </span>
                ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function ApplianceCheckRow({
  record,
  risk,
  selected,
  selectTask,
}: Readonly<{
  record: ExecutedApplianceTaskRecord;
  risk: ApplianceTaskRisk | null;
  selected: boolean;
  selectTask: (task: string) => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const status = risk !== null ? "at-risk" : "ok";
  const cp = record.coupledPhysics;
  return (
    <tr
      data-appliance-task={record.taskId}
      data-appliance={record.appliance}
      data-appliance-check={status}
      data-at-risk={risk !== null ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
    >
      <td>
        <button
          type="button"
          className="appliance-task-link"
          aria-pressed={selected}
          onClick={selectTask.bind(null, record.taskId)}
        >
          {record.taskId}
        </button>
      </td>
      <td>{record.appliance}</td>
      <td>{record.category}</td>
      <td className="num-col">{record.simulatedSeconds.toFixed(1)}</td>
      <td className="num-col">
        {cp.entryTemperatureC.toFixed(1)} → {cp.exitTemperatureC.toFixed(1)}
      </td>
      <td>
        <span
          className={
            risk !== null ? "appliance-risk-badge" : "shift-band-badge"
          }
          data-band={risk !== null ? undefined : "within-assumption"}
          data-risk={risk !== null ? "at-risk" : undefined}
          data-appliance-check-status={status}
        >
          {risk !== null ? messages.atRisk : messages.pass}
        </span>
      </td>
      <td className="basis-col">
        {risk !== null ? risk.reason : cp.inspectionDecision.rationale}
      </td>
      <td className="num-col">{record.checkpointDigest.slice(0, 8)}</td>
    </tr>
  );
}
