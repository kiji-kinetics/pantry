import { defineMessages } from "@kiji-kinetics/std/language";

export const TIMELINE_MESSAGES = defineMessages({
  en: {
    sideCaseOf: "Side Case of",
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
