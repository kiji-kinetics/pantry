import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The words that several parts of the Simulator share (Plan 101): its panels,
 * its playback and its edit history. A text of one file stays in a catalogue
 * at the top of that file.
 *
 * The Simulator's terms: stage 工程, step ステップ, station ステーション,
 * workcell ワークセル, batch バッチ, worker 作業者, equipment 設備, appliance
 * 機器, shift シフト, run 実行, production 製造, rehearsal リハーサル,
 * scenario シナリオ, draft 下書き, inputs 条件, floor plan 間取り図, late 遅れ,
 * unfinished 未完了. Equipment models (Maruzen MBCO-5E, Ohaus, FAIRINO FR10)
 * stay as names.
 */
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
