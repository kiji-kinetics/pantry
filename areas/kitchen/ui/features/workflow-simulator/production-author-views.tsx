import { productionBusy } from "./production-activity";
import * as RecipeFiles from "./production-recipe-files";
import * as RehearsalAuthoring from "./production-rehearsal-authoring";
import { replacementReview } from "./production-review";
import * as Views from "./workspace-views";
import { Select } from "@kiji-kinetics/ui/select";
import { SegmentedControl } from "./docks/shared";
import { PRODUCTION_SCENARIO_PICKER, ScenarioPicker } from "./scenario-picker";
import type { BatchWaitSummary } from "./production-workspace-helpers";
import { OvenRouteAuthor } from "../production-run/oven-route-author";
import { RecipeNumber } from "../production-run/shared/recipe-form";
import React from "react";
import { productionMaterialAt } from "@kiji-kinetics/production-simulation/recipes/bakery/production-material";
import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import {
  productionAssignmentId,
  productionTaskChoices,
  type ProductionTaskChoice,
  type ProductionManualTask,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { ProductionWorkcell } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import {
  describe,
  humanResource,
  taskAt,
  metrics,
  workName,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  type Run,
  type Interval,
  type Batch,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { TimelineTrack, WorkerTimelineTrack } from "./timeline";
import { selectionContext } from "@kiji-kinetics/production-simulation/simulator/selection";
import type { ProductionReady as Ready } from "./production-session";
import { coldCell } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-instances";
import {
  productionChoices,
  renderItem,
  workerChoices,
  type SelectChoice,
} from "./production-workspace-choices";
import type { ProductionWorkspace } from "./production-workspace";
import {
  activeMaterialReservation,
  batchHold,
  batchTask,
  batchWaits,
  hasNativeOperation,
  hasPredecessor,
  holdForOperation,
  inBatch,
  isManualChoice,
  manualTaskWithId,
  matchesDraftAssignment,
  materialLocation,
  materialStatus,
  nativeFailureLabel,
  otherTask,
  reservedCellNames,
  selectedNativeStatus,
  taskChoice,
  waitForBatch,
} from "./production-workspace-queries";
import { elapsedText } from "./playback-cursor";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";
import { SIMULATOR_WORDS } from "../shared/simulator-words";

const AUTHOR_TEXT = defineMessages({
  en: {
    manual: "Manual operations and transfers",
    task: "Task",
    earliestTask: "Earliest task start (s · after 06:00)",
    prerequisites: (count: number) =>
      `Additional task prerequisites (${count})`,
    editScenario: "Edit production scenario",
    loadProcedure: "Load a shared procedure to author an oven route.",
    useRobot: "Use Robot cold transfer",
    stagingBaker: "Staging and clearance baker",
    afterTasks: (count: number) => `After completed tasks (${count})`,
    afterCooling: "Starts after this batch cools.",
    earliestStaging: "Earliest staging time (s · after 06:00)",
    ovenAvailability: "Oven availability",
    preview: (
      transfers: number,
      batches: number,
      gated: number,
      end: string,
      unfinished: number,
    ) =>
      `Valid preview: ${transfers} Robot transfers across ${batches} batches. ${gated} have authored task prerequisites. The provisional run ends at ${end} seconds with ${unfinished} unfinished batches.`,
    previewScenario: "Preview scenario",
    applyPreview: "Apply preview and prepare new requests",
    discardDraft: "Discard draft changes",
    saveOrOpen: "Save or open workspace scenario",
    scenarioName: "Scenario name",
    note: "Timing and calibration note",
    saving: "Saving…",
    saveCopy: "Save scenario copy",
    waitTotal: (label: string, seconds: number) =>
      `Wait · ${label} · ${seconds} s total`,
    resultNeeded: (tray: number) =>
      `Tray ${tray} · Native result needed · Request and evidence`,
    holdAt: (time: string, tray: number) => `At ${time} · Tray ${tray}: `,
    holdFailed: (failure: string) =>
      `${failure}; Robot cell and cooling allocation held.`,
    holdAwaiting: "Awaiting matching native evidence; Robot cell reserved.",
    jump: "Jump to reservation",
    blocked: (batch: string, station: string, label: string) =>
      `${batch} is blocked at ${station}: ${label}`,
    detailsMode: "Details mode",
    inspect: "Inspect",
    selectTray: "Select tray",
    trayStep: (tray: string, step: number) => `Tray ${tray} · ${step}`,
    selectBatch: "Select a batch or task.",
    activeStep: "Active step",
    window: "Window",
    handoffSection: "Material and tooling handoff",
    material: "Material",
    batchTray: (batch: string, tray: number) => `Batch ${batch} · Tray ${tray}`,
    status: "Status",
    trayLocation: "Tray location",
    ovenShelf: "Maruzen oven shelf",
    rackSlot: "Reserved rack slot",
    handoff: "Handoff",
    payload: "Payload",
    reservedCell: "Reserved cell",
    none: "None",
  },
  ja: {
    manual: "手作業の操作と搬送",
    task: "作業",
    earliestTask: "作業の最早開始 (秒 · 06:00 から)",
    prerequisites: (count) => `追加の前提作業 (${count})`,
    editScenario: "製造のシナリオを編集",
    loadProcedure: "オーブンのルートを作るには、共有の手順を読み込みます。",
    useRobot: "ロボットの冷却搬送を使う",
    stagingBaker: "準備と片付けの作業者",
    afterTasks: (count) => `完了した作業のあと (${count})`,
    afterCooling: "このバッチの冷却後に始まります。",
    earliestStaging: "準備の最早時刻 (秒 · 06:00 から)",
    ovenAvailability: "オーブンの稼働",
    preview: (transfers, batches, gated, end, unfinished) =>
      `有効なプレビュー: ${batches}バッチでロボット搬送${transfers}件。前提作業を設定したもの${gated}件。仮の実行は${end}秒で終わり、未完了のバッチは${unfinished}件です。`,
    previewScenario: "シナリオをプレビュー",
    applyPreview: "プレビューを適用して新しいリクエストを準備",
    discardDraft: "下書きの変更を破棄",
    saveOrOpen: "ワークスペースのシナリオを保存・開く",
    scenarioName: "シナリオ名",
    note: "時間と校正のメモ",
    saving: "保存中…",
    saveCopy: "シナリオのコピーを保存",
    waitTotal: (label, seconds) => `待ち · ${label} · 合計 ${seconds} s`,
    resultNeeded: (tray) =>
      `天板${tray} · ネイティブ結果が必要 · リクエストと結果`,
    holdAt: (time, tray) => `${time} · 天板${tray}: `,
    holdFailed: (failure) =>
      `${failure}。ロボットセルと冷却の割り当てを保留しています。`,
    holdAwaiting:
      "一致するネイティブ結果を待っています。ロボットセルを確保しています。",
    jump: "確保した時刻へ移動",
    blocked: (batch, station, label) =>
      `${batch}は${station}で止まっています: ${label}`,
    detailsMode: "詳細の表示",
    inspect: "確認",
    selectTray: "天板を選ぶ",
    trayStep: (tray, step) => `天板${tray} · ${step}`,
    selectBatch: "バッチか作業を選んでください。",
    activeStep: "実行中のステップ",
    window: "時間帯",
    handoffSection: "材料と道具の引き渡し",
    material: "材料",
    batchTray: (batch, tray) => `バッチ${batch} · 天板${tray}`,
    status: "状態",
    trayLocation: "天板の場所",
    ovenShelf: "Maruzen オーブンの段",
    rackSlot: "確保したラックの段",
    handoff: "引き渡し",
    payload: "積載",
    reservedCell: "確保したセル",
    none: "なし",
  },
});

function authorText(): (typeof AUTHOR_TEXT)["en"] {
  return AUTHOR_TEXT[portalLanguage()];
}

function sharedText(): (typeof PRODUCTION_TEXT)["en"] {
  return PRODUCTION_TEXT[portalLanguage()];
}

function selectManualTask(
  workspace: ProductionWorkspace,
  value: string | null,
): void {
  if (value !== null)
    workspace.props.authored({ kind: "manualTaskSelected", id: value });
}

function editManualTask(
  workspace: ProductionWorkspace,
  task: ProductionManualTask,
): void {
  workspace.editDraft({ kind: "manual", task });
}

function manualWorker(
  workspace: ProductionWorkspace,
  task: ProductionManualTask,
  value: string | null,
): void {
  if (value === null) return;
  editManualTask(workspace, {
    bakeryTaskId: task.bakeryTaskId,
    workerId: value === "automatic" ? null : `human-${Number(value)}`,
    dependsOn: task.dependsOn,
    earliestStartSeconds: task.earliestStartSeconds,
  });
}

function manualStart(
  workspace: ProductionWorkspace,
  task: ProductionManualTask,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  editManualTask(workspace, {
    bakeryTaskId: task.bakeryTaskId,
    workerId: task.workerId,
    dependsOn: task.dependsOn,
    earliestStartSeconds: Number(event.currentTarget.value),
  });
}

function manualDependency(
  workspace: ProductionWorkspace,
  task: ProductionManualTask,
  predecessor: string,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  const dependencies = new Set(task.dependsOn);
  if (event.currentTarget.checked) dependencies.add(predecessor);
  else dependencies.delete(predecessor);
  editManualTask(workspace, {
    bakeryTaskId: task.bakeryTaskId,
    workerId: task.workerId,
    dependsOn: [...dependencies].sort(),
    earliestStartSeconds: task.earliestStartSeconds,
  });
}

function manualPredecessor(
  workspace: ProductionWorkspace,
  task: ProductionManualTask,
  choice: ProductionTaskChoice,
): React.ReactNode {
  return (
    <label key={choice.id}>
      <input
        type="checkbox"
        checked={task.dependsOn.includes(choice.id)}
        onChange={manualDependency.bind(null, workspace, task, choice.id)}
      />
      {choice.label}
    </label>
  );
}

function manualAuthor(
  workspace: ProductionWorkspace,
  settings: Settings,
  workers: readonly SelectChoice[],
): React.ReactNode {
  const choices = productionTaskChoices(
    settings,
    workspace.props.session.draft,
    "cold-racking",
  );
  const tasks = choices.filter(isManualChoice).map(taskChoice);
  const bakers = [productionChoices().anyBaker, ...workers];
  const text = authorText();
  const id = workspace.props.session.manualTaskId;
  const task = workspace.props.session.manualTasks.find(
    manualTaskWithId.bind(null, id),
  ) ?? {
    bakeryTaskId: id,
    workerId: null,
    dependsOn: [],
    earliestStartSeconds: 0,
  };
  return (
    <fieldset className="production-assignment">
      <legend>{text.manual}</legend>
      <label>
        {text.task}
        <Select.Root
          items={tasks}
          value={id}
          onValueChange={selectManualTask.bind(null, workspace)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>{tasks.map(renderItem)}</Select.Popup>
        </Select.Root>
      </label>
      <label>
        {sharedText().assignedBaker}
        <Select.Root
          items={bakers}
          value={task.workerId === null ? "automatic" : task.workerId.slice(6)}
          onValueChange={manualWorker.bind(null, workspace, task)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>{bakers.map(renderItem)}</Select.Popup>
        </Select.Root>
      </label>
      <RecipeNumber
        label={text.earliestTask}
        min={0}
        max={settings.horizonMinutes * 60 - 1}
        step={1}
        value={task.earliestStartSeconds}
        onChange={manualStart.bind(null, workspace, task)}
      />
      <details>
        <summary>{text.prerequisites(task.dependsOn.length)}</summary>
        <div className="production-predecessors">
          {choices
            .filter(otherTask.bind(null, id))
            .map(manualPredecessor.bind(null, workspace, task))}
        </div>
      </details>
    </fieldset>
  );
}

export function author(
  workspace: ProductionWorkspace,
  data: Ready,
): React.ReactNode {
  const source =
    workspace.props.session.sourceProcedure ?? workspace.props.procedure;
  const text = authorText();
  const shared = sharedText();
  const choices = productionChoices();
  if (workspace.state.authorRoute === "oven-rack")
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
          <h3>{text.editScenario}</h3>
        </div>
        {detailsModeTabs(workspace, "author")}
        {RecipeFiles.authorRouteChoice(workspace)}
        {source === null ? (
          <p>{text.loadProcedure}</p>
        ) : (
          <OvenRouteAuthor
            key={source.revisionKey}
            procedure={source}
            connection={workspace.props.connection}
            open={RecipeFiles.showOven.bind(null, workspace)}
          />
        )}
      </>
    );
  const settings =
    workspace.props.session.sourceProcedure?.settings ?? data.plan.settings;
  const canSave =
    workspace.props.connection.kind === "workspace" &&
    workspace.props.connection.canManage &&
    source !== null;
  const assignments: React.ReactNode[] = [];
  const workers = workerChoices(settings.workerCount);
  for (let batch = 0; batch < settings.batchCount; batch++) {
    const batchId = String.fromCharCode(65 + batch);
    for (let tray = 1; tray <= settings.traysPerBatch; tray++) {
      const id = productionAssignmentId({ batchId, tray });
      const assignment = workspace.props.session.draft.find(
        matchesDraftAssignment.bind(null, id),
      );
      const predecessors = productionTaskChoices(
        settings,
        workspace.props.session.draft,
        "cold-racking",
      ).filter(otherTask.bind(null, id));
      assignments.push(
        <fieldset key={id} className="production-assignment">
          <legend>{shared.batchTray(batchId, tray)}</legend>
          <label>
            <input
              type="checkbox"
              checked={assignment !== undefined}
              onChange={workspace.toggleAssignment.bind(
                workspace,
                batchId,
                tray,
              )}
            />
            {text.useRobot}
          </label>
          {assignment !== undefined && (
            <>
              <label>
                {text.stagingBaker}
                <Select.Root
                  items={workers}
                  value={assignment.workerId.slice(6)}
                  onValueChange={workspace.changeWorker.bind(workspace, id)}
                >
                  <Select.Trigger>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup>{workers.map(renderItem)}</Select.Popup>
                </Select.Root>
              </label>
              <details>
                <summary>
                  {text.afterTasks(assignment.dependsOn.length)}
                </summary>
                <div className="production-predecessors">
                  {predecessors.length === 0 ? (
                    <p>{text.afterCooling}</p>
                  ) : (
                    predecessors.map(
                      workspace.predecessorChoice.bind(
                        workspace,
                        id,
                        assignment,
                      ),
                    )
                  )}
                </div>
              </details>
              <RecipeNumber
                label={text.earliestStaging}
                min={0}
                max={settings.horizonMinutes * 60 - 1}
                step={1}
                value={assignment.earliestStartSeconds}
                onChange={workspace.changeEarliestStart.bind(workspace, id)}
              />
            </>
          )}
        </fieldset>,
      );
    }
  }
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
        <h3>{text.editScenario}</h3>
      </div>
      {detailsModeTabs(workspace, "author")}
      {RecipeFiles.authorRouteChoice(workspace)}
      <div className="production-rehearsal-preset">
        <label>
          {shared.startFrom}
          <Select.Root
            items={choices.financierPresets}
            value={workspace.props.session.financierPreset}
            onValueChange={workspace.chooseFinancierPreset.bind(workspace)}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {choices.financierPresets.map(renderItem)}
            </Select.Popup>
          </Select.Root>
        </label>
        <button
          type="button"
          disabled={productionBusy(workspace.props.session)}
          onClick={workspace.startFinancierPreset.bind(workspace)}
        >
          {shared.replaceWithPreset}
        </button>
      </div>
      {workspace.productionReplacementReview()}
      <label>
        {text.ovenAvailability}
        <Select.Root
          items={choices.ovenVariants}
          value={workspace.props.session.draftVariant}
          onValueChange={workspace.changeVariant.bind(workspace)}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>{choices.ovenVariants.map(renderItem)}</Select.Popup>
        </Select.Root>
      </label>
      {manualAuthor(workspace, settings, workers)}
      <div className="production-assignment-list">{assignments}</div>
      {workspace.props.session.preview !== null && (
        <p>
          {text.preview(
            workspace.props.session.preview.plan.operations.length,
            workspace.props.session.preview.plan.settings.batchCount,
            workspace.props.session.preview.plan.operations.filter(
              hasPredecessor,
            ).length,
            workspace.props.session.preview.run.end.toFixed(0),
            metrics(workspace.props.session.preview.run).unfinished,
          )}
        </p>
      )}
      <div className="production-author-actions">
        <button
          onClick={workspace.previewDraft.bind(workspace)}
          disabled={productionBusy(workspace.props.session)}
        >
          {text.previewScenario}
        </button>
        <button
          onClick={workspace.applyDraft.bind(workspace)}
          disabled={
            workspace.props.session.preview === null ||
            replacementReview(workspace.props.session) !== null ||
            productionBusy(workspace.props.session)
          }
        >
          {text.applyPreview}
        </button>
        <button
          onClick={workspace.discardDraft.bind(workspace)}
          disabled={productionBusy(workspace.props.session)}
        >
          {text.discardDraft}
        </button>
      </div>
      <section
        className="production-workspace-save"
        aria-label={text.saveOrOpen}
      >
        <h4>{text.saveOrOpen}</h4>
        <label>
          {text.scenarioName}
          <input
            type="text"
            maxLength={80}
            value={workspace.props.session.draftName}
            onChange={workspace.changeName.bind(workspace)}
          />
        </label>
        <label>
          {text.note}
          <textarea
            maxLength={2000}
            value={workspace.props.session.draftNote}
            onChange={workspace.changeNote.bind(workspace)}
          />
        </label>
        <button
          onClick={RecipeFiles.saveDefinition.bind(null, workspace)}
          disabled={
            !canSave ||
            productionBusy(workspace.props.session) ||
            workspace.props.session.identity.kind !== "new" ||
            workspace.props.session.preview === null
          }
        >
          {workspace.props.session.activity.kind === "saving"
            ? text.saving
            : text.saveCopy}
        </button>
        {workspace.props.connection.kind === "workspace" && (
          <ScenarioPicker
            key={workspace.props.connection.organisationId}
            kind={PRODUCTION_SCENARIO_PICKER}
            organisationId={workspace.props.connection.organisationId}
            busy={productionBusy(workspace.props.session)}
            onLoad={RecipeFiles.openDefinition.bind(null, workspace)}
          />
        )}
      </section>
      {RehearsalAuthoring.baselineComparison(workspace, data)}
    </>
  );
}

export function batchDetail(
  workspace: ProductionWorkspace,
  run: Run,
  batch: Batch,
): React.ReactNode {
  const intervals = run.intervals.filter(batchTask.bind(null, batch.id));
  const waits = batchWaits(run, batch.id);
  return (
    <div className="production-batch-body">
      <div className="production-task-list">
        {intervals.map(task.bind(null, workspace, run))}
      </div>
      {waits.length > 0 && (
        <div className="production-wait-summary">
          {waits.map(waitSummary.bind(null, workspace))}
        </div>
      )}
      {workspace.props.session.data.kind === "ready" &&
        workspace.props.session.data.plan.operations
          .filter(inBatch.bind(null, batch.id))
          .map(requestCard.bind(null, workspace, run))}
      {run.nativeHolds
        .filter(batchHold.bind(null, batch.id))
        .map(hold.bind(null, workspace))}
      {run.unresolvedWaits
        .filter(waitForBatch.bind(null, batch.id))
        .map(unresolvedWait.bind(null, workspace, run))}
    </div>
  );
}

function task(
  workspace: ProductionWorkspace,
  run: Run,
  interval: Interval,
): React.ReactNode {
  if (interval.kind === "wait") return null;
  const shared = sharedText();
  let assignment = shared.unattended;
  if (interval.attended)
    assignment = humanResource(run, interval.executor).name;
  else if (interval.kind === "native")
    assignment = interval.operation.attempt.input.bindings.cell;
  return (
    <button
      key={interval.id}
      onClick={workspace.inspect.bind(workspace, interval)}
      aria-pressed={
        workspace.props.session.selection.kind === "task" &&
        workspace.props.session.selection.id === interval.id
      }
    >
      {describe(interval)} · {assignment} ·{" "}
      {
        shared.taskState[
          taskAt(run, interval, workspace.props.session.cursor.time).kind
        ]
      }
    </button>
  );
}

function waitSummary(
  workspace: ProductionWorkspace,
  summary: BatchWaitSummary,
): React.ReactNode {
  return (
    <button
      key={summary.label}
      onClick={workspace.inspect.bind(workspace, summary.first)}
    >
      {authorText().waitTotal(summary.label, Math.round(summary.seconds))}
    </button>
  );
}

function requestCard(
  workspace: ProductionWorkspace,
  run: Run,
  operation: ProductionWorkcell,
): React.ReactNode {
  if (run.intervals.some(hasNativeOperation.bind(null, operation.id)))
    return null;
  return (
    <button
      key={operation.id}
      onClick={workspace.inspectRequest.bind(workspace, operation.id)}
    >
      {authorText().resultNeeded(operation.tray)}
    </button>
  );
}

export function hold(
  workspace: ProductionWorkspace,
  hold: Run["nativeHolds"][number],
): React.ReactNode {
  const text = authorText();
  return (
    <p key={hold.operation.id}>
      {text.holdAt(
        elapsedText(hold.kind === "failed" ? hold.settledTime : hold.start),
        hold.operation.tray,
      )}
      {hold.kind === "failed"
        ? text.holdFailed(nativeFailureLabel(hold.failure))
        : text.holdAwaiting}{" "}
      <button
        onClick={workspace.seek.bind(
          workspace,
          hold.kind === "failed" ? hold.settledTime : hold.start,
        )}
      >
        {text.jump}
      </button>
    </p>
  );
}

export function unresolvedWait(
  workspace: ProductionWorkspace,
  run: Run,
  wait: Run["unresolvedWaits"][number],
): React.ReactNode {
  return (
    <p key={`${wait.batch}-${wait.station}-${wait.reason}`}>
      {authorText().blocked(
        workName(run, wait.batch),
        wait.station,
        wait.label,
      )}
    </p>
  );
}

export function track(
  workspace: ProductionWorkspace,
  run: Run,
  batch: Batch,
): React.ReactNode {
  return (
    <TimelineTrack
      key={batch.id}
      run={run}
      batch={batch}
      selection={workspace.props.session.selection}
      time={workspace.props.session.cursor.time}
      onSelect={workspace.select.bind(workspace)}
      onSeek={workspace.inspect.bind(workspace)}
    />
  );
}

export function workerTrack(
  workspace: ProductionWorkspace,
  run: Run,
  resource: Run["resources"][number],
): React.ReactNode {
  return (
    <WorkerTimelineTrack
      key={resource.id}
      run={run}
      resource={resource}
      selection={workspace.props.session.selection}
      time={workspace.props.session.cursor.time}
      onSelect={workspace.select.bind(workspace)}
      onSeek={workspace.inspect.bind(workspace)}
    />
  );
}

export function detailsModeTabs(
  workspace: ProductionWorkspace,
  active: "details" | "author",
): React.ReactNode {
  const text = authorText();
  return (
    <SegmentedControl
      ariaLabel={text.detailsMode}
      value={active}
      options={[
        {
          value: "author",
          label: sharedText().inputs,
          onSelect: workspace.selectPanel.bind(workspace, "author"),
        },
        {
          value: "details",
          label: text.inspect,
          onSelect: workspace.selectPanel.bind(workspace, "details"),
        },
      ]}
    />
  );
}

export function details(
  workspace: ProductionWorkspace,
  run: Run,
): React.ReactNode {
  const context = selectionContext(
    run,
    workspace.props.session.selection,
    workspace.props.session.cursor.time,
  );
  const operation = workspace.selectedOperation();
  const selectedHold =
    operation === null
      ? undefined
      : run.nativeHolds.find(holdForOperation.bind(null, operation.id));
  const selectedWait =
    operation === null
      ? undefined
      : run.unresolvedWaits.find(waitForBatch.bind(null, operation.batchId));
  const operations =
    workspace.props.session.data.kind === "ready"
      ? workspace.props.session.data.plan.operations
      : [];
  const language = portalLanguage();
  const text = AUTHOR_TEXT[language];
  const shared = PRODUCTION_TEXT[language];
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
        <h3>{SIMULATOR_WORDS[language].details}</h3>
      </div>
      {detailsModeTabs(workspace, "details")}
      {operations.length > 0 && (
        <div
          className="production-details-pills"
          role="group"
          aria-label={text.selectTray}
        >
          {operations.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={operation?.id === item.id}
              onClick={workspace.chooseNativeOperation.bind(workspace, item)}
            >
              {run.unit === "tray"
                ? text.trayStep(item.batchId, item.step)
                : `${item.batchId}${item.tray}`}
            </button>
          ))}
        </div>
      )}
      {operation === null && context.batch === null && (
        <p>{text.selectBatch}</p>
      )}
      {operation !== null &&
        materialDetails(workspace, run, operation, selectedHold, selectedWait)}
      {context.task !== null && (
        <dl className="production-details-dl">
          <dt>{text.activeStep}</dt>
          <dd>{describe(context.task)}</dd>
          <dt>{text.window}</dt>
          <dd>
            {elapsedText(context.task.start)} → {elapsedText(context.task.end)}{" "}
            ·{" "}
            {
              shared.taskState[
                taskAt(run, context.task, workspace.props.session.cursor.time)
                  .kind
              ]
            }
          </dd>
        </dl>
      )}
      {context.task?.kind === "native" && (
        <Views.ProductionNativeScene
          cameraView={workspace.props.cameraView}
          task={context.task}
          inspect={workspace.panel.bind(workspace, "details")}
        />
      )}
      {selectedHold !== undefined && hold(workspace, selectedHold)}
    </>
  );
}

function materialDetails(
  workspace: ProductionWorkspace,
  run: Run,
  operation: ProductionWorkcell,
  selectedHold: Run["nativeHolds"][number] | undefined,
  selectedWait: Run["unresolvedWaits"][number] | undefined,
): React.ReactNode {
  const material = productionMaterialAt(
    run,
    operation,
    workspace.props.session.cursor.time,
  );
  const occupant = run.nativeReservations.find(
    activeMaterialReservation.bind(
      null,
      operation.material.materialId,
      workspace.props.session.cursor.time,
    ),
  );
  const ingredients = operation.attempt.input.request.ingredients;
  const text = authorText();
  return (
    <section aria-label={text.handoffSection}>
      <dl className="production-details-dl">
        <dt>{text.material}</dt>
        <dd>
          {run.unit === "tray"
            ? workName(run, operation.batchId)
            : text.batchTray(operation.batchId, operation.tray)}
        </dd>
        <dt>{text.status}</dt>
        <dd>{selectedNativeStatus(selectedHold, selectedWait)}</dd>
        <dt>{sharedText().assignedBaker}</dt>
        <dd>Baker {operation.workerId.slice(6)}</dd>
        <dt>{text.trayLocation}</dt>
        <dd>
          {materialLocation(
            material.location,
            operation.attempt.input.bindings.destination ===
              coldCell(operation.attempt.input.bindings.cell).skills[
                "table-to-oven"
              ].destination
              ? text.ovenShelf
              : text.rackSlot,
          )}
        </dd>
        <dt>{text.handoff}</dt>
        <dd>{materialStatus(material)}</dd>
        <dt>{text.payload}</dt>
        <dd>
          {ingredients.massKg} kg
          {ingredients.forwardMm !== 0 || ingredients.lateralMm !== 0
            ? ` (${ingredients.forwardMm} / ${ingredients.lateralMm} mm)`
            : ""}
        </dd>
        <dt>{text.reservedCell}</dt>
        <dd>
          {occupant === undefined ? text.none : reservedCellNames(occupant)} ·{" "}
          {material.tool}
        </dd>
      </dl>
    </section>
  );
}
