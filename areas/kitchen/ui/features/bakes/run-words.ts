import type { BakeBoard } from "@kiji-kinetics/kitchen-control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/** The words for the state of a bake run, on the Bakes page and on Today. */
type BakeRunFacts = Pick<BakeBoard["runs"][number], "state" | "mode">;

const RUN_WORDS = defineMessages({
  en: {
    state: {
      not_started: "Not started",
      running: "Running",
      paused: "Paused",
      held: "Held for a person",
      completed: "Baked, waits for the check",
      stopped: "Stopped",
      checked: "Checked",
    } satisfies Record<BakeRunFacts["state"], string>,
    watched: "Watched to the end",
  },
  ja: {
    state: {
      not_started: "未開始",
      running: "実行中",
      paused: "一時停止中",
      held: "担当者の対応待ち",
      completed: "焼き上がり・確認待ち",
      stopped: "停止",
      checked: "確認済み",
    },
    watched: "最後まで監視済み",
  },
});

/** A shadow run only watches, so its end is not a bake. */
export function runStateWords(run: BakeRunFacts, language: Language): string {
  const words = RUN_WORDS[language];
  return run.mode === "shadow" && run.state === "completed"
    ? words.watched
    : words.state[run.state];
}
