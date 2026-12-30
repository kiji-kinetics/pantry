import { defineMessages } from "@kiji-kinetics/std/language";

export const SIMULATOR_WORDS = defineMessages({
  en: {
    details: "Details",
    closeDetails: "Close details",
    live: "Live",
    scenario: "Scenario",
    results: "Results",
    undo: "Undo",
    redo: "Redo",
    pause: "Pause",
    restart: "Restart",
    speed: "Speed",
    dragging: (id: string, at: string) => `Dragging ${id} to ${at}`,
    wave: (at: string, wave: number) => `${at} · Wave ${wave}`,
  },
  ja: {
    details: "詳細",
    closeDetails: "詳細を閉じる",
    live: "ライブ",
    scenario: "シナリオ",
    results: "結果",
    undo: "元に戻す",
    redo: "やり直す",
    pause: "一時停止",
    restart: "最初から",
    speed: "速度",
    dragging: (id, at) => `${id}を${at}へ移動中`,
    wave: (at, wave) => `${at} · ${wave}回目の補充`,
  },
});
