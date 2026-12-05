import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import type { ProductionAssignment } from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import {
  describe,
  humanResource,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  type Interval,
  type Run,
  type Wait,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import {
  buildFinancierHandoffRecovery,
  type FinancierHandoffRecoveryPreset,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { defaultAssignments } from "./production-draft";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { describeStep } from "./shift-words";

/** The short words of the tray cards and the step chips (Plan 101). */
const CHIP_WORDS = defineMessages({
  en: {
    stations: {
      stage: "Batter",
      portion: "Portion",
      bake: "Bake",
      cool: "Cool",
      pack: "Pack",
    } satisfies Record<Interval["station"], string>,
    stageInCell: "Stage in cell",
    wait: (seconds: number) => `Wait ${seconds} s`,
    waitOven: (seconds: number) => `Wait oven (${seconds} s)`,
    waitCell: (seconds: number) => `Wait cell (${seconds} s)`,
    waitBatch: (batch: string, seconds: number) =>
      `Wait ${batch} (${seconds} s)`,
    waitAny: (seconds: number) => `Wait (${seconds} s)`,
    awaitingNative: "Awaiting native",
    afterTray: (tray: string) => `After Tray ${tray}`,
    afterClear: (batch: string) => `After Batch ${batch} clear`,
    afterCell: (batch: string) => `After Batch ${batch} cell`,
    heldBy: (batch: string) => `Held by Batch ${batch}`,
    done: "Done",
    running: "Running",
  },
  ja: {
    stations: {
      stage: "生地",
      portion: "分割",
      bake: "焼成",
      cool: "冷却",
      pack: "包装",
    },
    stageInCell: "セルに置く",
    wait: (seconds) => `待ち ${seconds}秒`,
    waitOven: (seconds) => `オーブン待ち (${seconds}秒)`,
    waitCell: (seconds) => `セル待ち (${seconds}秒)`,
    waitBatch: (batch, seconds) => `${batch}待ち (${seconds}秒)`,
    waitAny: (seconds) => `待ち (${seconds}秒)`,
    awaitingNative: "ロボットの結果待ち",
    afterTray: (tray) => `天板${tray}の後`,
    afterClear: (batch) => `バッチ${batch}が空いた後`,
    afterCell: (batch) => `バッチ${batch}のセルの後`,
    heldBy: (batch) => `バッチ${batch}が使用中`,
    done: "完了",
    running: "実行中",
  },
});

function chipWords(): (typeof CHIP_WORDS)["en"] {
  return CHIP_WORDS[portalLanguage()];
}

export type BatchWaitSummary = Readonly<{
  label: string;
  seconds: number;
  first: Wait;
}>;

export function batchWorkerFlow(run: Run, steps: readonly Interval[]): string {
  const names: string[] = [];
  for (const step of steps) {
    if (step.kind === "wait" || !step.attended) continue;
    const name = humanResource(run, step.executor).name;
    if (names[names.length - 1] !== name) names.push(name);
  }
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  const first = names[0]!;
  const rest = names
    .slice(1)
    .map((n) => (n.startsWith("Baker ") ? n.slice(6) : n));
  return `${first} → ${rest.join(" → ")}`;
}

export function shortStationName(station: Interval["station"]): string {
  return chipWords().stations[station];
}

export function shortProcessTitle(interval: Interval): string {
  const words = chipWords();
  // The model's English names the step; the chip shows a short word for it.
  switch (describe(interval)) {
    case "Batter staging":
      return words.stations.stage;
    case "Portioning":
      return words.stations.portion;
    case "Baking":
      return words.stations.bake;
    case "Cooling in moulds":
      return words.stations.cool;
    case "Stage cold proxy in Robot cell":
      return words.stageInCell;
    default:
      return describeStep(interval);
  }
}

export function stationWaitForStep(
  run: Run,
  batchId: string,
  station: Interval["station"],
): BatchWaitSummary | null {
  let seconds = 0;
  let first: Wait | null = null;
  let label = "";
  for (const interval of run.intervals) {
    if (
      interval.kind !== "wait" ||
      interval.batch !== batchId ||
      interval.station !== station
    )
      continue;
    seconds += interval.end - interval.start;
    if (first === null) {
      first = interval;
      label = interval.label;
    }
  }
  if (first === null || seconds <= 0) return null;
  return { label, seconds: Math.round(seconds), first };
}

export function compactStationWait(label: string, seconds: number): string {
  const words = chipWords();
  if (label.includes("shared bake cycle")) return words.wait(seconds);
  if (label.includes("next oven cycle")) return words.waitOven(seconds);
  if (label.includes("Workcell resources reserved"))
    return words.waitCell(seconds);
  const batchMatch = /batch ([A-Z0-9]+)/i.exec(label);
  if (batchMatch !== null)
    return words.waitBatch(batchMatch[1]!.toUpperCase(), seconds);
  return words.waitAny(seconds);
}

export function compactNativeTrayStatus(status: string): string {
  const words = chipWords();
  if (status === "Awaiting native result") return words.awaitingNative;
  const trayMatch = /^Waiting for tray ([0-9]+)$/i.exec(status);
  if (trayMatch !== null) return words.afterTray(trayMatch[1]!);
  const crossBatchClearMatch =
    /^Waiting for batch:([A-Z0-9]+):handoff:[0-9]+-clear$/i.exec(status);
  if (crossBatchClearMatch !== null)
    return words.afterClear(crossBatchClearMatch[1]!.toUpperCase());
  const crossBatchNativeMatch =
    /^Waiting for batch:([A-Z0-9]+):native:[0-9]+$/i.exec(status);
  if (crossBatchNativeMatch !== null)
    return words.afterCell(crossBatchNativeMatch[1]!.toUpperCase());
  const batchHoldMatch =
    /^Workcell resources reserved by batch:([A-Z0-9]+):/i.exec(status);
  if (batchHoldMatch !== null)
    return words.heldBy(batchHoldMatch[1]!.toUpperCase());
  if (status === "completed") return words.done;
  if (status === "running") return words.running;
  return status;
}

export function calibratedHandoffAssignments(
  settings: Settings,
  preset: FinancierHandoffRecoveryPreset,
): readonly ProductionAssignment[] {
  if (preset === "nominal-handoff") return defaultAssignments(settings);
  const recovery = buildFinancierHandoffRecovery(preset);
  const assignments: ProductionAssignment[] = [];
  for (let batch = 0; batch < settings.batchCount; batch++) {
    const batchId = String.fromCharCode(65 + batch);
    const prevBatchId = batch > 0 ? String.fromCharCode(65 + batch - 1) : null;
    for (let tray = 1; tray <= settings.traysPerBatch; tray++) {
      if (assignments.length === 16) return assignments;
      const useSecondaryWorker =
        settings.workerCount >= 2 &&
        (preset === "cell-2-restage-recovery"
          ? batch > 0 || tray > 1
          : tray > 1);
      const dependsOn: string[] = [];
      if (prevBatchId !== null && tray === 1) {
        dependsOn.push(
          preset === "cell-2-restage-recovery"
            ? `batch:${prevBatchId}:native:1`
            : `batch:${prevBatchId}:handoff:${settings.traysPerBatch}-clear`,
        );
      }
      const earliestStartSeconds =
        batch === 0 && tray === 1
          ? recovery.reSeatSeconds
          : preset === "cell-2-restage-recovery"
            ? recovery.holdReleaseSeconds
            : recovery.reSeatSeconds;
      assignments.push({
        batchId,
        tray,
        workerId: useSecondaryWorker ? "human-2" : "human-1",
        dependsOn,
        earliestStartSeconds,
      });
    }
  }
  return assignments;
}
