import React from "react";
import type {
  KitchenScenarioRevisionSummary,
  KitchenScenarioSummary,
} from "@kiji-kinetics/kitchen-control-api";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { KITCHEN_SCENARIO_TEXTS } from "@kiji-kinetics/control-api/texts/kitchen-scenarios";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { Button, ConfirmInPlace } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import {
  readCustomerScenarioRevisions,
  restoreCustomerScenarioRevisionRequest,
} from "./scenario-requests";

const MESSAGES = defineMessages({
  en: {
    back: "← Back",
    heading: (title: string) => `Version history · ${title}`,
    appendNote: "Restoring saves a new version — earlier versions stay intact.",
    loading: "Loading saved versions…",
    loadFailed: "Could not load version history.",
    retry: "Try again",
    empty: "No saved revisions found.",
    currentBadge: "Current",
    versionTag: (rev: number) => `v${rev}`,
    restoreLabel: "Restore…",
    restoreQuestion: (fromRev: number, nextRev: number) =>
      `Restore v${fromRev} as v${nextRev}?`,
    restoreConsequence: (currentRev: number) =>
      `Current v${currentRev} stays in version history.`,
    restoreConfirm: "Restore",
    restoreFailed: "Could not restore that version.",
    restoreRefused: (reason: string) => `Restore refused: ${reason}`,
    metaLine: (staff: number, workflows: number, steps: number) =>
      `${staff} staff · ${workflows} ${workflows === 1 ? "workflow" : "workflows"} · ${steps} ${steps === 1 ? "step" : "steps"}`,
    diffInitial: (workflows: number, steps: number) =>
      `Created scenario (${workflows} ${workflows === 1 ? "workflow" : "workflows"}, ${steps} steps)`,
    diffTitle: (prev: string, next: string) => `Renamed "${prev}" → "${next}"`,
    diffStaff: (prev: number, next: number) => `Staff: ${prev} → ${next}`,
    diffDemandScale: (prev: number, next: number) =>
      `Demand scale: ${prev}% → ${next}%`,
    diffDemandMode: (prev: string, next: string) =>
      `Demand source: ${prev} → ${next}`,
    diffLayout: (prev: string, next: string) =>
      `Floor layout: ${prev} → ${next}`,
    diffWorkflowAdded: (name: string, steps: number) =>
      `Added workflow "${name}" (${steps} steps)`,
    diffWorkflowRemoved: (name: string) => `Removed workflow "${name}"`,
    diffWorkflowSteps: (
      name: string,
      prevSteps: number,
      nextSteps: number,
      nextMin: number,
    ) => `${name}: ${prevSteps} → ${nextSteps} steps (~${nextMin} min)`,
    diffWorkflowDuration: (name: string, prevMin: number, nextMin: number) =>
      `${name}: ~${prevMin} min → ~${nextMin} min`,
    diffGeneral: "Updated step details, assignments, or calibration settings",
  },
  ja: {
    back: "← 戻る",
    heading: (title: string) => `変更履歴 ・ ${title}`,
    appendNote:
      "復元すると新しいバージョンとして保存され、以前の履歴も残ります。",
    loading: "保存済みのバージョンを読み込み中…",
    loadFailed: "変更履歴を読み込めませんでした。",
    retry: "再試行",
    empty: "保存済みの履歴がありません。",
    currentBadge: "現在",
    versionTag: (rev: number) => `v${rev}`,
    restoreLabel: "復元…",
    restoreQuestion: (fromRev: number, nextRev: number) =>
      `v${fromRev} を v${nextRev} として復元しますか？`,
    restoreConsequence: (currentRev: number) =>
      `現在の v${currentRev} も履歴に残ります。`,
    restoreConfirm: "復元する",
    restoreFailed: "そのバージョンを復元できませんでした。",
    restoreRefused: (reason: string) => `復元できませんでした: ${reason}`,
    metaLine: (staff: number, workflows: number, steps: number) =>
      `人員 ${staff}名 ・ 工程 ${workflows}件 ・ ${steps}ステップ`,
    diffInitial: (workflows: number, steps: number) =>
      `シナリオを作成（ワークフロー ${workflows}件 ・ ${steps}ステップ）`,
    diffTitle: (prev: string, next: string) =>
      `名称変更「${prev}」→「${next}」`,
    diffStaff: (prev: number, next: number) => `人員: ${prev}名 → ${next}名`,
    diffDemandScale: (prev: number, next: number) =>
      `需要倍率: ${prev}% → ${next}%`,
    diffDemandMode: (prev: string, next: string) =>
      `需要ソース: ${prev} → ${next}`,
    diffLayout: (prev: string, next: string) => `間取り変更: ${prev} → ${next}`,
    diffWorkflowAdded: (name: string, steps: number) =>
      `ワークフロー追加「${name}」（${steps}ステップ）`,
    diffWorkflowRemoved: (name: string) => `ワークフロー削除「${name}」`,
    diffWorkflowSteps: (
      name: string,
      prevSteps: number,
      nextSteps: number,
      nextMin: number,
    ) => `${name}: ${prevSteps} → ${nextSteps}ステップ（約${nextMin}分）`,
    diffWorkflowDuration: (name: string, prevMin: number, nextMin: number) =>
      `${name}: 約${prevMin}分 → 約${nextMin}分`,
    diffGeneral: "工程設定・担当・校正値を更新",
  },
});

const RESTORE_REFUSALS: ReadonlySet<unknown> = new Set([
  "customer_scenario_invalid",
  "customer_scenario_stale",
  "customer_scenario_not_found",
  "floor_layout_not_found",
]);

function refusedRestore(error: unknown, language: Language): string | null {
  if (!(error instanceof ControlApiError)) return null;
  const body = error.details;
  return isRecord(body) &&
    RESTORE_REFUSALS.has(body.error) &&
    typeof body.message === "string"
    ? KITCHEN_SCENARIO_TEXTS.in(language, body.message)
    : null;
}

function formatAppliedAt(appliedAt: number, language: Language): string {
  try {
    return new Intl.DateTimeFormat(language === "ja" ? "ja-JP" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(appliedAt));
  } catch {
    return new Date(appliedAt).toISOString();
  }
}

export type ScenarioRevisionHistoryProps = Readonly<{
  organisationId: string;
  scenarioId: string;
  scenarioTitle: string;
  currentRevision: number;
  canManage: boolean;
  onBack(): void;
  onRestored(summary: KitchenScenarioSummary): Promise<void>;
}>;

export function ScenarioRevisionHistory(
  props: ScenarioRevisionHistoryProps,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  const [revisions, setRevisions] = React.useState<
    readonly KitchenScenarioRevisionSummary[]
  >([]);
  const [headRevision, setHeadRevision] = React.useState(props.currentRevision);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [restoringRev, setRestoringRev] = React.useState<number | null>(null);
  const [restoreError, setRestoreError] = React.useState<string | null>(null);

  const loadRevisions = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await readCustomerScenarioRevisions(
        props.organisationId,
        props.scenarioId,
      );
      if (response === null) {
        setLoadError(text.loadFailed);
        return;
      }
      setRevisions(response.revisions);
      setHeadRevision(response.currentRevision);
    } catch (error) {
      setLoadError(
        error instanceof ControlApiError && error.message.length > 0
          ? error.message
          : text.loadFailed,
      );
    } finally {
      setLoading(false);
    }
  }, [props.organisationId, props.scenarioId, text.loadFailed]);

  React.useEffect(() => {
    void loadRevisions();
  }, [loadRevisions, props.currentRevision]);

  const handleRestore = React.useCallback(
    async (targetRevision: number) => {
      setRestoringRev(targetRevision);
      setRestoreError(null);
      try {
        const summary = await restoreCustomerScenarioRevisionRequest(
          props.organisationId,
          props.scenarioId,
          targetRevision,
          headRevision,
          crypto.randomUUID(),
        );
        if (summary === null) {
          setRestoreError(text.restoreFailed);
          return;
        }
        await props.onRestored(summary);
      } catch (error) {
        const refused = refusedRestore(error, language);
        setRestoreError(
          refused !== null
            ? text.restoreRefused(refused)
            : error instanceof ControlApiError && error.message.length > 0
              ? error.message
              : text.restoreFailed,
        );
      } finally {
        setRestoringRev(null);
      }
    },
    [headRevision, language, props, text],
  );

  const summarizeChanges = (
    current: KitchenScenarioRevisionSummary,
    previous: KitchenScenarioRevisionSummary | undefined,
  ): readonly string[] => {
    if (previous === undefined) {
      return [text.diffInitial(current.workflowCount, current.totalStepCount)];
    }
    const bullets: string[] = [];
    if (current.title !== previous.title) {
      bullets.push(text.diffTitle(previous.title, current.title));
    }
    if (current.layoutId !== previous.layoutId) {
      bullets.push(text.diffLayout(previous.layoutId, current.layoutId));
    }
    if (current.staffCount !== previous.staffCount) {
      bullets.push(text.diffStaff(previous.staffCount, current.staffCount));
    }
    if (current.demandKind !== previous.demandKind) {
      bullets.push(
        text.diffDemandMode(previous.demandKind, current.demandKind),
      );
    } else if (
      current.demandScalePct !== null &&
      previous.demandScalePct !== null &&
      current.demandScalePct !== previous.demandScalePct
    ) {
      bullets.push(
        text.diffDemandScale(previous.demandScalePct, current.demandScalePct),
      );
    }

    const prevById = new Map(
      previous.workflows.map((wf) => [wf.workflowId, wf]),
    );
    const currById = new Map(
      current.workflows.map((wf) => [wf.workflowId, wf]),
    );
    for (const wf of current.workflows) {
      const old = prevById.get(wf.workflowId);
      if (old === undefined) {
        bullets.push(text.diffWorkflowAdded(wf.productName, wf.stepCount));
      } else if (wf.stepCount !== old.stepCount) {
        bullets.push(
          text.diffWorkflowSteps(
            wf.productName,
            old.stepCount,
            wf.stepCount,
            wf.criticalPathMinutes,
          ),
        );
      } else if (wf.criticalPathMinutes !== old.criticalPathMinutes) {
        bullets.push(
          text.diffWorkflowDuration(
            wf.productName,
            old.criticalPathMinutes,
            wf.criticalPathMinutes,
          ),
        );
      }
    }
    for (const old of previous.workflows) {
      if (!currById.has(old.workflowId)) {
        bullets.push(text.diffWorkflowRemoved(old.productName));
      }
    }

    return bullets.length > 0 ? bullets : [text.diffGeneral];
  };

  return (
    <div className="scenario-history-panel">
      <div className="custom-scenario-header-row">
        <h4>{text.heading(props.scenarioTitle)}</h4>
        <Button type="button" variant="secondary" onClick={props.onBack}>
          {text.back}
        </Button>
      </div>
      <p className="custom-scenario-hint">{text.appendNote}</p>

      {loading && <p role="status">{text.loading}</p>}

      {loadError !== null && (
        <div role="alert" className="workflow-operation-editor">
          <p>{loadError}</p>
          <Button type="button" onClick={() => void loadRevisions()}>
            {text.retry}
          </Button>
        </div>
      )}

      {restoreError !== null && <p role="alert">{restoreError}</p>}

      {!loading && loadError === null && revisions.length === 0 && (
        <p>{text.empty}</p>
      )}

      {!loading && revisions.length > 0 && (
        <div className="scenario-history-list">
          {revisions.map((rev, index) => {
            const isCurrent = rev.revision === headRevision;
            const changes = summarizeChanges(rev, revisions[index + 1]);
            return (
              <article
                key={rev.revision}
                className={
                  isCurrent
                    ? "scenario-history-card scenario-history-card-current"
                    : "scenario-history-card"
                }
              >
                <div className="scenario-history-card-head">
                  <div className="scenario-history-card-meta">
                    <span className="scenario-history-version">
                      {text.versionTag(rev.revision)}
                    </span>
                    {isCurrent && (
                      <span className="scenario-history-current-badge">
                        {text.currentBadge}
                      </span>
                    )}
                    <span className="scenario-history-author">
                      {rev.appliedBy} ·{" "}
                      {formatAppliedAt(rev.appliedAt, language)}
                    </span>
                  </div>
                  {props.canManage && !isCurrent && (
                    <ConfirmInPlace
                      label={text.restoreLabel}
                      question={text.restoreQuestion(
                        rev.revision,
                        headRevision + 1,
                      )}
                      consequence={text.restoreConsequence(headRevision)}
                      confirmLabel={text.restoreConfirm}
                      labelVariant="secondary"
                      busy={restoringRev !== null}
                      onConfirm={() => handleRestore(rev.revision)}
                    />
                  )}
                </div>

                <ul className="scenario-history-changes">
                  {changes.map((line, lineIdx) => (
                    <li key={lineIdx}>{line}</li>
                  ))}
                </ul>

                <p className="scenario-history-summary">
                  {text.metaLine(
                    rev.staffCount,
                    rev.workflowCount,
                    rev.totalStepCount,
                  )}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
