import { defineMessages } from "@kiji-kinetics/std/language";
import type { taskAt } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";

/*
 * The text that several files of the production and rehearsal workspace
 * share (Plan 101): its top bar, its panels and the names of trays and
 * batches. A text of one file stays in a catalogue at the top of that file.
 */
export const PRODUCTION_TEXT = defineMessages({
  en: {
    back: "← Back",
    inputs: "Inputs",
    files: "Files",
    startFrom: "Start from",
    replaceWithPreset: "Replace with preset",
    unattended: "Unattended",
    assignedBaker: "Assigned baker",
    ingredientMass: "Ingredient mass (kg)",
    forwardOffset: "Forward offset (mm)",
    lateralOffset: "Lateral offset (mm)",
    tableToRack: "Table to rack",
    tableToOven: "Table to oven",
    spannerOven: "Spanner oven (MBCO-4ME)",
    nominal: "Nominal",
    rackCycle: "Oven → table → rack",
    productionPrepared:
      "Production prepared. Each assigned tray awaits its own native result; export a request from Files.",
    rehearsalPrepared:
      "Rehearsal prepared with two recorded trays. To add a browser chain, open Details, then Inputs.",
    defaultNote: "Assumed production timings; calibrate with a measured shift.",
    unableToPrepare: "Unable to prepare production workcells.",
    fileTooLarge: "Choose a file within the recording size limit.",
    presetOpened: (preset: string) =>
      `${preset} opened from its recorded result. Clear its results to run it in browser MuJoCo.`,
    tray: (id: string | number) => `Tray ${id}`,
    batchTray: (batch: string, tray: number) => `Batch ${batch} · tray ${tray}`,
    trayStep: (tray: string, step: number, skill: string) =>
      `Tray ${tray} · step ${step} · ${skill}`,
    taskState: {
      queued: "queued",
      running: "running",
      completed: "completed",
      failed: "failed",
      "recovery-required": "recovery-required",
    } satisfies Record<ReturnType<typeof taskAt>["kind"], string>,
  },
  ja: {
    back: "← 戻る",
    inputs: "条件",
    files: "ファイル",
    startFrom: "開始点",
    replaceWithPreset: "プリセットに置き換え",
    unattended: "無人",
    assignedBaker: "担当の作業者",
    ingredientMass: "材料の質量 (kg)",
    forwardOffset: "前後のずれ (mm)",
    lateralOffset: "左右のずれ (mm)",
    tableToRack: "台からラックへ",
    tableToOven: "台からオーブンへ",
    spannerOven: "Spanner オーブン (MBCO-4ME)",
    nominal: "通常",
    rackCycle: "オーブン → 台 → ラック",
    productionPrepared:
      "製造を準備しました。割り当てた天板はそれぞれネイティブ結果を待っています。ファイルからリクエストを書き出します。",
    rehearsalPrepared:
      "記録した2枚の天板でリハーサルを準備しました。ブラウザーの連鎖を追加するには、「詳細」の「条件」を開きます。",
    defaultNote: "製造の時間は想定です。測ったシフトで校正してください。",
    unableToPrepare: "製造のワークセルを準備できません。",
    fileTooLarge: "記録のサイズ上限内のファイルを選んでください。",
    presetOpened: (preset) =>
      `記録した結果から${preset}を開きました。ブラウザーの MuJoCo で実行するには、結果を消去します。`,
    tray: (id) => `天板${id}`,
    batchTray: (batch, tray) => `バッチ${batch} · 天板${tray}`,
    trayStep: (tray, step, skill) => `天板${tray} · ステップ${step} · ${skill}`,
    taskState: {
      queued: "待機中",
      running: "実行中",
      completed: "完了",
      failed: "失敗",
      "recovery-required": "復旧が必要",
    },
  },
});
