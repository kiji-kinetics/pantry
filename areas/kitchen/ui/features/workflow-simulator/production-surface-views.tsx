import { productionBusy } from "./production-activity";
import * as AuthorViews from "./production-author-views";
import * as RecipeFiles from "./production-recipe-files";
import * as RehearsalAuthoring from "./production-rehearsal-authoring";
import { reviewBlocks } from "./production-review";
import { runJobActive } from "../production-run/run-job";
import { jobStepLabel } from "../production-run/job-progress";
import { Select } from "@kiji-kinetics/ui/select";
import type { FinancierHandoffRecoveryPreset } from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { CatalogHead, WorkflowCatalog, catalogRows } from "./workflow-catalog";
import {
  batchWorkerFlow,
  compactNativeTrayStatus,
  compactStationWait,
  shortProcessTitle,
  shortStationName,
  stationWaitForStep,
} from "./production-workspace-helpers";
import { FactoryComparison } from "../production-run/factory-comparison";
import { acceptedProductionResults } from "./production-draft";
import React from "react";
import type {
  PlannedProductionWorkcell,
  ProductionWorkcell,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import {
  humanResource,
  taskAt,
  workName,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  type Run,
  type Interval,
  type Batch,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { NativeTimelineTrack } from "./timeline";
import {
  canRerunProductionInBrowser,
  nextProductionExecution,
} from "@kiji-kinetics/production-simulation/simulator/production-execution";
import type { ProductionReady as Ready } from "./production-session";
import { WorkspaceRunsPanel } from "./workspace-runs-panel";
import { RecordingCandidatePreview } from "./recording-candidate-preview";
import { stepDisplayName } from "./scheduled-rehearsal";
import { productionChoices, renderItem } from "./production-workspace-choices";
import type { ProductionWorkspace } from "./production-workspace";
import {
  batchTask,
  batchTitle,
  batchWaits,
  batchWithId,
  cardTitle,
  inBatch,
  nativeOperationStatus,
  operationChoice,
  nativeStatusLabel,
} from "./production-workspace-queries";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";
import { RecipeFilePicker, RecipeSetup } from "./recipe-setup";

const SURFACE_TEXT = defineMessages({
  en: {
    timeline: "Shared resource timeline",
    readOnly: (reasons: string) =>
      `Read-only conversion. ${reasons} To run it, open Details, then Inputs, and start a new rehearsal from it.`,
    startingMuJoCo: "Starting MuJoCo in this browser.",
    runningMuJoCo: (steps: string) =>
      `Running MuJoCo in this browser${steps}. Each accepted result updates the production run.`,
    reviewingResult: "Showing the browser result for review.",
    stoppingMuJoCo: "Stopping the browser run after its current step.",
    runAgain: (message: string) => `${message} Run in browser runs them again.`,
    runIdle:
      "Run in browser executes each native operation when the scheduler dispatches it.",
    browserExecution: "Browser execution",
    stop: "Stop simulation",
    runInBrowser: "Run in browser",
    rackHandoff: (batches: string) => `${batches} · rack handoff`,
    robotHandoffs: (batches: string, steps: number) =>
      `${batches} · ${steps} steps · robot handoffs`,
    workflow: "Workflow",
    exportLegend: "Export",
    nativeOperation: "Native operation",
    chooseOperation: "Choose an operation",
    exportRequest: "Export native request",
    exportHandoff: "Export resume handoff",
    saveRun: "Save production run",
    importLegend: "Import",
    openRun: "Open production run or native recording",
    reviewSavedRun: "Review saved run",
    importedRun: "Imported run",
    replaceSetup: (current: number, saved: number) =>
      `Replace the current setup and its ${current} accepted results with this saved setup and its ${saved} accepted results?`,
    useSavedRun: "Use saved production run",
    keepRun: "Keep current run",
    reviewResult: "Review native result",
    resultMatches: (operation: string) =>
      `This result matches operation ${operation}. The current production run is unchanged until you accept it.`,
    acceptResult: "Accept matching native result",
    keepProductionRun: "Keep current production run",
    canvas: "Native task canvas",
    calibration: "Tier 2 Financier calibration",
    settings: (
      trays: number,
      pieces: number,
      stage: number,
      portion: number,
      bake: number,
      cool: number,
      pack: number,
    ) =>
      `${trays} trays a batch · ${pieces} pieces a tray · Stage ${stage} · Portion ${portion} · Bake ${bake} · Cool ${cool} · Pack ${pack} min`,
    calibrated: " · calibrated",
    batter: "Financier Batter",
    batterValue: (grams: string, cavities: number, percent: number) =>
      `${grams} g (${cavities} cavities @ 25 g · ${percent}% homogenized)`,
    bake: "Financier Bake",
    bakeValue: (grams: string, pieces: number, piece: string, peak: string) =>
      `${grams} g (${pieces} pcs @ ${piece} g · ${peak} °C MBCO-5E)`,
    pack: "Financier Pack",
    packValue: (grams: string, packed: number, crumb: string) =>
      `${grams} g net (${packed} packed + ${crumb} g crumb check)`,
    heldHandoffs: "Held handoffs",
    handoff: "Handoff",
    follows: (name: string) => `Follows ${name}`,
    batchState: {
      completed: "Completed",
      running: "Running",
      queued: "Queued",
    },
    oneWait: (seconds: number, station: string) =>
      `1 wait · ${seconds} s at ${station}`,
    waits: (count: number, seconds: number) => `${count} waits · ${seconds} s`,
    allSteps: (count: number) => `All ${count} steps`,
    chip: {
      run: "Run",
      done: "Done",
      next: "Next",
      queued: "Queued",
    },
    mouldsToCell: "Moulds → Cell",
    robotTray: (tray: number) => `Robot Tray ${tray}`,
    nodeLabel: (title: string, status: string) =>
      `${title}. ${status}. Arrow keys arrange this card; Shift moves faster.`,
    plannedLabel: (title: string, predecessor: string) =>
      `${title}. Planned; starts from ${predecessor} once its result is accepted. Arrow keys arrange this card; Shift moves faster.`,
    after: (predecessor: string) => `After ${predecessor}`,
  },
  ja: {
    timeline: "共有資源のタイムライン",
    readOnly: (reasons) =>
      `読み取り専用の変換です。${reasons} 実行するには、「詳細」の「条件」で新しいリハーサルを始めます。`,
    startingMuJoCo: "このブラウザーで MuJoCo を起動しています。",
    runningMuJoCo: (steps) =>
      `このブラウザーで MuJoCo を実行中${steps}。受け入れた結果ごとに製造の実行を更新します。`,
    reviewingResult: "ブラウザーの結果を確認用に表示しています。",
    stoppingMuJoCo: "ブラウザーでの実行を、今のステップの後で止めています。",
    runAgain: (message) =>
      `${message} 「ブラウザーで実行」でもう一度実行します。`,
    runIdle:
      "「ブラウザーで実行」は、スケジューラーが割り当てたときに各ネイティブ操作を実行します。",
    browserExecution: "ブラウザーでの実行",
    stop: "シミュレーションを停止",
    runInBrowser: "ブラウザーで実行",
    rackHandoff: (batches) => `${batches} · ラックへの引き渡し`,
    robotHandoffs: (batches, steps) =>
      `${batches} · ${steps}ステップ · ロボットへの引き渡し`,
    workflow: "ワークフロー",
    exportLegend: "書き出し",
    nativeOperation: "ネイティブ操作",
    chooseOperation: "操作を選ぶ",
    exportRequest: "ネイティブリクエストを書き出す",
    exportHandoff: "再開用の引き継ぎを書き出す",
    saveRun: "製造の実行を保存",
    importLegend: "読み込み",
    openRun: "製造の実行かネイティブの記録を開く",
    reviewSavedRun: "保存した実行を確認",
    importedRun: "読み込んだ実行",
    replaceSetup: (current, saved) =>
      `現在の設定と受け入れた結果${current}件を、保存した設定と受け入れた結果${saved}件に置き換えますか?`,
    useSavedRun: "保存した製造の実行を使う",
    keepRun: "現在の実行を残す",
    reviewResult: "ネイティブ結果を確認",
    resultMatches: (operation) =>
      `この結果は操作 ${operation} に一致します。受け入れるまで、現在の製造の実行は変わりません。`,
    acceptResult: "一致するネイティブ結果を受け入れる",
    keepProductionRun: "現在の製造の実行を残す",
    canvas: "ネイティブ作業のキャンバス",
    calibration: "フィナンシェの Tier 2 校正",
    settings: (trays, pieces, stage, portion, bake, cool, pack) =>
      `1バッチ${trays}天板 · 1天板${pieces}個 · 準備 ${stage} · 計量・分割 ${portion} · 焼成 ${bake} · 冷却 ${cool} · 包装 ${pack} min`,
    calibrated: " · 校正済み",
    batter: "フィナンシェ生地",
    batterValue: (grams, cavities, percent) =>
      `${grams} g (型${cavities}個 @ 25 g · 乳化 ${percent}%)`,
    bake: "フィナンシェの焼成",
    bakeValue: (grams, pieces, piece, peak) =>
      `${grams} g (${pieces}個 @ ${piece} g · ${peak} °C MBCO-5E)`,
    pack: "フィナンシェの包装",
    packValue: (grams, packed, crumb) =>
      `正味 ${grams} g (包装${packed}個 + くずの確認 ${crumb} g)`,
    heldHandoffs: "保留中の引き渡し",
    handoff: "引き渡し",
    follows: (name) => `${name}の次`,
    batchState: {
      completed: "完了",
      running: "実行中",
      queued: "待機中",
    },
    oneWait: (seconds, station) => `待ち1件 · ${station}で${seconds} s`,
    waits: (count, seconds) => `待ち${count}件 · ${seconds} s`,
    allSteps: (count) => `全${count}ステップ`,
    chip: {
      run: "実行",
      done: "完了",
      next: "次",
      queued: "待機中",
    },
    mouldsToCell: "型 → セル",
    robotTray: (tray) => `ロボット天板${tray}`,
    nodeLabel: (title, status) =>
      `${title}。${status}。矢印キーでカードを動かします。Shift で速く動きます。`,
    plannedLabel: (title, predecessor) =>
      `${title}。予定: ${predecessor} の結果を受け入れると始まります。矢印キーでカードを動かします。Shift で速く動きます。`,
    after: (predecessor) => `${predecessor} のあと`,
  },
});

function surfaceText(): (typeof SURFACE_TEXT)["en"] {
  return SURFACE_TEXT[portalLanguage()];
}

export function timelineDrawer(
  workspace: ProductionWorkspace,
  data: Ready,
): React.ReactNode {
  return (
    <section
      className="production-timeline-drawer"
      aria-label={surfaceText().timeline}
    >
      <div className="production-timeline-header">
        <h3>{surfaceText().timeline}</h3>
      </div>
      <div className="production-timeline-tracks">
        {data.run.batches.map(
          AuthorViews.track.bind(null, workspace, data.run),
        )}
        {data.run.resources.map(
          AuthorViews.workerTrack.bind(null, workspace, data.run),
        )}
        <NativeTimelineTrack
          run={data.run}
          time={workspace.props.session.cursor.time}
          selection={workspace.props.session.selection}
          onSeek={workspace.inspect.bind(workspace)}
        />
        {data.run.nativeHolds.map(AuthorViews.hold.bind(null, workspace))}
        {data.run.unresolvedWaits.map(
          AuthorViews.unresolvedWait.bind(null, workspace, data.run),
        )}
      </div>
    </section>
  );
}

function executing(workspace: ProductionWorkspace): boolean {
  return runJobActive(workspace.props.browserJob);
}

export function browserExecution(
  workspace: ProductionWorkspace,
  data: Ready,
): React.ReactNode {
  const next = nextProductionExecution(data.plan, data.run);
  const rerun =
    next.kind === "complete" && canRerunProductionInBrowser(data.plan);
  const canRun = next.kind === "execute" || rerun;
  const running = executing(workspace);
  const job = workspace.props.browserJob;
  const readOnly = workspace.props.session.readOnly;
  const text = surfaceText();
  let status: string;
  let idle = false;
  if (readOnly.length > 0) status = text.readOnly(readOnly.join(" "));
  else if (job.kind === "failed") status = job.message;
  else if (job.kind === "starting") status = text.startingMuJoCo;
  else if (job.kind === "running")
    status = text.runningMuJoCo(jobStepLabel(job.steps, portalLanguage()));
  else if (job.kind === "reviewing") status = text.reviewingResult;
  else if (job.kind === "stopping") status = text.stoppingMuJoCo;
  else if (workspace.props.browserNotice !== "")
    status = workspace.props.browserNotice;
  else if (rerun) status = text.runAgain(next.message);
  else if (next.kind !== "execute") status = next.message;
  else {
    status = text.runIdle;
    idle = true;
  }
  return (
    <div
      className="production-browser-run"
      aria-label={text.browserExecution}
      data-run-job={job.kind}
    >
      {running ? (
        <button
          type="button"
          className="production-primary"
          disabled={job.kind === "stopping"}
          onClick={workspace.props.stopSimulation}
        >
          {text.stop}
        </button>
      ) : (
        <button
          type="button"
          className="production-primary"
          disabled={
            !canRun ||
            readOnly.length > 0 ||
            productionBusy(workspace.props.session) ||
            reviewBlocks(workspace.props.session)
          }
          onClick={runInBrowser.bind(null, workspace)}
        >
          {text.runInBrowser}
        </button>
      )}
      <p role="status" data-idle={idle}>
        {status}
      </p>
    </div>
  );
}

function runInBrowser(workspace: ProductionWorkspace): void {
  workspace.props.playback.pause();
  workspace.props.runInBrowser();
}

function catalogSectionContent(
  workspace: ProductionWorkspace,
): React.ReactNode {
  const section = workspace.state.catalogSection;
  return section === null ? null : (
    <>
      <CatalogHead id={section} />
      <div className="production-menu-subview">
        <RecipeSetup
          section={section}
          connection={workspace.props.connection}
          settings={workspace.props.settings}
          procedure={workspace.props.procedure}
          persistentSaveStatus={workspace.props.persistentSaveStatus}
          saveChanged={workspace.props.saveChanged}
          prepared={RecipeFiles.showRecipe.bind(null, workspace)}
          runSpanner={workspace.props.runSpanner}
          openSharedRun={RecipeFiles.openSharedProduction.bind(null, workspace)}
        />
      </div>
    </>
  );
}

function catalogMenuList(
  workspace: ProductionWorkspace,
  data: Ready,
): React.ReactNode {
  const batchSummary = data.run.batches
    .map((batch) => workName(data.run, batch.id))
    .join(" → ");
  const processStepCount = data.run.intervals.filter(
    (interval) => interval.kind === "process",
  ).length;
  const text = surfaceText();
  const rehearsal = workspace.props.session.procedure === "rehearsal";
  const current = rehearsal ? "rehearsal-production" : "active-production";
  return (
    <>
      <WorkflowCatalog
        current={current}
        rows={catalogRows(workspace.openCatalogRow.bind(workspace), {
          workspace: workspace.props.connection.kind === "workspace",
          facts: {
            [current]: rehearsal
              ? text.rackHandoff(batchSummary)
              : text.robotHandoffs(batchSummary, processStepCount),
          },
        })}
      />
      {workspace.props.floor.comparisons.length > 0 && (
        <FactoryComparison
          results={workspace.props.floor.comparisons}
          current={null}
          capture={workspace.props.floor.captureComparison}
          clear={workspace.props.floor.clearComparisons}
        />
      )}
      <RecipeFilePicker
        disabled={productionBusy(workspace.props.session)}
        onChange={RecipeFiles.openOvenFile.bind(null, workspace)}
      />
    </>
  );
}

export function content(
  workspace: ProductionWorkspace,
  data: Ready,
): React.ReactNode {
  const text = surfaceText();
  const shared = PRODUCTION_TEXT[portalLanguage()];
  switch (workspace.props.session.panel) {
    case "workflow":
    case "timeline": {
      const activeBatch =
        workspace.state.activeBatchId === null
          ? undefined
          : data.run.batches.find(
              batchWithId.bind(null, workspace.state.activeBatchId),
            );
      const depth =
        activeBatch !== undefined
          ? 2
          : workspace.state.catalogSection !== null
            ? 1
            : 0;
      const showActiveProduction =
        workspace.state.catalogSection === null ||
        workspace.state.catalogSection === "active-production" ||
        workspace.state.catalogSection === "rehearsal-production";
      return (
        <div className="production-menu-viewport">
          <div
            className="production-menu-track production-menu-track-3"
            data-depth={depth}
          >
            <div className="production-menu-page" data-active={depth === 0}>
              <div className="production-section-header">
                {/* The page before, or the floor's Recipes panel. */}
                <button
                  type="button"
                  className="production-menu-back"
                  onClick={workspace.goBack.bind(workspace)}
                >
                  {shared.back}
                </button>
                <h3>{text.workflow}</h3>
              </div>
              {catalogMenuList(workspace, data)}
            </div>
            <div className="production-menu-page" data-active={depth === 1}>
              <div className="production-section-header">
                <button
                  type="button"
                  className="production-menu-back"
                  onClick={workspace.goBack.bind(workspace)}
                >
                  {shared.back}
                </button>
              </div>
              {showActiveProduction
                ? hybridBatchChain(workspace, data)
                : catalogSectionContent(workspace)}
            </div>
            <div className="production-menu-page" data-active={depth === 2}>
              <div className="production-section-header">
                <button
                  type="button"
                  className="production-menu-back"
                  onClick={workspace.goBack.bind(workspace)}
                >
                  {shared.back}
                </button>
                {activeBatch !== undefined && (
                  <span className="production-section-hint">
                    {batchTitle(data.run, activeBatch)}
                  </span>
                )}
              </div>
              {activeBatch !== undefined &&
                AuthorViews.batchDetail(workspace, data.run, activeBatch)}
            </div>
          </div>
        </div>
      );
    }
    case "author":
      return workspace.props.session.procedure === "rehearsal"
        ? RehearsalAuthoring.rehearsalAuthor(workspace, data)
        : AuthorViews.author(workspace, data);
    case "details":
      return AuthorViews.details(workspace, data.run);
    case "files": {
      const operations = data.plan.operations.map(
        operationChoice.bind(null, data.plan.procedure),
      );
      return (
        <>
          <div className="production-section-header">
            <button
              type="button"
              className="production-menu-back"
              onClick={workspace.goBack.bind(workspace)}
            >
              {shared.back}
            </button>
            <h3>{shared.files}</h3>
          </div>
          <fieldset className="production-assignment">
            <legend>{text.exportLegend}</legend>
            <label>
              {text.nativeOperation}
              <Select.Root
                items={operations}
                value={workspace.props.session.operationId}
                disabled={productionBusy(workspace.props.session)}
                onValueChange={workspace.operation.bind(workspace)}
              >
                <Select.Trigger>
                  <Select.Value placeholder={text.chooseOperation} />
                </Select.Trigger>
                <Select.Popup>{operations.map(renderItem)}</Select.Popup>
              </Select.Root>
            </label>
            <div className="production-author-actions">
              <button type="button" onClick={workspace.request.bind(workspace)}>
                {text.exportRequest}
              </button>
              {workspace.selectedOperation()?.start.kind === "continuation" && (
                <button
                  type="button"
                  onClick={workspace.exportHandoff.bind(workspace)}
                >
                  {text.exportHandoff}
                </button>
              )}
              <button type="button" onClick={workspace.save.bind(workspace)}>
                {text.saveRun}
              </button>
            </div>
          </fieldset>
          <fieldset className="production-assignment">
            <legend>{text.importLegend}</legend>
            <label>
              {text.openRun}
              <input
                ref={workspace.fileInput}
                type="file"
                accept=".json,application/json"
                disabled={
                  productionBusy(workspace.props.session) ||
                  executing(workspace)
                }
                onChange={workspace.open.bind(workspace)}
              />
            </label>
            {workspace.props.session.review.kind === "run" && (
              <section
                className="workcell-save-review"
                aria-label={text.reviewSavedRun}
              >
                <h4 ref={workspace.runReviewHeading} tabIndex={-1}>
                  {text.reviewSavedRun}
                </h4>
                <p>
                  {workspace.props.session.review.review.savedRun?.name ??
                    text.importedRun}
                </p>
                {workspace.props.session.review.review.savedRun !== null && (
                  <code>
                    {workspace.props.session.review.review.savedRun.id}
                  </code>
                )}
                <p>
                  {text.replaceSetup(
                    acceptedProductionResults(
                      workspace.props.session.review.review.from.plan,
                    ),
                    acceptedProductionResults(
                      workspace.props.session.review.review.plan,
                    ),
                  )}
                </p>
                <div className="production-author-actions">
                  <button onClick={workspace.accept.bind(workspace)}>
                    {text.useSavedRun}
                  </button>
                  <button
                    onClick={workspace.resolveRunOpen.bind(
                      workspace,
                      workspace.props.session.review.review,
                      "discard",
                    )}
                  >
                    {text.keepRun}
                  </button>
                </div>
              </section>
            )}
            {workspace.props.session.review.kind === "recording" && (
              <section
                className="workcell-save-review"
                aria-labelledby="production-recording-review-heading"
              >
                <h4
                  id="production-recording-review-heading"
                  ref={workspace.recordingHeading}
                  tabIndex={-1}
                >
                  {text.reviewResult}
                </h4>
                <p>
                  {text.resultMatches(
                    workspace.props.session.review.operationId,
                  )}
                </p>
                <RecordingCandidatePreview
                  recording={workspace.props.session.review.recording}
                />
                <div className="production-author-actions">
                  <button
                    type="button"
                    onClick={workspace.accept.bind(workspace)}
                  >
                    {text.acceptResult}
                  </button>
                  <button
                    type="button"
                    onClick={workspace.discardRecording.bind(workspace)}
                  >
                    {text.keepProductionRun}
                  </button>
                </div>
              </section>
            )}
          </fieldset>
          {workspace.props.session.procedure === "rehearsal" &&
            workspace.props.connection.kind === "workspace" && (
              <WorkspaceRunsPanel
                kind="rehearsal-run"
                connection={workspace.props.connection}
                saveStatus={workspace.props.saveStatus}
                proposal={workspace.props.runSaveProposal}
                saveChanged={workspace.props.saveChanged}
                source={
                  workspace.props.session.readOnly.length > 0 ? null : data.plan
                }
                open={workspace.props.prepareRunOpen}
              />
            )}
          {workspace.props.session.procedure === "financier" &&
            workspace.props.connection.kind === "workspace" && (
              <WorkspaceRunsPanel
                kind="production"
                connection={workspace.props.connection}
                saveStatus={workspace.props.saveStatus}
                proposal={null}
                saveChanged={workspace.props.saveChanged}
                source={data.plan}
                open={workspace.props.prepareRunOpen}
              />
            )}
        </>
      );
    }
  }
}

function hybridBatchChain(
  workspace: ProductionWorkspace,
  data: Ready,
): React.ReactNode {
  const knownBatchIds = new Set(data.run.batches.map((b) => b.id));
  const orphanOperations = data.plan.operations.filter(
    (op) => !knownBatchIds.has(op.batchId),
  );
  const orphanPlanned = data.plan.planned.filter(
    (op) => !knownBatchIds.has(op.batchId),
  );
  const {
    calibratedBatter,
    calibratedBake,
    calibratedPack,
    handoffRecoveryPreset,
  } = workspace.state;
  const hasTier2Calibration =
    calibratedBatter !== null ||
    calibratedBake !== null ||
    calibratedPack !== null ||
    handoffRecoveryPreset !== "nominal-handoff";
  const activeSettings = data.plan.settings;
  const gatedHandoffCount = data.plan.operations.filter(
    (op) => op.dependsOn.length > 0 || op.earliestStartSeconds > 0,
  ).length;
  const text = surfaceText();
  const handoffPresets = productionChoices().handoffPresets;
  return (
    <div
      className="production-hybrid-list"
      role="group"
      aria-label={text.canvas}
    >
      <section
        className="production-hybrid-card"
        aria-label={text.calibration}
        data-tier2-calibrated={hasTier2Calibration ? "true" : "false"}
        data-handoff-recovery-preset={handoffRecoveryPreset}
      >
        <header className="production-hybrid-card-header">
          <div className="production-hybrid-card-title">
            <span className="production-hybrid-status">
              {text.settings(
                activeSettings.traysPerBatch,
                activeSettings.piecesPerTray,
                activeSettings.stage,
                activeSettings.portion,
                activeSettings.bake,
                activeSettings.cool,
                activeSettings.pack,
              )}
              {hasTier2Calibration ? text.calibrated : ""}
            </span>
          </div>
        </header>
        <dl className="production-details-dl">
          {calibratedBatter !== null && (
            <>
              <dt>{text.batter}</dt>
              <dd>
                {text.batterValue(
                  calibratedBatter.totalBatterG.toFixed(1),
                  calibratedBatter.mouldCavitiesYield,
                  calibratedBatter.emulsificationPct,
                )}
              </dd>
            </>
          )}
          {calibratedBake !== null && (
            <>
              <dt>{text.bake}</dt>
              <dd>
                {text.bakeValue(
                  calibratedBake.bakedFinanciersG.toFixed(1),
                  calibratedBake.acceptedPieces,
                  calibratedBake.pieceMassG.toFixed(1),
                  calibratedBake.peakOvenTempC.toFixed(0),
                )}
              </dd>
            </>
          )}
          {calibratedPack !== null && (
            <>
              <dt>{text.pack}</dt>
              <dd>
                {text.packValue(
                  calibratedPack.packedNetMassG.toFixed(1),
                  calibratedPack.packedPieces,
                  calibratedPack.crumbSampleG.toFixed(1),
                )}
              </dd>
            </>
          )}
          <dt>{text.heldHandoffs}</dt>
          <dd>{gatedHandoffCount}</dd>
        </dl>
        <label className="production-handoff-preset-control">
          {text.handoff}
          <Select.Root
            items={handoffPresets}
            value={handoffRecoveryPreset}
            onValueChange={(v) => {
              if (v === null) return;
              const next: FinancierHandoffRecoveryPreset =
                v === "carrier-slip-recovery" || v === "cell-2-restage-recovery"
                  ? v
                  : "nominal-handoff";
              RecipeFiles.applyHandoffRecoveryPreset(workspace, next);
            }}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{handoffPresets.map(renderItem)}</Select.Popup>
          </Select.Root>
        </label>
      </section>
      {data.run.batches.map((batch, index) => (
        <React.Fragment key={batch.id}>
          {hybridBatchCard(workspace, data, batch, index)}
        </React.Fragment>
      ))}
      {(orphanOperations.length > 0 || orphanPlanned.length > 0) && (
        <div className="production-canvas">
          {orphanOperations.map(nativeCanvasNode.bind(null, workspace, data))}
          {orphanPlanned.map(plannedCanvasNode.bind(null, workspace))}
        </div>
      )}
    </div>
  );
}

function hybridBatchCard(
  workspace: ProductionWorkspace,
  data: Ready,
  batch: Batch,
  index: number,
): React.ReactNode {
  const run = data.run;
  const allIntervals = run.intervals.filter(batchTask.bind(null, batch.id));
  const primarySteps = allIntervals.filter(
    (interval) => interval.kind === "process",
  );
  const displaySteps = primarySteps.length > 0 ? primarySteps : allIntervals;
  const waits = batchWaits(run, batch.id);
  const totalWaitSeconds = Math.round(
    waits.reduce((sum, item) => sum + item.seconds, 0),
  );
  const batchOperations = data.plan.operations.filter(
    inBatch.bind(null, batch.id),
  );
  const batchPlanned = data.plan.planned.filter(
    (item) => item.batchId === batch.id,
  );
  const states = allIntervals.flatMap((interval) =>
    interval.kind === "wait"
      ? []
      : [taskAt(run, interval, workspace.props.session.cursor.time).kind],
  );
  const hasRunning = states.includes("running");
  const allCompleted =
    allIntervals.length > 0 && states.every((state) => state === "completed");
  const badgeState = allCompleted
    ? "completed"
    : index === 0 && hasRunning
      ? "running"
      : index === 1 && waits.length > 0
        ? "waiting"
        : "queued";
  const workerFlow = batchWorkerFlow(run, displaySteps);
  const previousBatch = index > 0 ? run.batches[index - 1] : undefined;
  const text = surfaceText();
  const headerStatus =
    previousBatch !== undefined
      ? `${text.follows(workName(run, previousBatch.id))}${workerFlow ? ` · ${workerFlow}` : ""}`
      : `${text.batchState[allCompleted ? "completed" : hasRunning ? "running" : "queued"]}${workerFlow ? ` · ${workerFlow}` : ""}`;
  const waitSummaryText =
    waits.length === 0
      ? null
      : waits.length === 1
        ? text.oneWait(
            totalWaitSeconds,
            shortStationName(waits[0]!.first.station),
          )
        : text.waits(waits.length, totalWaitSeconds);
  return (
    <section className="production-hybrid-card" data-state={badgeState}>
      <header className="production-hybrid-card-header">
        <div className="production-hybrid-card-title">
          <span className="production-hybrid-badge" data-state={badgeState}>
            {workName(run, batch.id)}
          </span>
          <span className="production-hybrid-status">{headerStatus}</span>
        </div>
        <div className="production-hybrid-header-meta">
          {waitSummaryText !== null && (
            <span
              className="production-hybrid-wait-summary"
              data-multi={waits.length > 1}
            >
              {waitSummaryText}
            </span>
          )}
          <button
            type="button"
            className="production-hybrid-more"
            onClick={workspace.openBatch.bind(workspace, batch.id)}
          >
            <span>{text.allSteps(allIntervals.length)}</span>
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </header>

      {displaySteps.length > 0 && (
        <div className="production-hybrid-steps">
          {displaySteps.map((interval, stepIndex) =>
            hybridStepChip(
              workspace,
              run,
              batch.id,
              displaySteps,
              interval,
              stepIndex,
            ),
          )}
        </div>
      )}

      {(batchOperations.length > 0 || batchPlanned.length > 0) && (
        <div className="production-hybrid-trays">
          {batchOperations.map(nativeCanvasNode.bind(null, workspace, data))}
          {batchPlanned.map(plannedCanvasNode.bind(null, workspace))}
        </div>
      )}
    </section>
  );
}

function hybridStepChip(
  workspace: ProductionWorkspace,
  run: Run,
  batchId: string,
  steps: readonly Interval[],
  interval: Interval,
  stepIndex: number,
): React.ReactNode {
  if (interval.kind === "wait") return null;
  const text = surfaceText();
  let workerName = PRODUCTION_TEXT[portalLanguage()].unattended;
  if (interval.attended)
    workerName = humanResource(run, interval.executor).name;
  else if (interval.kind === "native")
    workerName = interval.operation.attempt.input.bindings.cell;
  const rawState = taskAt(
    run,
    interval,
    workspace.props.session.cursor.time,
  ).kind;
  const stationWait = stationWaitForStep(run, batchId, interval.station);
  const prevStep = stepIndex > 0 ? steps[stepIndex - 1] : undefined;
  const prevState =
    prevStep !== undefined && prevStep.kind !== "wait"
      ? taskAt(run, prevStep, workspace.props.session.cursor.time).kind
      : null;
  let chipState: "running" | "completed" | "waiting" | "queued" = "queued";
  let subtitle: string;
  if (rawState === "running") {
    chipState = "running";
    subtitle = `${workerName} · ${text.chip.run}`;
  } else if (stationWait !== null && rawState === "queued") {
    chipState = "waiting";
    subtitle = compactStationWait(stationWait.label, stationWait.seconds);
  } else if (rawState === "completed") {
    chipState = "completed";
    subtitle = `${workerName} · ${text.chip.done}`;
  } else if (interval.station === "cool" && !interval.attended) {
    chipState = "queued";
    subtitle = text.mouldsToCell;
  } else if (prevState === "running" || prevState === "completed") {
    chipState = "queued";
    subtitle = `${workerName} · ${text.chip.next}`;
  } else {
    chipState = "queued";
    subtitle = `${workerName} · ${text.chip.queued}`;
  }
  const shortTitle = shortProcessTitle(interval);
  const targetInterval =
    chipState === "waiting" && stationWait !== null
      ? stationWait.first
      : interval;
  return (
    <button
      key={interval.id}
      type="button"
      className="production-hybrid-step"
      data-state={chipState}
      aria-pressed={
        workspace.props.session.selection.kind === "task" &&
        workspace.props.session.selection.id === interval.id
      }
      onClick={workspace.inspect.bind(workspace, targetInterval)}
    >
      <strong>
        {stepIndex + 1}. {shortTitle}
      </strong>
      <span>{subtitle}</span>
    </button>
  );
}

function nativeCanvasNode(
  workspace: ProductionWorkspace,
  data: Ready,
  operation: ProductionWorkcell,
): React.ReactNode {
  const point = workspace.props.session.presentation[operation.id];
  if (point === undefined) return null;
  const status = nativeOperationStatus(
    data,
    operation,
    workspace.props.session.cursor.time,
  );
  const trayState =
    status === "Awaiting native result"
      ? "ready"
      : status === "Recovery required"
        ? "failed"
        : status === "running"
          ? "running"
          : status === "completed"
            ? "completed"
            : "queued";
  const visibleTitle =
    workspace.props.session.procedure === "rehearsal"
      ? cardTitle(workspace.props.session.procedure, operation)
      : `5${String.fromCharCode(96 + operation.tray)}. ${surfaceText().robotTray(operation.tray)}`;
  const visibleStatus = compactNativeTrayStatus(status);
  return (
    <button
      key={operation.id}
      type="button"
      className="production-canvas-node"
      data-tray-state={trayState}
      style={{ left: point.x, top: point.y }}
      onClick={workspace.chooseNativeOperation.bind(workspace, operation)}
      onKeyDown={workspace.moveNode.bind(workspace, operation.id)}
      aria-label={surfaceText().nodeLabel(
        cardTitle(workspace.props.session.procedure, operation),
        nativeStatusLabel(status),
      )}
    >
      <strong>{visibleTitle}</strong>
      <span>{visibleStatus} ›</span>
    </button>
  );
}

function plannedCanvasNode(
  workspace: ProductionWorkspace,
  operation: PlannedProductionWorkcell,
): React.ReactNode {
  const point = workspace.props.session.presentation[operation.id];
  if (point === undefined) return null;
  const title = PRODUCTION_TEXT[portalLanguage()].trayStep(
    operation.batchId,
    operation.step,
    stepDisplayName(operation),
  );
  const text = surfaceText();
  return (
    <button
      key={operation.id}
      type="button"
      className="production-canvas-node"
      data-tray-state="queued"
      style={{ left: point.x, top: point.y }}
      onKeyDown={workspace.moveNode.bind(workspace, operation.id)}
      aria-label={text.plannedLabel(title, operation.predecessorId)}
    >
      <strong>{title}</strong>
      <span>{text.after(operation.predecessorId)} ›</span>
    </button>
  );
}
