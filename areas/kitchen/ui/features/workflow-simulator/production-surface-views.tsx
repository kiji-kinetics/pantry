import { jobStepLabel } from "../production-run/job-progress";
import { Select } from "@kiji-kinetics/ui/select";
import { EspressoRecipeAuthor } from "../production-run/linea/espresso-recipe-author";
import { FinancierBakeRecipeAuthor } from "../production-run/financier-bake/financier-bake-recipe-author";
import type { FinancierHandoffRecoveryPreset } from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { FinancierBatterRecipeAuthor } from "../production-run/financier-batter/financier-batter-recipe-author";
import { FinancierPackRecipeAuthor } from "../production-run/financier-pack/financier-pack-recipe-author";
import { CafeShiftRecipeAuthor } from "../production-run/cafe-shift/cafe-shift-recipe-author";
import { BakeryShiftAuthor } from "../production-run/bakery-shift-author";
import { ColdCellRouteAuthor } from "../production-run/cold-cell-route-author";
import { SpannerOvenCobotAuthor } from "../production-run/spanner-oven-cobot-author";
import { BlackSesameRecipeAuthor } from "../production-run/black-sesame-recipe-author";
import { BlackSesameCobotRecipeAuthor } from "../production-run/black-sesame/black-sesame-cobot-recipe-author";
import { GingerTeaRecipeAuthor } from "../production-run/ginger-tea-recipe-author";
import { GingerMilkTeaRecipeAuthor } from "../production-run/ginger-milk-tea-recipe-author";
import { GingerTeaCobotRecipeAuthor } from "../production-run/ginger-tea/ginger-tea-cobot-recipe-author";
import { LatteRecipeAuthor } from "../production-run/latte/latte-recipe-author";
import { PourOverRecipeAuthor } from "../production-run/pour-over/pour-over-recipe-author";
import { PastryBenchRecipeAuthor } from "../production-run/pastry-bench/pastry-bench-recipe-author";
import { RECIPE_TASKS, WorkflowCatalog } from "./workflow-catalog";
import {
  batchWorkerFlow,
  compactNativeTrayStatus,
  compactStationWait,
  shortProcessTitle,
  shortStationName,
  stationWaitForStep,
} from "./production-workspace-helpers";
import { SiphonRecipeAuthor } from "../production-run/siphon/siphon-recipe-author";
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
  type Run,
  type Interval,
  type Batch,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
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

const SURFACE_TEXT = defineMessages({
  en: {
    timeline: "Shared resource timeline",
    readOnly: (reasons: string) =>
      `Read-only conversion. ${reasons} Start a new rehearsal from it in Edit trays to run it.`,
    runningMuJoCo: (steps: string) =>
      `Running MuJoCo in this browser${steps}. Each accepted result updates the production run.`,
    runAgain: (message: string) => `${message} Run in browser runs them again.`,
    runIdle:
      "Run in browser executes each native operation when the scheduler dispatches it.",
    browserExecution: "Browser execution",
    stop: "Stop simulation",
    runInBrowser: "Run in browser",
    cafeRehearsals: "Café appliance rehearsals",
    lineaHeading: "Linea Classic S · two groups",
    lineaNote:
      "Rehearse doses, cup handling and recovery with the shared Rust/MuJoCo runner. Physical values remain uncalibrated.",
    openLinea: "Open Linea rehearsal",
    eagleRehearsal: "Eagle One appliance rehearsal",
    eagleHeading: "Eagle One · two groups",
    eagleNote:
      "Rehearse heating, extraction, guided portafilter handling and water-loss recovery. Save locally or to the current workspace.",
    openEagle: "Open Eagle One rehearsal",
    rackHandoff: (batches: string) => `${batches} · rack handoff`,
    robotHandoffs: (batches: string, steps: number) =>
      `${batches} · ${steps} steps · robot handoffs`,
    openFile: "Open recipe, oven route or saved production run",
    openFileHint: "Import a .json definition or recorded run file",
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
      `読み取り専用の変換です。${reasons} 実行するには、「天板を編集」で新しいリハーサルを始めます。`,
    runningMuJoCo: (steps) =>
      `このブラウザーで MuJoCo を実行中${steps}。受け入れた結果ごとに製造の実行を更新します。`,
    runAgain: (message) =>
      `${message} 「ブラウザーで実行」でもう一度実行します。`,
    runIdle:
      "「ブラウザーで実行」は、スケジューラーが割り当てたときに各ネイティブ操作を実行します。",
    browserExecution: "ブラウザーでの実行",
    stop: "シミュレーションを停止",
    runInBrowser: "ブラウザーで実行",
    cafeRehearsals: "カフェ機器のリハーサル",
    lineaHeading: "Linea Classic S · 2グループ",
    lineaNote:
      "共有の Rust/MuJoCo ランナーで、粉量、カップの扱い、復旧をリハーサルします。物理値は未校正です。",
    openLinea: "Linea のリハーサルを開く",
    eagleRehearsal: "Eagle One のリハーサル",
    eagleHeading: "Eagle One · 2グループ",
    eagleNote:
      "加熱、抽出、ガイド付きのポルタフィルター操作、水の損失からの復旧をリハーサルします。この端末か現在のワークスペースに保存します。",
    openEagle: "Eagle One のリハーサルを開く",
    rackHandoff: (batches) => `${batches} · ラックへの引き渡し`,
    robotHandoffs: (batches, steps) =>
      `${batches} · ${steps}ステップ · ロボットへの引き渡し`,
    openFile: "レシピ、オーブンのルート、保存した製造の実行を開く",
    openFileHint: ".json の定義か、記録した実行のファイルを読み込みます",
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

export const productionSurfaceViews = {
  timelineDrawer(this: ProductionWorkspace, data: Ready): React.ReactNode {
    return (
      <section
        className="production-timeline-drawer"
        aria-label={surfaceText().timeline}
      >
        <div className="production-timeline-header">
          <h3>{surfaceText().timeline}</h3>
        </div>
        <div className="production-timeline-tracks">
          {data.run.batches.map(this.track.bind(this, data.run))}
          {data.run.resources.map(this.workerTrack.bind(this, data.run))}
          <NativeTimelineTrack
            run={data.run}
            time={this.props.session.cursor.time}
            selection={this.props.session.selection}
            onSeek={this.inspect.bind(this)}
          />
          {data.run.nativeHolds.map(this.hold.bind(this))}
          {data.run.unresolvedWaits.map(
            this.unresolvedWait.bind(this, data.run),
          )}
        </div>
      </section>
    );
  },

  executing(this: ProductionWorkspace): boolean {
    return (
      this.props.browserJob.kind === "loading" ||
      this.props.browserJob.kind === "running"
    );
  },

  browserExecution(this: ProductionWorkspace, data: Ready): React.ReactNode {
    const next = nextProductionExecution(data.plan, data.run);
    const rerun =
      next.kind === "complete" && canRerunProductionInBrowser(data.plan);
    const canRun = next.kind === "execute" || rerun;
    const executing = this.executing();
    const readOnly = this.props.session.readOnly;
    const text = surfaceText();
    let status: string;
    let idle = false;
    if (readOnly.length > 0) status = text.readOnly(readOnly.join(" "));
    else if (this.props.browserJob.kind === "failed")
      status = this.props.browserJob.message;
    else if (executing)
      status = text.runningMuJoCo(
        jobStepLabel(this.props.browserJob.steps, portalLanguage()),
      );
    else if (this.props.browserNotice !== "") status = this.props.browserNotice;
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
      >
        {executing ? (
          <button
            type="button"
            className="production-primary"
            onClick={this.props.stopSimulation}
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
              this.props.session.reading ||
              this.props.session.pending.kind !== "none" ||
              this.props.session.rehearsalReview !== null ||
              this.props.session.replacement !== null
            }
            onClick={this.runInBrowser.bind(this)}
          >
            {text.runInBrowser}
          </button>
        )}
        <p role="status" data-idle={idle}>
          {status}
        </p>
      </div>
    );
  },

  runInBrowser(this: ProductionWorkspace): void {
    this.props.playback.pause();
    this.props.runInBrowser();
  },

  catalogSectionContent(this: ProductionWorkspace): React.ReactNode {
    const text = surfaceText();
    switch (this.state.catalogSection) {
      case null:
      case "active-production":
      case "rehearsal-production":
        return null;
      case "spanner-oven-cobot":
        return (
          <SpannerOvenCobotAuthor
            settings={this.props.settings}
            procedure={this.props.procedure}
            runInViewer={this.props.runSpanner}
            preparedOven={this.showOven.bind(this)}
          />
        );
      case "siphon":
        return <SiphonRecipeAuthor prepared={this.showSiphon.bind(this)} />;
      case "espresso":
        return <EspressoRecipeAuthor prepared={this.showOven.bind(this)} />;
      case "latte":
        return <LatteRecipeAuthor prepared={this.showLatte.bind(this)} />;
      case "black-sesame":
        return (
          <div className="production-subview-stack">
            <BlackSesameCobotRecipeAuthor
              prepared={this.showBlackSesame.bind(this)}
            />
            <BlackSesameRecipeAuthor prepared={this.showOven.bind(this)} />
          </div>
        );
      case "ginger-tea":
        return (
          <div className="production-subview-stack">
            <GingerTeaCobotRecipeAuthor
              prepared={this.showGingerTea.bind(this)}
            />
            <GingerTeaRecipeAuthor prepared={this.showOven.bind(this)} />
            <GingerMilkTeaRecipeAuthor prepared={this.showOven.bind(this)} />
          </div>
        );
      case "financier-batter":
        return (
          <FinancierBatterRecipeAuthor
            prepared={this.showFinancierBatter.bind(this)}
          />
        );
      case "financier-bake":
        return (
          <FinancierBakeRecipeAuthor
            prepared={this.showFinancierBake.bind(this)}
          />
        );
      case "financier-pack":
        return (
          <FinancierPackRecipeAuthor
            prepared={this.showFinancierPack.bind(this)}
          />
        );
      case "pastry-bench":
        return (
          <PastryBenchRecipeAuthor prepared={this.showPastryBench.bind(this)} />
        );
      case "cafe-shift":
        return (
          <div className="production-subview-stack">
            <BakeryShiftAuthor prepared={this.showOven.bind(this)} />
            <CafeShiftRecipeAuthor prepared={this.showCafeShift.bind(this)} />
            <ColdCellRouteAuthor prepared={this.showOven.bind(this)} />
          </div>
        );
      case "pour-over":
        return <PourOverRecipeAuthor prepared={this.showOven.bind(this)} />;
      case "appliance-rehearsals":
        return (
          <div className="production-subview-stack">
            <section aria-label={text.cafeRehearsals}>
              <h3>{text.lineaHeading}</h3>
              <p>{text.lineaNote}</p>
              <a
                href={
                  this.props.connection.kind === "workspace"
                    ? `/linea-rehearsal.html?organisation=${encodeURIComponent(this.props.connection.organisationId)}`
                    : "/linea-rehearsal.html"
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                {text.openLinea}
              </a>
            </section>
            <section aria-label={text.eagleRehearsal}>
              <h3>{text.eagleHeading}</h3>
              <p>{text.eagleNote}</p>
              <a
                href={
                  this.props.connection.kind === "workspace"
                    ? `/eagle-rehearsal.html?organisation=${encodeURIComponent(this.props.connection.organisationId)}`
                    : "/eagle-rehearsal.html"
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                {text.openEagle}
              </a>
            </section>
          </div>
        );
      case "shared-runs":
        return this.props.connection.kind === "workspace" ? (
          <WorkspaceRunsPanel
            connection={this.props.connection}
            kind="persistent-production"
            source={null}
            proposal={null}
            saveStatus={this.props.persistentSaveStatus}
            saveChanged={this.props.saveChanged}
            open={this.openSharedProduction.bind(this)}
          />
        ) : null;
    }
  },

  catalogMenuList(this: ProductionWorkspace, data: Ready): React.ReactNode {
    const batchSummary = data.run.batches
      .map((batch) => workName(data.run, batch.id))
      .join(" → ");
    const processStepCount = data.run.intervals.filter(
      (interval) => interval.kind === "process",
    ).length;
    const text = surfaceText();
    return (
      <>
        <WorkflowCatalog
          rows={[
            ...(this.props.session.procedure === "rehearsal"
              ? [
                  {
                    id: "rehearsal-production" as const,
                    fact: text.rackHandoff(batchSummary),
                    open: this.openCatalogSection.bind(
                      this,
                      "active-production",
                    ),
                  },
                ]
              : []),
            {
              id: "spanner-oven-cobot",
              open: this.openCatalogSection.bind(this, "spanner-oven-cobot"),
            },
            {
              id: "appliance-rehearsals",
              open: this.openCatalogSection.bind(this, "appliance-rehearsals"),
            },
            ...RECIPE_TASKS.map((id) => ({
              id,
              open: this.openCatalogSection.bind(this, id),
            })),
            ...(this.props.session.procedure !== "rehearsal"
              ? [
                  {
                    id: "active-production" as const,
                    fact: text.robotHandoffs(batchSummary, processStepCount),
                    open: this.openCatalogSection.bind(
                      this,
                      "active-production",
                    ),
                  },
                ]
              : []),
            {
              id: "cafe-shift",
              open: this.openCatalogSection.bind(this, "cafe-shift"),
            },
            ...(this.props.connection.kind === "workspace"
              ? [
                  {
                    id: "shared-runs" as const,
                    open: this.openCatalogSection.bind(this, "shared-runs"),
                  },
                ]
              : []),
          ]}
        />
        {this.state.comparisons.length > 0 && (
          <FactoryComparison
            results={this.state.comparisons}
            current={null}
            capture={this.captureComparison.bind(this)}
            clear={this.clearComparisons.bind(this)}
          />
        )}
        <label className="production-file-picker">
          <span className="production-file-picker-title">{text.openFile}</span>
          <span className="production-file-picker-hint">
            {text.openFileHint}
          </span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={
              this.props.session.openingDefinition ||
              this.props.session.savingDefinition
            }
            onChange={this.openOvenFile.bind(this)}
          />
        </label>
      </>
    );
  },

  content(this: ProductionWorkspace, data: Ready): React.ReactNode {
    const text = surfaceText();
    const shared = PRODUCTION_TEXT[portalLanguage()];
    switch (this.props.session.panel) {
      case "workflow":
      case "timeline": {
        const activeBatch =
          this.state.activeBatchId === null
            ? undefined
            : data.run.batches.find(
                batchWithId.bind(null, this.state.activeBatchId),
              );
        const depth =
          activeBatch !== undefined
            ? 2
            : this.state.catalogSection !== null
              ? 1
              : 0;
        const showActiveProduction =
          this.state.catalogSection === null ||
          this.state.catalogSection === "active-production" ||
          this.state.catalogSection === "rehearsal-production";
        return (
          <div className="production-menu-viewport">
            <div
              className="production-menu-track production-menu-track-3"
              data-depth={depth}
            >
              <div className="production-menu-page" data-active={depth === 0}>
                <div className="production-section-header">
                  <h3>{text.workflow}</h3>
                </div>
                {this.catalogMenuList(data)}
              </div>
              <div className="production-menu-page" data-active={depth === 1}>
                <div className="production-section-header">
                  <button
                    type="button"
                    className="production-menu-back"
                    onClick={this.goBack.bind(this)}
                  >
                    {shared.back}
                  </button>
                </div>
                {showActiveProduction ? (
                  this.hybridBatchChain(data)
                ) : (
                  <div className="production-menu-subview">
                    {this.catalogSectionContent()}
                  </div>
                )}
              </div>
              <div className="production-menu-page" data-active={depth === 2}>
                <div className="production-section-header">
                  <button
                    type="button"
                    className="production-menu-back"
                    onClick={this.goBack.bind(this)}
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
                  this.batchDetail(data.run, activeBatch)}
              </div>
            </div>
          </div>
        );
      }
      case "author":
        return this.props.session.procedure === "rehearsal"
          ? this.rehearsalAuthor(data)
          : this.author(data);
      case "details":
        return this.details(data.run);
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
                onClick={this.goBack.bind(this)}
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
                  value={this.props.session.operationId}
                  disabled={this.props.session.reading}
                  onValueChange={this.operation.bind(this)}
                >
                  <Select.Trigger>
                    <Select.Value placeholder={text.chooseOperation} />
                  </Select.Trigger>
                  <Select.Popup>{operations.map(renderItem)}</Select.Popup>
                </Select.Root>
              </label>
              <div className="production-author-actions">
                <button type="button" onClick={this.request.bind(this)}>
                  {text.exportRequest}
                </button>
                {this.selectedOperation()?.start.kind === "continuation" && (
                  <button type="button" onClick={this.exportHandoff.bind(this)}>
                    {text.exportHandoff}
                  </button>
                )}
                <button type="button" onClick={this.save.bind(this)}>
                  {text.saveRun}
                </button>
              </div>
            </fieldset>
            <fieldset className="production-assignment">
              <legend>{text.importLegend}</legend>
              <label>
                {text.openRun}
                <input
                  ref={this.fileInput}
                  type="file"
                  accept=".json,application/json"
                  disabled={this.props.session.reading}
                  onChange={this.open.bind(this)}
                />
              </label>
              {this.props.session.pending.kind === "run" && (
                <section
                  className="workcell-save-review"
                  aria-label={text.reviewSavedRun}
                >
                  <h4 ref={this.runReviewHeading} tabIndex={-1}>
                    {text.reviewSavedRun}
                  </h4>
                  <p>
                    {this.props.session.pending.review.savedRun?.name ??
                      text.importedRun}
                  </p>
                  {this.props.session.pending.review.savedRun !== null && (
                    <code>{this.props.session.pending.review.savedRun.id}</code>
                  )}
                  <p>
                    {text.replaceSetup(
                      acceptedProductionResults(
                        this.props.session.pending.review.from.plan,
                      ),
                      acceptedProductionResults(
                        this.props.session.pending.review.plan,
                      ),
                    )}
                  </p>
                  <div className="production-author-actions">
                    <button onClick={this.accept.bind(this)}>
                      {text.useSavedRun}
                    </button>
                    <button
                      onClick={this.resolveRunOpen.bind(
                        this,
                        this.props.session.pending.review,
                        "discard",
                      )}
                    >
                      {text.keepRun}
                    </button>
                  </div>
                </section>
              )}
              {this.props.session.pending.kind === "recording" && (
                <section
                  className="workcell-save-review"
                  aria-labelledby="production-recording-review-heading"
                >
                  <h4
                    id="production-recording-review-heading"
                    ref={this.recordingHeading}
                    tabIndex={-1}
                  >
                    {text.reviewResult}
                  </h4>
                  <p>
                    {text.resultMatches(this.props.session.pending.operationId)}
                  </p>
                  <RecordingCandidatePreview
                    recording={this.props.session.pending.recording}
                  />
                  <div className="production-author-actions">
                    <button type="button" onClick={this.accept.bind(this)}>
                      {text.acceptResult}
                    </button>
                    <button
                      type="button"
                      onClick={this.discardRecording.bind(this)}
                    >
                      {text.keepProductionRun}
                    </button>
                  </div>
                </section>
              )}
            </fieldset>
            {this.props.session.procedure === "rehearsal" &&
              this.props.connection.kind === "workspace" && (
                <WorkspaceRunsPanel
                  kind="rehearsal-run"
                  connection={this.props.connection}
                  saveStatus={this.props.saveStatus}
                  proposal={this.props.runSaveProposal}
                  saveChanged={this.props.saveChanged}
                  source={
                    this.props.session.readOnly.length > 0 ? null : data.plan
                  }
                  open={this.props.prepareRunOpen}
                />
              )}
            {this.props.session.procedure === "financier" &&
              this.props.connection.kind === "workspace" && (
                <WorkspaceRunsPanel
                  kind="production"
                  connection={this.props.connection}
                  saveStatus={this.props.saveStatus}
                  proposal={null}
                  saveChanged={this.props.saveChanged}
                  source={data.plan}
                  open={this.props.prepareRunOpen}
                />
              )}
          </>
        );
      }
    }
  },

  hybridBatchChain(this: ProductionWorkspace, data: Ready): React.ReactNode {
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
    } = this.state;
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
                  v === "carrier-slip-recovery" ||
                  v === "cell-2-restage-recovery"
                    ? v
                    : "nominal-handoff";
                this.applyHandoffRecoveryPreset(next);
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
            {this.hybridBatchCard(data, batch, index)}
          </React.Fragment>
        ))}
        {(orphanOperations.length > 0 || orphanPlanned.length > 0) && (
          <div className="production-canvas">
            {orphanOperations.map(this.nativeCanvasNode.bind(this, data))}
            {orphanPlanned.map(this.plannedCanvasNode.bind(this))}
          </div>
        )}
      </div>
    );
  },

  hybridBatchCard(
    this: ProductionWorkspace,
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
        : [taskAt(run, interval, this.props.session.cursor.time).kind],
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
              onClick={this.openBatch.bind(this, batch.id)}
            >
              <span>{text.allSteps(allIntervals.length)}</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </header>

        {displaySteps.length > 0 && (
          <div className="production-hybrid-steps">
            {displaySteps.map((interval, stepIndex) =>
              this.hybridStepChip(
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
            {batchOperations.map(this.nativeCanvasNode.bind(this, data))}
            {batchPlanned.map(this.plannedCanvasNode.bind(this))}
          </div>
        )}
      </section>
    );
  },

  hybridStepChip(
    this: ProductionWorkspace,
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
    const rawState = taskAt(run, interval, this.props.session.cursor.time).kind;
    const stationWait = stationWaitForStep(run, batchId, interval.station);
    const prevStep = stepIndex > 0 ? steps[stepIndex - 1] : undefined;
    const prevState =
      prevStep !== undefined && prevStep.kind !== "wait"
        ? taskAt(run, prevStep, this.props.session.cursor.time).kind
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
          this.props.session.selection.kind === "task" &&
          this.props.session.selection.id === interval.id
        }
        onClick={this.inspect.bind(this, targetInterval)}
      >
        <strong>
          {stepIndex + 1}. {shortTitle}
        </strong>
        <span>{subtitle}</span>
      </button>
    );
  },

  nativeCanvasNode(
    this: ProductionWorkspace,
    data: Ready,
    operation: ProductionWorkcell,
  ): React.ReactNode {
    const point = this.props.session.presentation[operation.id];
    if (point === undefined) return null;
    const status = nativeOperationStatus(
      data,
      operation,
      this.props.session.cursor.time,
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
      this.props.session.procedure === "rehearsal"
        ? cardTitle(this.props.session.procedure, operation)
        : `5${String.fromCharCode(96 + operation.tray)}. ${surfaceText().robotTray(operation.tray)}`;
    const visibleStatus = compactNativeTrayStatus(status);
    return (
      <button
        key={operation.id}
        type="button"
        className="production-canvas-node"
        data-tray-state={trayState}
        style={{ left: point.x, top: point.y }}
        onClick={this.chooseNativeOperation.bind(this, operation)}
        onKeyDown={this.moveNode.bind(this, operation.id)}
        aria-label={surfaceText().nodeLabel(
          cardTitle(this.props.session.procedure, operation),
          nativeStatusLabel(status),
        )}
      >
        <strong>{visibleTitle}</strong>
        <span>{visibleStatus} ›</span>
      </button>
    );
  },

  plannedCanvasNode(
    this: ProductionWorkspace,
    operation: PlannedProductionWorkcell,
  ): React.ReactNode {
    const point = this.props.session.presentation[operation.id];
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
        onKeyDown={this.moveNode.bind(this, operation.id)}
        aria-label={text.plannedLabel(title, operation.predecessorId)}
      >
        <strong>{title}</strong>
        <span>{text.after(operation.predecessorId)} ›</span>
      </button>
    );
  },
};
