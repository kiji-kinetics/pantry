import type { BatchWaitSummary } from "./production-workspace-helpers";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import type { BakeryProductionReplacementSource } from "@kiji-kinetics/bakery-model/bakery-surface";
import React from "react";
import type { ProductionMaterialState } from "@kiji-kinetics/production-simulation/recipes/bakery/production-material";
import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import { fields } from "@kiji-kinetics/bakery-model/bakery";
import {
  productionAssignmentId,
  type ProductionTaskChoice,
  type ProductionManualTask,
  type ProductionAssignment,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import {
  parsePhysicsReplay,
  type PhysicsReplay,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type {
  PlannedProductionWorkcell,
  ProductionWorkcells,
  ProductionWorkcell,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import { newDraftIdentity } from "./production-draft";
import {
  taskAt,
  clock,
  workName,
  type Run,
  type Interval,
  type NativeBakeryTask,
  type Batch,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import type {
  ProductionDraftIdentity as DraftIdentity,
  ProductionReady as Ready,
} from "./production-session";
import { readExample } from "./rehearsal-examples";
import { stepDisplayName } from "./scheduled-rehearsal";
import {
  parseCellId,
  resourceInstance,
} from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-instances";
import type { SelectChoice } from "./production-workspace-choices";
import {
  REHEARSAL_PRESETS,
  type ReadExample,
} from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import {
  outageResourceName,
  type OutageResource,
} from "@kiji-kinetics/production-simulation/recipes/bakery/run-faults";
import type { RunSummary } from "@kiji-kinetics/production-simulation/simulator/run-comparison";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

const QUERY_TEXT = defineMessages({
  en: {
    status: {
      waiting: "Waiting for production and an available cell",
      staging: (baker: string) => `Baker ${baker} is staging the tray`,
      "awaiting-evidence": "Staged; waiting for matching native evidence",
      transferring: "Native transfer in progress",
      "awaiting-clearance": "Placement checked; waiting for baker clearance",
      clearing: (baker: string) => `Baker ${baker} is clearing the rack slot`,
      released: "Tray cleared; cell and clamp released",
      "recovery-required": "Failed; material and tooling held for recovery",
      recovered:
        "Recovery assumed: tray reset to its source; cell and clamp released",
    },
    location: {
      production: "Production batch",
      baker: "Baker custody (assumed)",
      "cell-1-source": "Cell 1 source table (assumed recovery)",
      "cell-1-rack": "Cell 1 rack; awaiting human pickup",
      "cell-2-source": "Cell 2 source table (assumed placement)",
      buffer: "One-slot transfer buffer (assumed placement)",
      source: "Prepared source table",
      gripped: "In the clamp",
      oven: "Maruzen oven",
      holding: "Production holding area (assumed)",
      unknown: "Unknown — recovery required",
    } satisfies Record<
      Exclude<ProductionMaterialState["location"], "destination">,
      string
    >,
    shiftEnd: "shift end",
    blocked: "blocked",
    operation: (
      title: string,
      robot: string,
      massKg: number,
      forwardMm: number,
      lateralMm: number,
      kind: string,
    ) =>
      `${title} · ${robot} · ${massKg} kg · forward ${forwardMm} mm · lateral ${lateralMm} mm · ${kind}`,
    nativeFailure: (reason: string) => `Native failure: ${reason}`,
    runnerError: (message: string) => `Runner error: ${message}`,
    recoveryRequired: "Recovery required",
    awaitingResult: "Awaiting native result",
    waitingFor: (id: string) => `Waiting for ${id}`,
    waitingForTray: (tray: number) => `Waiting for tray ${tray}`,
    queuedAfterCooling: "Queued after cooling",
    recoveryHeld: "Recovery required; cell remains held",
    awaitingMatching: "Awaiting matching native result",
    followsCooling: "Follows cooling and available resources",
    replacement: {
      preview: "Apply the compiled draft",
      "one-batch": "Use Financier + robot: one batch of one tray",
      procedure: "Use the applied procedure preset",
    } satisfies Record<BakeryProductionReplacementSource, string>,
    unassigned: "Unassigned",
    batchTrays: (batch: string, trays: number) =>
      `Batch ${batch} · ${trays} trays`,
  },
  ja: {
    status: {
      waiting: "製造と空いているセルを待っています",
      staging: (baker) => `Baker ${baker} が天板を準備しています`,
      "awaiting-evidence": "準備済み。一致するネイティブ結果を待っています",
      transferring: "ネイティブ搬送中",
      "awaiting-clearance": "配置を確認済み。作業者の片付けを待っています",
      clearing: (baker) => `Baker ${baker} がラックの段を片付けています`,
      released: "天板を片付けました。セルとクランプを解放しました",
      "recovery-required": "失敗。材料と道具を復旧のために保留しています",
      recovered:
        "復旧を想定: 天板を元の場所に戻し、セルとクランプを解放しました",
    },
    location: {
      production: "製造バッチ",
      baker: "作業者が保持 (想定)",
      "cell-1-source": "セル1の元の台 (復旧を想定)",
      "cell-1-rack": "セル1のラック。人の受け取り待ち",
      "cell-2-source": "セル2の元の台 (配置を想定)",
      buffer: "1段の搬送バッファー (配置を想定)",
      source: "準備した元の台",
      gripped: "クランプの中",
      oven: "Maruzen オーブン",
      holding: "製造の保管場所 (想定)",
      unknown: "不明 — 復旧が必要",
    },
    shiftEnd: "シフト終了",
    blocked: "停止中",
    operation: (title, robot, massKg, forwardMm, lateralMm, kind) =>
      `${title} · ${robot} · ${massKg} kg · 前後 ${forwardMm} mm · 左右 ${lateralMm} mm · ${kind}`,
    nativeFailure: (reason) => `ネイティブの失敗: ${reason}`,
    runnerError: (message) => `実行エラー: ${message}`,
    recoveryRequired: "復旧が必要",
    awaitingResult: "ネイティブ結果を待っています",
    waitingFor: (id) => `${id} を待っています`,
    waitingForTray: (tray) => `天板${tray}を待っています`,
    queuedAfterCooling: "冷却後に待機",
    recoveryHeld: "復旧が必要。セルは保留中です",
    awaitingMatching: "一致するネイティブ結果を待っています",
    followsCooling: "冷却と空いている資源のあとに始まります",
    replacement: {
      preview: "コンパイルした下書きを適用",
      "one-batch": "フィナンシェ + ロボットを使う: 1バッチ1天板",
      procedure: "適用済みの手順プリセットを使う",
    },
    unassigned: "未割り当て",
    batchTrays: (batch, trays) => `バッチ${batch} · 天板${trays}枚`,
  },
});

/**
 * The status of a native operation as a person reads it. The status itself
 * stays English, because the tray cards compare it.
 */
export function nativeStatusLabel(status: string): string {
  const language = portalLanguage();
  if (language === "en") return status;
  const text = QUERY_TEXT[language];
  const english = QUERY_TEXT.en;
  if (status === english.recoveryRequired) return text.recoveryRequired;
  if (status === english.awaitingResult) return text.awaitingResult;
  if (status === english.queuedAfterCooling) return text.queuedAfterCooling;
  if (status === "queued" || status === "running" || status === "completed")
    return PRODUCTION_TEXT[language].taskState[status];
  const tray = /^Waiting for tray (\d+)$/u.exec(status)?.[1];
  if (tray !== undefined) return text.waitingForTray(Number(tray));
  const other = /^Waiting for (.+)$/u.exec(status)?.[1];
  if (other !== undefined) return text.waitingFor(other);
  return status;
}

export function activeMaterialReservation(
  materialId: ProductionWorkcell["material"]["materialId"],
  time: number,
  reservation: Run["nativeReservations"][number],
): boolean {
  return (
    reservation.materialId === materialId &&
    reservation.start <= time &&
    (reservation.kind !== "released" || time < reservation.end)
  );
}
export function materialStatus(state: ProductionMaterialState): string {
  const text = QUERY_TEXT[portalLanguage()].status;
  switch (state.kind) {
    case "staging":
    case "clearing":
      return text[state.kind](state.worker.slice(6));
    case "waiting":
    case "awaiting-evidence":
    case "transferring":
    case "awaiting-clearance":
    case "released":
    case "recovery-required":
    case "recovered":
      return text[state.kind];
    default:
      return assertNever(state);
  }
}
export function materialLocation(
  location: ProductionMaterialState["location"],
  destination: string,
): string {
  return location === "destination"
    ? destination
    : QUERY_TEXT[portalLanguage()].location[location];
}
export function runEnd(summary: RunSummary): string {
  const text = QUERY_TEXT[portalLanguage()];
  return `${clock(summary.end)}${summary.kind === "complete" ? "" : ` (${summary.kind === "horizon" ? text.shiftEnd : text.blocked})`}`;
}
export function resourceChoice(resource: OutageResource): SelectChoice {
  return { value: resource, label: outageResourceName(resource) };
}
export function currentDraft(identity: DraftIdentity, id: string): boolean {
  return identity.kind !== "saved" && identity.id === id;
}
export function identityAfterSave(
  identity: DraftIdentity,
  id: string,
  unchanged: boolean,
): DraftIdentity {
  if (!currentDraft(identity, id)) return identity;
  if (!unchanged) return newDraftIdentity();
  return { kind: "uncertain", id };
}
export function matchesOperation(
  id: string | null,
  operation: ProductionWorkcell,
): boolean {
  return id === operation.id;
}
export function operationChoice(
  procedure: ProductionWorkcells["procedure"],
  operation: ProductionWorkcell,
): SelectChoice {
  const { robot, ingredients } = operation.attempt.input.request;
  return {
    value: operation.id,
    label: QUERY_TEXT[portalLanguage()].operation(
      cardTitle(procedure, operation),
      ROBOTS[robot].label,
      ingredients.massKg,
      ingredients.forwardMm,
      ingredients.lateralMm,
      operation.attempt.kind,
    ),
  };
}
export function batchTask(batch: string, interval: Interval): boolean {
  return interval.batch === batch && interval.kind !== "wait";
}
export function batchWaits(run: Run, batch: string): readonly BatchWaitSummary[] {
  const totals = new Map<string, BatchWaitSummary>();
  for (const interval of run.intervals) {
    if (interval.kind !== "wait" || interval.batch !== batch) continue;
    const previous = totals.get(interval.label);
    totals.set(interval.label, {
      label: interval.label,
      seconds: (previous?.seconds ?? 0) + interval.end - interval.start,
      first: previous?.first ?? interval,
    });
  }
  return [...totals.values()].sort(longestWaitFirst).slice(0, 3);
}
function longestWaitFirst(
  left: BatchWaitSummary,
  right: BatchWaitSummary,
): number {
  return right.seconds - left.seconds;
}
export function batchHold(batch: string, hold: Run["nativeHolds"][number]): boolean {
  return hold.operation.batchId === batch;
}
export function nativeFailureLabel(
  failure: Variant<Run["nativeHolds"][number], "failed">["failure"],
): string {
  const text = QUERY_TEXT[portalLanguage()];
  switch (failure.kind) {
    case "failed":
      return text.nativeFailure(failure.reason);
    case "execution-error":
      return text.runnerError(failure.message);
    default:
      return assertNever(failure);
  }
}
export function waitForBatch(
  batch: string,
  wait: Run["unresolvedWaits"][number],
): boolean {
  return wait.batch === batch;
}
export function inBatch(batch: string, operation: ProductionWorkcell): boolean {
  return batch === operation.batchId;
}
export function hasNativeOperation(id: string, interval: Interval): boolean {
  return interval.kind === "native" && interval.operation.id === id;
}
export function nativeTaskFor(run: Run, id: string): NativeBakeryTask | null {
  for (const interval of run.intervals) {
    if (interval.kind === "native" && interval.operation.id === id)
      return interval;
  }
  return null;
}
export function nativeOperationStatus(
  data: Ready,
  operation: ProductionWorkcell,
  time: number,
): string {
  const hold = data.run.nativeHolds.find(
    holdForOperation.bind(null, operation.id),
  );
  // The status is English: the tray cards compare it. `nativeStatusLabel`
  // gives the words that a person reads.
  if (hold?.kind === "failed") return QUERY_TEXT.en.recoveryRequired;
  if (hold?.kind === "awaiting-evidence") return QUERY_TEXT.en.awaitingResult;
  const task = nativeTaskFor(data.run, operation.id);
  if (task !== null) return taskAt(data.run, task, time).kind;
  for (const predecessorId of operation.dependsOn) {
    const predecessor =
      data.run.intervals.find(taskWithId.bind(null, predecessorId)) ?? null;
    if (
      predecessor === null ||
      predecessor.kind === "wait" ||
      taskAt(data.run, predecessor, time).kind !== "completed"
    )
      return QUERY_TEXT.en.waitingFor(predecessorId);
  }
  for (const predecessor of data.plan.operations) {
    if (
      predecessor.batchId !== operation.batchId ||
      predecessor.tray >= operation.tray
    )
      continue;
    const predecessorTask = nativeTaskFor(data.run, predecessor.id);
    if (
      predecessorTask === null ||
      taskAt(data.run, predecessorTask, time).kind !== "completed"
    )
      return QUERY_TEXT.en.waitingForTray(predecessor.tray);
  }
  const wait = data.run.unresolvedWaits.find(
    waitForBatch.bind(null, operation.batchId),
  );
  return wait?.label ?? QUERY_TEXT.en.queuedAfterCooling;
}
export function holdForOperation(
  id: string,
  hold: Run["nativeHolds"][number],
): boolean {
  return hold.operation.id === id;
}
export function selectedNativeStatus(
  hold: Run["nativeHolds"][number] | undefined,
  wait: Run["unresolvedWaits"][number] | undefined,
): string {
  const text = QUERY_TEXT[portalLanguage()];
  if (hold?.kind === "failed") return text.recoveryHeld;
  if (hold?.kind === "awaiting-evidence") return text.awaitingMatching;
  return wait?.label ?? text.followsCooling;
}
export const message = (error: unknown): string =>
  errorMessage(error, PRODUCTION_TEXT[portalLanguage()].unableToPrepare);
export function matchesDraftAssignment(
  id: string,
  assignment: ProductionAssignment,
): boolean {
  return productionAssignmentId(assignment) === id;
}
export function settingsMatch(left: Settings, right: Settings): boolean {
  return fields.every((field) => left[field.key] === right[field.key]);
}
export function hasPredecessor(operation: ProductionWorkcell): boolean {
  return operation.dependsOn.length > 0;
}

export function manualTaskWithId(id: string, task: ProductionManualTask): boolean {
  return task.bakeryTaskId === id;
}
export function otherTask(id: string, task: ProductionTaskChoice): boolean {
  return task.id !== id;
}
export function isManualChoice(task: ProductionTaskChoice): boolean {
  return task.kind === "manual";
}
export function taskChoice(task: ProductionTaskChoice): SelectChoice {
  return { value: task.id, label: task.label };
}
function taskWithId(id: string, task: Interval): boolean {
  return task.kind !== "wait" && task.id === id;
}

export function hasPresetValue(
  value: string | null,
  preset: (typeof REHEARSAL_PRESETS)[number],
): boolean {
  return preset.id === value;
}
export async function readPresetExample(
  example: Parameters<ReadExample>[0],
): Promise<PhysicsReplay> {
  const parsed = parsePhysicsReplay(await readExample(example));
  if (parsed.kind === "rejected") throw new Error(parsed.message);
  return parsed.recording;
}
// A tray's first skill runs in the browser from a prepared fixture; recorded
// oven and rack cycles replay only.
export function browserRoot(root: ProductionWorkcell): boolean {
  const kind = root.attempt.input.kind;
  return kind === "transfer" || kind === "native-cycle";
}
export function hasResult(
  operation: ProductionWorkcell | PlannedProductionWorkcell,
): boolean {
  return (
    operation.attempt !== undefined &&
    operation.attempt.kind !== "awaiting-evidence"
  );
}
// Rehearsal cards sit in rows by tray and columns by step.
export function isRoot(operation: ProductionWorkcell): boolean {
  return operation.step === 1;
}
export function sameTray(
  root: ProductionWorkcell,
  operation: ProductionWorkcell | PlannedProductionWorkcell,
): boolean {
  return operation.batchId === root.batchId && operation.tray === root.tray;
}
export function otherTray(
  root: ProductionWorkcell,
  operation: ProductionWorkcell | PlannedProductionWorkcell,
): boolean {
  return !sameTray(root, operation);
}
export function byStep(
  left: { readonly step: number },
  right: { readonly step: number },
): number {
  return left.step - right.step;
}
export function byTrayStep(
  left: ProductionWorkcell | PlannedProductionWorkcell,
  right: ProductionWorkcell | PlannedProductionWorkcell,
): number {
  return left.batchId.localeCompare(right.batchId) || left.step - right.step;
}
export function otherId(excluded: string, id: string): boolean {
  return id !== excluded;
}
// Names the skill a tray step runs, from its plan or its bound request.
export function cardTitle(
  procedure: ProductionWorkcells["procedure"],
  operation: ProductionWorkcell,
): string {
  const text = PRODUCTION_TEXT[portalLanguage()];
  return procedure === "rehearsal"
    ? text.trayStep(
        operation.batchId,
        operation.step,
        stepDisplayName(operation),
      )
    : text.batchTray(operation.batchId, operation.tray);
}

export function reason(text: string): React.ReactNode {
  return <li key={text}>{text}</li>;
}

export function productionReplacementLabel(
  source: BakeryProductionReplacementSource,
): string {
  return QUERY_TEXT[portalLanguage()].replacement[source];
}

export function isHumanTransferStep(
  batchId: string,
  step: ProductionWorkcell | PlannedProductionWorkcell,
): boolean {
  return (
    step.batchId === batchId &&
    (step.attempt === undefined
      ? step.skill.kind === "restage"
      : step.start.kind === "restaged")
  );
}

export function reservedCellNames(
  reservation: Run["nativeReservations"][number],
): string {
  const names: string[] = [];
  for (const resource of reservation.resources) {
    const cellId = parseCellId(resource);
    if (cellId !== null) names.push(resourceInstance(cellId).name);
  }
  return names.join(", ");
}

export function cellRobotLabel(
  cell: import("@kiji-kinetics/production-simulation/recipes/bakery/production-workcells").CellRobot,
): string {
  switch (cell.kind) {
    case "unused":
      return QUERY_TEXT[portalLanguage()].unassigned;
    case "assigned":
      return ROBOTS[cell.robot].label;
  }
}

export function batchWithId(id: string, batch: Batch): boolean {
  return batch.id === id;
}

export function batchTitle(run: Run, batch: Batch): string {
  return run.unit === "tray"
    ? workName(run, batch.id)
    : QUERY_TEXT[portalLanguage()].batchTrays(batch.id, batch.trays);
}

/** The notice that a newly prepared workspace shows, in either language. */
export function isDefaultProductionNotice(notice: string): boolean {
  return Object.values(PRODUCTION_TEXT).some(
    (text) =>
      notice.startsWith(firstSentence(text.productionPrepared)) ||
      notice.startsWith(firstSentence(text.rehearsalPrepared)),
  );
}

function firstSentence(text: string): string {
  return /^[^.。]*[.。]/u.exec(text)?.[0] ?? text;
}
