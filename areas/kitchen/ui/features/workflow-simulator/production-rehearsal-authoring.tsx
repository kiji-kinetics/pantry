import { productionBusy } from "./production-activity";
import {
  layoutReview,
  NO_REVIEW,
  rehearsalReview,
  reviewBlocks,
} from "./production-review";
import { runJobActive } from "../production-run/run-job";
import { Select } from "@kiji-kinetics/ui/select";
import {
  HUMAN_CELL_TRANSFER,
  supportsHumanCellTransfer,
} from "@kiji-kinetics/production-simulation/recipes/bakery/human-cell-transfer";
import { prepareRehearsalReview } from "./rehearsal-edits";
import type { BakeryRehearsalChange } from "@kiji-kinetics/bakery-model/bakery-surface";
import React from "react";
import { parseIngredientLoad } from "@kiji-kinetics/bakery-model/bakery-physics";
import type {
  PlannedProductionWorkcell,
  ProductionWorkcells,
  ProductionWorkcell,
  RehearsalEdit,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import { prepareRehearsalEdit, trayChainEdit } from "./rehearsal-edits";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import type { ProductionReady as Ready } from "./production-session";
import {
  handlingChoice,
  outageChoice,
  wholeSeconds,
} from "./production-fault-inputs";
import {
  layoutTray,
  rehearsalSessionPatch,
  selectedTray,
  stepDisplayName,
} from "./scheduled-rehearsal";
import { parseCellId } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-instances";
import { RackLayoutEditor } from "./rack-layout-editor";
import {
  productionChoices,
  renderItem,
  workerChoices,
  type SelectChoice,
} from "./production-workspace-choices";
import {
  evaluateRackLayout,
  prepareRackLayout,
  rackPlacementFit,
  type RackLayoutProposal,
  type RackLayoutReview,
} from "./rack-layout";
import {
  REHEARSAL_PRESETS,
  presetName,
  rehearsalPreset,
  rehearsalSettings,
  type RehearsalPreset,
} from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import {
  NO_FAULTS,
  OUTAGE_WORKCELL_RESOURCES,
  handlingTaskId,
  outageResourceName,
  type OutageResource,
  type RunFaults,
} from "@kiji-kinetics/production-simulation/recipes/bakery/run-faults";
import {
  compareRuns,
  duration,
  summarizeRun,
} from "@kiji-kinetics/production-simulation/simulator/run-comparison";
import type { ProductionWorkspace } from "./production-workspace";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";
import {
  browserRoot,
  byStep,
  byTrayStep,
  cellRobotLabel,
  hasPresetValue,
  hasResult,
  isHumanTransferStep,
  isRoot,
  message,
  otherId,
  otherTray,
  readPresetExample,
  reason,
  resourceChoice,
  runEnd,
  sameTray,
} from "./production-workspace-queries";

const REHEARSAL_TEXT = defineMessages({
  en: {
    ingredients: (tray: string) => `Tray ${tray} ingredients`,
    ingredientLoad: "Ingredient load",
    massNote:
      "Mass excludes the tray and tool. Positive forward is away from the wrist; positive lateral follows the staging Y axis.",
    loadNote:
      "Applying a changed load clears this tray’s results and continuation states. Run the tray again to check the new load.",
    applyIngredients: (tray: string) => `Apply ingredients to tray ${tray}`,
    wholeSeconds: "Enter a whole number of seconds.",
    changeReview: "Review rehearsal change",
    afterApplying: (notice: string) => `After applying: ${notice}`,
    resultCounts: (current: number, proposed: number) =>
      `Current run: ${current} accepted results. Proposed run: ${proposed} accepted results.`,
    applyNote:
      "Apply replaces the affected trays or results in this open run. Saved runs are kept.",
    applyChange: "Apply rehearsal change",
    discardChange: "Discard rehearsal change",
    trays: "Rehearsal trays",
    assignments: "Workcell robot assignments",
    cellRobots: (cell1: string, cell2: string) =>
      `Robot cell 1: ${cell1}. Robot cell 2: ${cell2}. Each cell keeps the same arm throughout this run.`,
    trayFlow:
      "Each tray is staged into its assigned Robot cell, runs its skills, then is cleared. A tray's prerequisites must finish before it takes the cell. Changing cell clears that tray’s results after operator review.",
    readOnly: "Read-only conversion",
    convertedRun:
      "This run was converted from an earlier format and is read-only.",
    startNew: "Start a new rehearsal from this run",
    racking: "Racking",
    addChain: "Add browser tray chain",
    stale: "The layout proposal is blocked or stale. Review it again.",
    outageRemoved: "Outage removed.",
    outageApplied: (resource: string) =>
      `${resource} outage applied. Accepted results are kept.`,
    outageWindow: "Outage window changed. Accepted results are kept.",
    failureRemoved: "Injected failure removed.",
    failureInjected: "Failure injected.",
    failureTime: "Failure time changed.",
    recoveryRemoved: "Recovery removed; failures keep their holds.",
    recoveryAssumed: "Recovery assumed for that task if it fails.",
    recoveryDuration: "Recovery duration changed.",
    phase: {
      transfer: "human transfer",
      stage: "staging",
      clear: "clearance",
    },
    trayPhase: (tray: string, phase: string) => `Tray ${tray} ${phase}`,
    trayStep: (tray: string, step: number, skill: string) =>
      `Tray ${tray} step ${step} · ${skill}`,
    faults: "Faults and recovery",
    faultsNote:
      "Assumptions to compare against a pinned baseline. An outage postpones new work that needs its resource; running work continues. A failed staging or clearance holds its baker and the cell. A recovery releases them after its duration; the failed tray and work waiting for it stay blocked. Native failures come from recordings, such as injected-slip racking.",
    unavailableResource: "Unavailable resource",
    unavailableFrom: "Unavailable from (s)",
    availableAgain: "Available again (s)",
    injectedFailure: "Injected failure",
    failAfter: "Fail after (s into the task)",
    assumedRecovery: "Assumed recovery",
    recoverySeconds: "Recovery duration (s)",
    faultsCleared: "Faults cleared.",
    clearFaults: "Clear faults",
    baseline: "Baseline comparison",
    baselineHeading: "Compare with a pinned baseline",
    baselineNote:
      "Pin the current run, change the workflow or its faults, then compare. The baseline stays fixed until you replace it.",
    pin: "Pin current run as baseline",
    clearBaseline: "Clear baseline",
    measure: "Measure",
    baselineColumn: "Baseline",
    current: "Current",
    runEnd: "Run end",
    completedTasks: "Completed tasks",
    unfinished: { tray: "Unfinished trays", batch: "Unfinished batches" },
    failedTasks: "Failed tasks",
    totalWaiting: "Total waiting",
    waitingNote: {
      tray: "Total waiting sums every tray's waits, so parallel waits overlap.",
      batch:
        "Total waiting sums every batch's waits, so parallel waits overlap.",
    },
    trayChain: (tray: string, chain: string) => `Tray ${tray} · ${chain}`,
    baker: "Baker",
    coldCell: "Cold cell (assumed independent layout)",
    addTransfer: (tray: string) =>
      `Add human transfer to cell 2 for tray ${tray}`,
    transferNote: (pickup: number, carry: number, placement: number) =>
      `Assumed human transfer: cell 1 rack → one-slot buffer → cell 2 source. Pickup ${pickup}s, carry ${carry}s, placement ${placement}s. Placement uses cell 2’s native source pose. Cells use independent model frames; the bakery layout is unmeasured.`,
    prerequisites: (count: number) =>
      `Prerequisites (${count}) · must finish before staging`,
    clearResults: (tray: string) => `Clear tray ${tray} results`,
    removeTray: (tray: string) => `Remove tray ${tray}`,
    earliestStaging: "Earliest staging (s)",
    stepStart: (step: number, skill: string) =>
      `Step ${step} · ${skill} earliest start (s)`,
    prerequisite: (tray: string, step: number, skill: string) =>
      `Tray ${tray} · step ${step} (${skill})`,
  },
  ja: {
    ingredients: (tray) => `天板${tray}の材料`,
    ingredientLoad: "材料の積載",
    massNote:
      "質量に天板と道具は含みません。前後の正は手首から離れる向き、左右の正は準備台の Y 軸の向きです。",
    loadNote:
      "積載を変えて適用すると、この天板の結果と再開の状態を消去します。新しい積載を確かめるには、天板をもう一度実行します。",
    applyIngredients: (tray) => `材料を天板${tray}に適用`,
    wholeSeconds: "秒数を整数で入力してください。",
    changeReview: "リハーサルの変更を確認",
    afterApplying: (notice) => `適用後: ${notice}`,
    resultCounts: (current, proposed) =>
      `現在の実行: 受け入れた結果${current}件。提案の実行: 受け入れた結果${proposed}件。`,
    applyNote:
      "適用すると、開いている実行の対象の天板か結果を置き換えます。保存した実行は残ります。",
    applyChange: "リハーサルの変更を適用",
    discardChange: "リハーサルの変更を破棄",
    trays: "リハーサルの天板",
    assignments: "ワークセルのロボットの割り当て",
    cellRobots: (cell1, cell2) =>
      `ロボットセル1: ${cell1}。ロボットセル2: ${cell2}。この実行のあいだ、各セルは同じアームを使います。`,
    trayFlow:
      "各天板は割り当てたロボットセルに準備され、スキルを実行してから片付けられます。天板がセルに入る前に、その前提作業が終わる必要があります。セルを変えると、作業者の確認のあとでその天板の結果を消去します。",
    readOnly: "読み取り専用の変換",
    convertedRun: "この実行は以前の形式から変換したもので、読み取り専用です。",
    startNew: "この実行から新しいリハーサルを始める",
    racking: "ラックへの移動",
    addChain: "ブラウザーの天板の連鎖を追加",
    stale:
      "レイアウトの提案は止まっているか古くなっています。もう一度確認してください。",
    outageRemoved: "停止を取り消しました。",
    outageApplied: (resource) =>
      `${resource}の停止を適用しました。受け入れた結果は残ります。`,
    outageWindow: "停止の時間帯を変えました。受け入れた結果は残ります。",
    failureRemoved: "注入した失敗を取り消しました。",
    failureInjected: "失敗を注入しました。",
    failureTime: "失敗の時刻を変えました。",
    recoveryRemoved: "復旧を取り消しました。失敗は保留のままです。",
    recoveryAssumed: "その作業が失敗した場合の復旧を想定しました。",
    recoveryDuration: "復旧の時間を変えました。",
    phase: {
      transfer: "人による搬送",
      stage: "準備",
      clear: "片付け",
    },
    trayPhase: (tray, phase) => `天板${tray}の${phase}`,
    trayStep: (tray, step, skill) => `天板${tray} ステップ${step} · ${skill}`,
    faults: "失敗と復旧",
    faultsNote:
      "固定した基準と比べるための想定です。停止は、その資源が必要な新しい作業を遅らせます。実行中の作業は続きます。準備か片付けが失敗すると、その作業者とセルを保留します。復旧はその時間のあとで保留を解きます。失敗した天板とそれを待つ作業は止まったままです。ネイティブの失敗は、すべりを注入したラック移動などの記録から来ます。",
    unavailableResource: "使えない資源",
    unavailableFrom: "使えない開始 (s)",
    availableAgain: "使える再開 (s)",
    injectedFailure: "注入する失敗",
    failAfter: "失敗するまで (作業開始からの s)",
    assumedRecovery: "想定する復旧",
    recoverySeconds: "復旧の時間 (s)",
    faultsCleared: "失敗の想定を消去しました。",
    clearFaults: "失敗の想定を消去",
    baseline: "基準との比較",
    baselineHeading: "固定した基準と比べる",
    baselineNote:
      "現在の実行を固定し、ワークフローか失敗の想定を変えてから比べます。基準は置き換えるまで変わりません。",
    pin: "現在の実行を基準に固定",
    clearBaseline: "基準を消去",
    measure: "項目",
    baselineColumn: "基準",
    current: "現在",
    runEnd: "実行の終了",
    completedTasks: "完了した作業",
    unfinished: { tray: "未完了の天板", batch: "未完了のバッチ" },
    failedTasks: "失敗した作業",
    totalWaiting: "待ちの合計",
    waitingNote: {
      tray: "待ちの合計は各天板の待ちを足したものなので、同時の待ちは重なります。",
      batch:
        "待ちの合計は各バッチの待ちを足したものなので、同時の待ちは重なります。",
    },
    trayChain: (tray, chain) => `天板${tray} · ${chain}`,
    baker: "作業者",
    coldCell: "冷却セル (独立したレイアウトを想定)",
    addTransfer: (tray) => `天板${tray}にセル2への人による搬送を追加`,
    transferNote: (pickup, carry, placement) =>
      `人による搬送を想定: セル1のラック → 1段のバッファー → セル2の元の台。取り出し${pickup}秒、運搬${carry}秒、配置${placement}秒。配置にはセル2のネイティブの元の姿勢を使います。各セルは独立したモデル座標を使い、ベーカリーのレイアウトは測っていません。`,
    prerequisites: (count) =>
      `前提作業 (${count}) · 準備の前に終える必要があります`,
    clearResults: (tray) => `天板${tray}の結果を消去`,
    removeTray: (tray) => `天板${tray}を削除`,
    earliestStaging: "準備の最早時刻 (s)",
    stepStart: (step, skill) => `ステップ${step} · ${skill}の最早開始 (s)`,
    prerequisite: (tray, step, skill) =>
      `天板${tray} · ステップ${step} (${skill})`,
  },
});

function rehearsalText(): (typeof REHEARSAL_TEXT)["en"] {
  return REHEARSAL_TEXT[portalLanguage()];
}

// The layout review replaces no other review: a candidate, a saved run or a
// change waits for its own decision first.
function openLayoutReview(
  workspace: ProductionWorkspace,
  operationId: string,
  review: RackLayoutReview,
): void {
  if (reviewBlocks(workspace.props.session)) return;
  workspace.update({ review: { kind: "layout", operationId, review } });
}

export const productionRehearsalAuthoring = {
  // The multi-tray rehearsal starts from two recorded trays on the production
  // scheduler: a cold oven cycle and a table-to-rack transfer. The single-skill
  // examples are presets of one tray.
  async prepareRehearsal(
    this: ProductionWorkspace,
    preset: RehearsalPreset = "two-trays",
  ): Promise<void> {
    const token = this.begin("preparing");
    try {
      const result = await rehearsalPreset(
        preset,
        rehearsalSettings(this.props.settings),
        readPresetExample,
      );
      if (result.kind === "rejected") throw new Error(result.message);
      this.applyRehearsal(
        token,
        result.plan,
        preset === "two-trays"
          ? PRODUCTION_TEXT[portalLanguage()].rehearsalPrepared
          : PRODUCTION_TEXT[portalLanguage()].presetOpened(presetName(preset)),
      );
    } catch (error) {
      this.settlePatch(
        token,
        this.props.session.data.kind === "ready"
          ? { notice: message(error) }
          : { data: { kind: "failed" }, notice: message(error) },
      );
    }
  },

  choosePreset(this: ProductionWorkspace, value: string | null): void {
    const preset = REHEARSAL_PRESETS.find(hasPresetValue.bind(null, value));
    if (preset !== undefined) this.setState({ preset: preset.id });
  },

  startPreset(this: ProductionWorkspace): void {
    void this.reviewRehearsalChange({
      kind: "replace_preset",
      preset: this.state.preset,
    });
  },

  /** Ends the activity of `token` with the rehearsal of `plan`. */
  applyRehearsal(
    this: ProductionWorkspace,
    token: string,
    plan: ProductionWorkcells,
    notice: string,
    keepView = false,
    readOnly: readonly string[] = [],
  ): void {
    if (this.holds(token)) this.props.playback.pause();
    this.settlePatch(
      token,
      rehearsalSessionPatch(
        this.props.session,
        plan,
        notice,
        keepView,
        this.props.layout,
        readOnly,
      ),
    );
  },

  // Chat prepares the same edits; the workspace commits them.
  async editRehearsal(
    this: ProductionWorkspace,
    edit: RehearsalEdit,
    notice?: string,
  ): Promise<void> {
    if (this.props.session.data.kind !== "ready") return;
    const plan = this.props.session.data.plan;
    const token = this.begin("preparing");
    try {
      const result = await prepareRehearsalEdit(plan, edit, notice);
      if (result.kind === "rejected")
        this.settlePatch(token, { notice: result.message });
      else this.settle(token, { kind: "rehearsalEdited", edit: result.edit });
    } catch (error) {
      this.settlePatch(token, { notice: message(error) });
    }
  },

  async addRehearsalChain(this: ProductionWorkspace): Promise<void> {
    try {
      await this.editRehearsal(await trayChainEdit(this.state.rackCase));
    } catch (error) {
      if (this.mounted) this.update({ notice: message(error) });
    }
  },

  rackCase(this: ProductionWorkspace, value: string | null): void {
    if (value === "nominal" || value === "slip")
      this.setState({ rackCase: value });
  },

  rehearsalIngredients(
    this: ProductionWorkspace,
    batchId: string,
    event: React.FormEvent<HTMLFormElement>,
  ): void {
    event.preventDefault();
    if (this.locked()) return;
    const form = new FormData(event.currentTarget);
    try {
      const ingredients = parseIngredientLoad({
        massKg: Number(form.get("massKg")),
        forwardMm: Number(form.get("forwardMm")),
        lateralMm: Number(form.get("lateralMm")),
      });
      void this.editRehearsal({ kind: "ingredients", batchId, ingredients });
    } catch (error) {
      this.update({ notice: message(error) });
    }
  },

  ingredientEditor(
    this: ProductionWorkspace,
    root: ProductionWorkcell,
  ): React.ReactNode {
    if (!browserRoot(root)) return null;
    const load = root.attempt.input.request.ingredients;
    const text = rehearsalText();
    const shared = PRODUCTION_TEXT[portalLanguage()];
    return (
      <form
        key={`${root.attempt.input.request.attemptId}:${load.massKg}:${load.forwardMm}:${load.lateralMm}`}
        aria-label={text.ingredients(root.batchId)}
        onSubmit={this.rehearsalIngredients.bind(this, root.batchId)}
      >
        <fieldset disabled={this.locked()}>
          <legend>{text.ingredientLoad}</legend>
          <label>
            {shared.ingredientMass}
            <input
              name="massKg"
              type="number"
              min="0"
              max="4"
              step="any"
              required
              defaultValue={load.massKg}
            />
          </label>
          <label>
            {shared.forwardOffset}
            <input
              name="forwardMm"
              type="number"
              min="-100"
              max="100"
              step="1"
              required
              defaultValue={load.forwardMm}
            />
          </label>
          <label>
            {shared.lateralOffset}
            <input
              name="lateralMm"
              type="number"
              min="-60"
              max="60"
              step="1"
              required
              defaultValue={load.lateralMm}
            />
          </label>
          <p>{text.massNote}</p>
          <p>{text.loadNote}</p>
          <button type="submit">{text.applyIngredients(root.batchId)}</button>
        </fieldset>
      </form>
    );
  },

  rehearsalWorker(
    this: ProductionWorkspace,
    batchId: string,
    value: string | null,
  ): void {
    if (value === null) return;
    void this.editRehearsal({
      kind: "worker",
      batchId,
      workerId: `human-${Number(value)}`,
    });
  },

  rehearsalCell(
    this: ProductionWorkspace,
    batchId: string,
    value: string | null,
  ): void {
    if (value === null) return;
    const cellId = parseCellId(value);
    if (cellId !== null)
      void this.reviewRehearsalChange({
        kind: "set_cell",
        batchId,
        cellId,
      });
  },

  rehearsalStart(
    this: ProductionWorkspace,
    operation: ProductionWorkcell | PlannedProductionWorkcell,
    event: React.FocusEvent<HTMLInputElement>,
  ): void {
    const value = Number(event.currentTarget.value);
    if (value === operation.earliestStartSeconds) return;
    if (!Number.isInteger(value) || value < 0) {
      this.update({ notice: rehearsalText().wholeSeconds });
      return;
    }
    void this.editRehearsal({
      kind: "start",
      operationId: operation.id,
      earliestStartSeconds: value,
    });
  },

  rehearsalPrerequisite(
    this: ProductionWorkspace,
    tray: ProductionWorkcell,
    id: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const dependsOn = event.currentTarget.checked
      ? [...tray.dependsOn, id]
      : tray.dependsOn.filter(otherId.bind(null, id));
    void this.editRehearsal({
      kind: "prerequisites",
      batchId: tray.batchId,
      dependsOn,
    });
  },

  resetRehearsalTray(this: ProductionWorkspace, batchId: string): void {
    void this.reviewRehearsalChange({ kind: "clear_results", batchId });
  },

  removeRehearsalTray(this: ProductionWorkspace, batchId: string): void {
    void this.reviewRehearsalChange({ kind: "remove_tray", batchId });
  },

  async reviewRehearsalChange(
    this: ProductionWorkspace,
    change: BakeryRehearsalChange,
  ): Promise<void> {
    const data = this.props.session.data;
    if (data.kind !== "ready" || this.locked()) return;
    const token = this.begin("preparing");
    try {
      const result = await prepareRehearsalReview(data.plan, change);
      if (result.kind === "rejected")
        this.settlePatch(token, { notice: result.message });
      else
        this.settle(token, {
          kind: "rehearsalReviewPrepared",
          review: result.review,
        });
    } catch (error) {
      this.settlePatch(token, { notice: message(error) });
    }
  },

  resolveRehearsalReview(
    this: ProductionWorkspace,
    decision: "apply" | "discard",
  ): void {
    const review = rehearsalReview(this.props.session);
    if (review !== null)
      this.props.authored({
        kind: "rehearsalReviewResolved",
        review,
        decision,
      });
  },

  rehearsalChangeReview(this: ProductionWorkspace): React.ReactNode {
    const review = rehearsalReview(this.props.session);
    if (review === null) return null;
    const text = rehearsalText();
    return (
      <section className="workcell-save-review" aria-label={text.changeReview}>
        <h4>{text.changeReview}</h4>
        <p>{text.afterApplying(review.edit.notice)}</p>
        <p>
          {text.resultCounts(
            review.summary.currentResults,
            review.summary.proposedResults,
          )}
        </p>
        <p>{text.applyNote}</p>
        <button
          type="button"
          onClick={this.resolveRehearsalReview.bind(this, "apply")}
        >
          {text.applyChange}
        </button>
        <button
          type="button"
          onClick={this.resolveRehearsalReview.bind(this, "discard")}
        >
          {text.discardChange}
        </button>
      </section>
    );
  },

  locked(this: ProductionWorkspace): boolean {
    return (
      productionBusy(this.props.session) ||
      this.props.session.readOnly.length > 0 ||
      rehearsalReview(this.props.session) !== null ||
      runJobActive(this.props.browserJob)
    );
  },

  rehearsalAuthor(this: ProductionWorkspace, data: Ready): React.ReactNode {
    const roots = data.plan.operations.filter(isRoot);
    const steps = [...data.plan.operations, ...data.plan.planned];
    const workers = workerChoices(data.plan.settings.workerCount);
    const text = rehearsalText();
    const shared = PRODUCTION_TEXT[portalLanguage()];
    const choices = productionChoices();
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
          <h3>{text.trays}</h3>
        </div>
        {this.detailsModeTabs("author")}
        <p aria-label={text.assignments}>
          {text.cellRobots(
            cellRobotLabel(data.plan.cellRobots["cold-cell-1"]),
            cellRobotLabel(data.plan.cellRobots["cold-cell-2"]),
          )}
        </p>
        <p>{text.trayFlow}</p>
        {this.props.session.readOnly.length > 0 && (
          <section className="workcell-save-review" aria-label={text.readOnly}>
            <p>{text.convertedRun}</p>
            <ul>{this.props.session.readOnly.map(reason)}</ul>
            <button type="button" onClick={this.startFromConversion.bind(this)}>
              {text.startNew}
            </button>
          </section>
        )}
        <div className="production-rehearsal-preset">
          <label>
            {shared.startFrom}
            <Select.Root
              items={choices.presets}
              value={this.state.preset}
              onValueChange={this.choosePreset.bind(this)}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{choices.presets.map(renderItem)}</Select.Popup>
            </Select.Root>
          </label>
          <button
            type="button"
            disabled={this.locked()}
            onClick={this.startPreset.bind(this)}
          >
            {shared.replaceWithPreset}
          </button>
        </div>
        {this.rehearsalChangeReview()}
        <div className="production-rehearsal-add">
          <label>
            {text.racking}
            <Select.Root
              items={choices.rackCases}
              value={this.state.rackCase}
              onValueChange={this.rackCase.bind(this)}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{choices.rackCases.map(renderItem)}</Select.Popup>
            </Select.Root>
          </label>
          <button
            type="button"
            disabled={this.locked()}
            onClick={this.addRehearsalChain.bind(this)}
          >
            {text.addChain}
          </button>
        </div>
        {roots.map(this.rehearsalTray.bind(this, steps, workers, roots.length))}
        {this.trayLayout(data)}
        {this.rehearsalFaults(data, roots, steps)}
        {this.baselineComparison(data)}
      </>
    );
  },

  // A rack translation moves one table-to-rack tray's first request.
  trayLayout(this: ProductionWorkspace, data: Ready): React.ReactNode {
    const tray = layoutTray(data.plan, selectedTray(this.props.session));
    // A rack layout review waits while another review is open.
    if (tray === null || this.locked() || reviewBlocks(this.props.session))
      return null;
    const layout = layoutReview(this.props.session);
    return (
      <RackLayoutEditor
        attempt={tray.attempt}
        review={
          layout?.operationId === tray.id ? layout.review : { kind: "none" }
        }
        actions={{
          previewRackLayout: this.previewTrayLayout.bind(this, tray),
          prepareRackLayout: this.prepareTrayLayout.bind(this, tray),
          discardRackLayout: this.discardTrayLayout.bind(this),
          applyRackLayout: this.applyTrayLayout.bind(this, tray),
        }}
        tray={PRODUCTION_TEXT[portalLanguage()].tray(tray.batchId)}
      />
    );
  },

  previewTrayLayout(
    this: ProductionWorkspace,
    tray: ProductionWorkcell,
    xMm: number,
    yMm: number,
  ): void {
    openLayoutReview(
      this,
      tray.id,
      evaluateRackLayout(tray.attempt, 0, xMm, yMm),
    );
  },

  async prepareTrayLayout(
    this: ProductionWorkspace,
    tray: ProductionWorkcell,
    xMm: number,
    yMm: number,
  ): Promise<void> {
    const draft = evaluateRackLayout(tray.attempt, 0, xMm, yMm);
    if (draft.kind === "invalid") {
      openLayoutReview(this, tray.id, draft);
      return;
    }
    try {
      const proposal = await prepareRackLayout(draft);
      const data = this.props.session.data;
      if (
        !this.mounted ||
        data.kind !== "ready" ||
        !data.plan.operations.includes(tray)
      )
        return;
      openLayoutReview(this, tray.id, { kind: "prepared", proposal });
    } catch (error) {
      if (this.mounted) this.update({ notice: message(error) });
    }
  },

  discardTrayLayout(this: ProductionWorkspace): void {
    if (this.props.session.review.kind === "layout")
      this.update({ review: NO_REVIEW });
  },

  applyTrayLayout(
    this: ProductionWorkspace,
    tray: ProductionWorkcell,
    proposal: RackLayoutProposal,
  ): void {
    if (
      proposal.kind === "blocked" ||
      proposal.previous !== tray.attempt ||
      rackPlacementFit(proposal.layout).kind === "blocked"
    ) {
      this.update({
        notice: rehearsalText().stale,
      });
      return;
    }
    void this.editRehearsal({
      kind: "layout",
      batchId: tray.batchId,
      input: proposal.input,
    });
  },

  editFaults(
    this: ProductionWorkspace,
    faults: RunFaults,
    notice: string,
  ): void {
    void this.editRehearsal({ kind: "faults", faults }, notice);
  },

  outageResource(
    this: ProductionWorkspace,
    faults: RunFaults,
    value: string | null,
  ): void {
    if (value === null) return;
    const resource = outageChoice(value);
    this.editFaults(
      {
        ...faults,
        outage:
          resource === null
            ? null
            : {
                resource,
                start: faults.outage?.start ?? 0,
                end: faults.outage?.end ?? 300,
              },
      },
      resource === null
        ? rehearsalText().outageRemoved
        : rehearsalText().outageApplied(outageResourceName(resource)),
    );
  },

  outageTime(
    this: ProductionWorkspace,
    faults: RunFaults,
    edge: "start" | "end",
    event: React.FocusEvent<HTMLInputElement>,
  ): void {
    const outage = faults.outage;
    const value = wholeSeconds(event.currentTarget.value);
    if (outage === null || value === outage[edge]) return;
    if (value === null) {
      this.update({ notice: rehearsalText().wholeSeconds });
      return;
    }
    this.editFaults(
      { ...faults, outage: { ...outage, [edge]: value } },
      rehearsalText().outageWindow,
    );
  },

  failureTask(
    this: ProductionWorkspace,
    faults: RunFaults,
    value: string | null,
  ): void {
    if (value === null) return;
    const bakeryTaskId = handlingChoice(value);
    this.editFaults(
      {
        ...faults,
        failure:
          bakeryTaskId === null
            ? null
            : {
                bakeryTaskId,
                afterSeconds: faults.failure?.afterSeconds ?? 10,
              },
      },
      bakeryTaskId === null
        ? rehearsalText().failureRemoved
        : rehearsalText().failureInjected,
    );
  },

  failureAfter(
    this: ProductionWorkspace,
    faults: RunFaults,
    event: React.FocusEvent<HTMLInputElement>,
  ): void {
    const failure = faults.failure;
    const value = wholeSeconds(event.currentTarget.value);
    if (failure === null || value === failure.afterSeconds) return;
    if (value === null) {
      this.update({ notice: rehearsalText().wholeSeconds });
      return;
    }
    this.editFaults(
      { ...faults, failure: { ...failure, afterSeconds: value } },
      rehearsalText().failureTime,
    );
  },

  recoveryTask(
    this: ProductionWorkspace,
    faults: RunFaults,
    bakeryTaskId: string | null,
  ): void {
    if (bakeryTaskId === null) return;
    this.editFaults(
      {
        ...faults,
        recovery:
          bakeryTaskId === ""
            ? null
            : { bakeryTaskId, seconds: faults.recovery?.seconds ?? 120 },
      },
      bakeryTaskId === ""
        ? rehearsalText().recoveryRemoved
        : rehearsalText().recoveryAssumed,
    );
  },

  recoverySeconds(
    this: ProductionWorkspace,
    faults: RunFaults,
    event: React.FocusEvent<HTMLInputElement>,
  ): void {
    const recovery = faults.recovery;
    const value = wholeSeconds(event.currentTarget.value);
    if (recovery === null || value === recovery.seconds) return;
    if (value === null) {
      this.update({ notice: rehearsalText().wholeSeconds });
      return;
    }
    this.editFaults(
      { ...faults, recovery: { ...recovery, seconds: value } },
      rehearsalText().recoveryDuration,
    );
  },

  rehearsalFaults(
    this: ProductionWorkspace,
    data: Ready,
    roots: readonly ProductionWorkcell[],
    steps: readonly (ProductionWorkcell | PlannedProductionWorkcell)[],
  ): React.ReactNode {
    const faults = data.plan.faults;
    const resources: OutageResource[] = [];
    for (let worker = 1; worker <= data.plan.settings.workerCount; worker++)
      resources.push(`human-${worker}`);
    resources.push(...OUTAGE_WORKCELL_RESOURCES);
    const choices = productionChoices();
    const text = rehearsalText();
    const outages = [choices.noOutage, ...resources.map(resourceChoice)];
    const handling: SelectChoice[] = [choices.noFailure];
    const recoverable: SelectChoice[] = [choices.keepHolds];
    for (const root of roots) {
      const phases: ("stage" | "clear" | "transfer")[] = ["stage", "clear"];
      if (steps.some(isHumanTransferStep.bind(null, root.batchId)))
        phases.push("transfer");
      for (const phase of phases) {
        const id = handlingTaskId(root.batchId, root.tray, phase);
        const label = text.trayPhase(root.batchId, text.phase[phase]);
        handling.push({ value: id, label });
        recoverable.push({ value: id, label });
      }
      for (const step of steps.filter(sameTray.bind(null, root)).sort(byStep))
        recoverable.push({
          value: step.id,
          label: text.trayStep(step.batchId, step.step, stepDisplayName(step)),
        });
    }
    return (
      <fieldset className="production-assignment production-faults">
        <legend>{text.faults}</legend>
        <p>{text.faultsNote}</p>
        <label>
          {text.unavailableResource}
          <Select.Root
            items={outages}
            value={faults.outage?.resource ?? ""}
            disabled={this.locked()}
            onValueChange={this.outageResource.bind(this, faults)}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{outages.map(renderItem)}</Select.Popup>
          </Select.Root>
        </label>
        {faults.outage !== null && (
          <>
            <label key={`start-${faults.outage.start}`}>
              {text.unavailableFrom}
              <input
                type="number"
                min="0"
                step="1"
                defaultValue={faults.outage.start}
                disabled={this.locked()}
                onBlur={this.outageTime.bind(this, faults, "start")}
              />
            </label>
            <label key={`end-${faults.outage.end}`}>
              {text.availableAgain}
              <input
                type="number"
                min="1"
                step="1"
                defaultValue={faults.outage.end}
                disabled={this.locked()}
                onBlur={this.outageTime.bind(this, faults, "end")}
              />
            </label>
          </>
        )}
        <label>
          {text.injectedFailure}
          <Select.Root
            items={handling}
            value={faults.failure?.bakeryTaskId ?? ""}
            disabled={this.locked()}
            onValueChange={this.failureTask.bind(this, faults)}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{handling.map(renderItem)}</Select.Popup>
          </Select.Root>
        </label>
        {faults.failure !== null && (
          <label key={`after-${faults.failure.afterSeconds}`}>
            {text.failAfter}
            <input
              type="number"
              min="1"
              step="1"
              defaultValue={faults.failure.afterSeconds}
              disabled={this.locked()}
              onBlur={this.failureAfter.bind(this, faults)}
            />
          </label>
        )}
        <label>
          {text.assumedRecovery}
          <Select.Root
            items={recoverable}
            value={faults.recovery?.bakeryTaskId ?? ""}
            disabled={this.locked()}
            onValueChange={this.recoveryTask.bind(this, faults)}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{recoverable.map(renderItem)}</Select.Popup>
          </Select.Root>
        </label>
        {faults.recovery !== null && (
          <label key={`recovery-${faults.recovery.seconds}`}>
            {text.recoverySeconds}
            <input
              type="number"
              min="1"
              step="1"
              defaultValue={faults.recovery.seconds}
              disabled={this.locked()}
              onBlur={this.recoverySeconds.bind(this, faults)}
            />
          </label>
        )}
        <button
          type="button"
          disabled={this.locked() || faults === NO_FAULTS}
          onClick={this.editFaults.bind(this, NO_FAULTS, text.faultsCleared)}
        >
          {text.clearFaults}
        </button>
      </fieldset>
    );
  },

  pinBaseline(this: ProductionWorkspace, run: Run): void {
    this.props.authored({
      kind: "productionBaselineChanged",
      action: "pin",
      source: run,
      baseline: this.props.session.baseline,
    });
  },

  clearBaseline(this: ProductionWorkspace, run: Run): void {
    this.props.authored({
      kind: "productionBaselineChanged",
      action: "clear",
      source: run,
      baseline: this.props.session.baseline,
    });
  },

  baselineComparison(this: ProductionWorkspace, data: Ready): React.ReactNode {
    const run = this.props.session.preview?.run ?? data.run;
    const baseline = this.props.session.baseline;
    const current = summarizeRun(run);
    const unit =
      this.props.session.procedure === "rehearsal" ? "tray" : "batch";
    const text = rehearsalText();
    return (
      <section className="production-baseline" aria-label={text.baseline}>
        <h4>{text.baselineHeading}</h4>
        <p>{text.baselineNote}</p>
        <button type="button" onClick={this.pinBaseline.bind(this, run)}>
          {text.pin}
        </button>
        {baseline !== null && (
          <>
            <button type="button" onClick={this.clearBaseline.bind(this, run)}>
              {text.clearBaseline}
            </button>
            <table>
              <thead>
                <tr>
                  <th scope="col">{text.measure}</th>
                  <th scope="col">{text.baselineColumn}</th>
                  <th scope="col">{text.current}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{text.runEnd}</th>
                  <td>{runEnd(baseline)}</td>
                  <td>{runEnd(current)}</td>
                </tr>
                <tr>
                  <th scope="row">{text.completedTasks}</th>
                  <td>{baseline.completed}</td>
                  <td>{current.completed}</td>
                </tr>
                <tr>
                  <th scope="row">{text.unfinished[unit]}</th>
                  <td>{baseline.unfinished}</td>
                  <td>{current.unfinished}</td>
                </tr>
                <tr>
                  <th scope="row">{text.failedTasks}</th>
                  <td>{baseline.failed}</td>
                  <td>{current.failed}</td>
                </tr>
                <tr>
                  <th scope="row">{text.totalWaiting}</th>
                  <td>{duration(baseline.waiting)}</td>
                  <td>{duration(current.waiting)}</td>
                </tr>
              </tbody>
            </table>
            <p role="status">{compareRuns(baseline, current, unit)}</p>
            <p>{text.waitingNote[unit]}</p>
          </>
        )}
      </section>
    );
  },

  rehearsalTray(
    this: ProductionWorkspace,
    steps: readonly (ProductionWorkcell | PlannedProductionWorkcell)[],
    workers: readonly SelectChoice[],
    count: number,
    root: ProductionWorkcell,
  ): React.ReactNode {
    const chain = steps.filter(sameTray.bind(null, root)).sort(byStep);
    const others = steps.filter(otherTray.bind(null, root)).sort(byTrayStep);
    const text = rehearsalText();
    const coldCells = productionChoices().coldCells;
    return (
      <fieldset key={root.id} className="production-assignment">
        <legend>
          {text.trayChain(root.batchId, chain.map(stepDisplayName).join(" → "))}
        </legend>
        <label>
          {text.baker}
          <Select.Root
            items={workers}
            value={String(Number(root.workerId.slice(6)))}
            disabled={this.locked()}
            onValueChange={this.rehearsalWorker.bind(this, root.batchId)}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{workers.map(renderItem)}</Select.Popup>
          </Select.Root>
        </label>
        <label>
          {text.coldCell}
          <Select.Root
            items={coldCells}
            value={root.attempt.input.bindings.cell}
            disabled={this.locked() || !browserRoot(root)}
            onValueChange={this.rehearsalCell.bind(this, root.batchId)}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>{coldCells.map(renderItem)}</Select.Popup>
          </Select.Root>
        </label>
        {this.ingredientEditor(root)}
        {supportsHumanCellTransfer(root.attempt.input) &&
          chain.length === 1 && (
            <button
              type="button"
              disabled={this.locked()}
              onClick={this.reviewRehearsalChange.bind(this, {
                kind: "add_human_transfer",
                batchId: root.batchId,
              })}
            >
              {text.addTransfer(root.batchId)}
            </button>
          )}
        {chain.some(isHumanTransferStep.bind(null, root.batchId)) && (
          <p>
            {text.transferNote(
              HUMAN_CELL_TRANSFER.pickupSeconds,
              HUMAN_CELL_TRANSFER.carrySeconds,
              HUMAN_CELL_TRANSFER.placementSeconds,
            )}
          </p>
        )}
        {chain.map(this.rehearsalStep.bind(this))}
        {others.length > 0 && (
          <>
            <h4>{text.prerequisites(root.dependsOn.length)}</h4>
            {others.map(this.rehearsalChoice.bind(this, root))}
          </>
        )}
        <button
          type="button"
          disabled={
            this.locked() || !browserRoot(root) || !chain.some(hasResult)
          }
          onClick={this.resetRehearsalTray.bind(this, root.batchId)}
        >
          {text.clearResults(root.batchId)}
        </button>
        <button
          type="button"
          disabled={this.locked() || count === 1}
          onClick={this.removeRehearsalTray.bind(this, root.batchId)}
        >
          {text.removeTray(root.batchId)}
        </button>
      </fieldset>
    );
  },

  rehearsalStep(
    this: ProductionWorkspace,
    operation: ProductionWorkcell | PlannedProductionWorkcell,
  ): React.ReactNode {
    return (
      <label key={`${operation.id}-${operation.earliestStartSeconds}`}>
        {operation.step === 1
          ? rehearsalText().earliestStaging
          : rehearsalText().stepStart(
              operation.step,
              stepDisplayName(operation),
            )}
        <input
          type="number"
          min="0"
          step="1"
          defaultValue={operation.earliestStartSeconds}
          disabled={this.locked()}
          onBlur={this.rehearsalStart.bind(this, operation)}
        />
      </label>
    );
  },

  rehearsalChoice(
    this: ProductionWorkspace,
    tray: ProductionWorkcell,
    operation: ProductionWorkcell | PlannedProductionWorkcell,
  ): React.ReactNode {
    return (
      <label key={operation.id}>
        <input
          type="checkbox"
          checked={tray.dependsOn.includes(operation.id)}
          disabled={this.locked()}
          onChange={this.rehearsalPrerequisite.bind(this, tray, operation.id)}
        />
        {rehearsalText().prerequisite(
          operation.batchId,
          operation.step,
          stepDisplayName(operation),
        )}
      </label>
    );
  },
};
