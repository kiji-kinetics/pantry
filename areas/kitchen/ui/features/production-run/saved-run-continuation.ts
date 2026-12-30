import {
  readReplayReport,
  type ReplayReport,
} from "@kiji-kinetics/production-simulation";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
import {
  parsePersistentCell,
  type PersistentCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  ovenCheckpointContents,
  type OvenRunSource,
  type OvenSave,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

function savedByAnotherBuild(save: OvenSave, bundleId: string): boolean {
  return save.document.bundle.id !== bundleId;
}

export async function continuationOrigin(save: OvenSave, bundleId: string) {
  return savedByAnotherBuild(save, bundleId)
    ? ({ kind: "replay", document: save.document } as const)
    : ({
        kind: "snapshot",
        document: save.document,
        checkpoints: await ovenCheckpointContents(save),
      } as const);
}

const CONTINUATION = defineMessages({
  en: {
    ready: "Ready for review.",
    earlier:
      "An earlier engine made this save. Continue runs its inputs again on the present engine. The results can differ from the saved recording.",
    replaying: (to: string) =>
      `Running the saved inputs again on the present engine, to ${to}…`,
    refused: (count: number) =>
      ` ${count} saved ${count === 1 ? "command" : "commands"} did not apply.`,
    same: (refused: string) =>
      `The saved inputs ran again on the present engine. Each task has the times of the saved recording.${refused}`,
    noStepNow: "has no such step now",
    transition: {
      "task-started": (at: string) => `starts at ${at} now`,
      "task-completed": (at: string) => `completes at ${at} now`,
      "task-failed": (at: string) => `fails at ${at} now`,
    },
    noStepSaved: "the saved recording has no such step",
    savedAt: (at: string) => `the saved recording has ${at}`,
    differs: (task: string, now: string, before: string, refused: string) =>
      `The saved inputs ran again on the present engine. The run differs from the saved recording: ${task} ${now}, and ${before}.${refused}`,
  },
  ja: {
    ready: "確認の準備ができました。",
    earlier:
      "この保存は以前のエンジンで作られました。続けると、保存した入力を現在のエンジンでもう一度実行します。結果は保存した記録と異なる場合があります。",
    replaying: (to) =>
      `保存した入力を現在のエンジンで${to}まで再実行しています…`,
    refused: (count) =>
      ` 保存したコマンドのうち${count}件は適用されませんでした。`,
    same: (refused) =>
      `保存した入力を現在のエンジンで再実行しました。各作業の時刻は保存した記録と同じです。${refused}`,
    noStepNow: "は現在そのステップがありません",
    transition: {
      "task-started": (at) => `は現在${at}に開始します`,
      "task-completed": (at) => `は現在${at}に完了します`,
      "task-failed": (at) => `は現在${at}に失敗します`,
    },
    noStepSaved: "保存した記録にはそのステップがありません",
    savedAt: (at) => `保存した記録では${at}です`,
    differs: (task, now, before, refused) =>
      `保存した入力を現在のエンジンで再実行しました。実行は保存した記録と異なります: ${task}${now}。${before}。${refused}`,
  },
});

function earlierSave(source: OvenRunSource): boolean {
  return (
    source.kind === "snapshot" &&
    savedByAnotherBuild(source.save, PRODUCTION_EXECUTION_MANIFEST.bundle.id)
  );
}

export function reviewNotice(source: OvenRunSource): string {
  const words = CONTINUATION[portalLanguage()];
  return earlierSave(source) ? words.earlier : words.ready;
}

export type ReplayView = "none" | "replaying" | "attention";

export function replayView(
  source: OvenRunSource,
  started: boolean,
  replay: ReplayReport | null,
  reviewed: boolean,
): ReplayView {
  if (replay?.state === "replaying") return "replaying";
  if (!started) return earlierSave(source) ? "attention" : "none";
  return replay !== null && !reviewed ? "attention" : "none";
}

export function replayText(
  source: OvenRunSource,
  replay: ReplayReport | null,
): string {
  return replay === null ? reviewNotice(source) : replayNotice(replay);
}

export function replayOf(reply: unknown): ReplayReport | null {
  if (!isRecord(reply)) return null;
  try {
    return readReplayReport(reply.replay);
  } catch {
    throw new Error("The execution returned an invalid replay report.");
  }
}

export function definedCells(reply: unknown): readonly PersistentCell[] | null {
  if (!isRecord(reply) || !Array.isArray(reply.cells)) return null;
  const cells = [];
  for (const raw of reply.cells) {
    const cell = parsePersistentCell(raw);
    if (cell === null)
      throw new Error("The execution returned an invalid cell definition.");
    cells.push(cell);
  }
  return cells;
}

function seconds(microseconds: number): string {
  return `${(microseconds / 1_000_000).toFixed(1)} s`;
}

export function replayNotice(report: ReplayReport): string {
  const words = CONTINUATION[portalLanguage()];
  if (report.state === "replaying")
    return words.replaying(seconds(report.saved.time));
  const refused =
    report.refused.length === 0 ? "" : words.refused(report.refused.length);
  const difference = report.difference;
  if (difference === null) return words.same(refused);
  const now =
    difference.replayed === null
      ? words.noStepNow
      : words.transition[difference.transition](seconds(difference.replayed));
  const before =
    difference.saved === null
      ? words.noStepSaved
      : words.savedAt(seconds(difference.saved));
  return words.differs(difference.task, now, before, refused);
}
