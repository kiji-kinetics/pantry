import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The words that the two timelines of agent work share: the Cases of the
 * Activity view (Brain) and the runs of the Schedules view (Organisation).
 * One home for each word (Plan 101).
 */
export const TIMELINE_MESSAGES = defineMessages({
  en: {
    /** Before the title of the Case that started a side Case. */
    sideCaseOf: "Side Case of",
    /** Before the title of a side Case that this one started. */
    started: "Started",
    aPerson: "A person",
    waitsForPerson: "Waits for a person",
    waitsForPersonFor: (time: string) => `Waits for a person · ${time}`,
    waits: "Waits",
    running: "Running",
    failed: "Failed",
    done: "Done",
    openCaseTrace: "Open Case trace",
  },
  ja: {
    sideCaseOf: "派生元",
    started: "開始したケース",
    aPerson: "スタッフ",
    waitsForPerson: "スタッフの対応待ち",
    waitsForPersonFor: (time) => `スタッフの対応待ち · ${time}`,
    waits: "対応待ち",
    running: "実行中",
    failed: "失敗",
    done: "完了",
    openCaseTrace: "ケースの経過を開く",
  },
});
