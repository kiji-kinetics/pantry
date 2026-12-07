import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";

/** The run statuses of the engines, in Japanese. */
const JA_STATUS: Readonly<Record<string, string>> = {
  review: "準備完了",
  ready: "準備完了",
  loading: "読み込み中",
  opening: "開いています",
  running: "実行中",
  playing: "再生中",
  paused: "一時停止中",
  completed: "完了",
  blocked: "停止中",
  failed: "失敗",
  idle: "待機中",
  settled: "確定",
  saving: "保存中",
  saved: "保存済み",
  unavailable: COMMON_MESSAGES.ja.unavailable,
  live: "ライブ",
  succeeded: "成功",
};

/*
 * The words of the recipe workspace that several of its files share (Plan
 * 101): the header, the run control, the run bar, the stage list and the
 * station. Each recipe passes its own names and readouts as props.
 */
export const RECIPE_MESSAGES = defineMessages({
  en: {
    workspace: {
      label: "Persistent production",
      openDetails: "Open the details",
      detailsLabel: "Factory details",
      toolbar: "Factory workspace",
      panels: "Detail panels",
      save: "Save",
      saveVerified: "Last shared save verified",
      saveBefore: "Save before leaving this page",
      kinematicPreview: "Kinematic preview · No MuJoCo physics",
      kinematicPreviewTitle:
        "Scripted 3D animation without MuJoCo contact or dynamics checks.",
    },
    surface: {
      label: "Surface view",
      factory: "Factory",
      workflow: "Workflow",
      split: "Split",
      resize: "Resize workflow pane",
    },
    back: "Back to recipes",
    backWord: "Back",
    timeline: "Timeline",
    control: {
      pause: "Pause production run",
      resume: "Resume production run",
      again: "Run again",
      start: "Start production",
    },
    bar: {
      seconds: "Simulation seconds",
      status: "Execution status",
      stages: "Stages of the run",
    },
    /**
     * The status of the run bar. English shows the engine's word, which a
     * journey reads; another language names the words that it knows.
     */
    status: (word: string): string => word,
    stage: {
      list: "Recipe workflow",
      heading: "Workflow",
      summary: (count: number, seconds: string) =>
        `${count} stages · ${seconds} s`,
      original: "This animation shows the original recipe.",
      added: (hold: string) => `Added step, no animation: ${hold}`,
      goTo: "Go to the start of this stage",
      meta: (number: number, from: string, to: string) =>
        `Stage ${number} · ${from}–${to} s`,
      progress: "Stage progress",
      notStarted: "Not started",
      running: "Running",
      current: "Current",
      done: "Done",
      failed: "Failed",
      notReached: "Not reached",
      completed: "Completed",
      allDone: (count: number) => `All ${count} stages done`,
      failedIn: (number: number, count: number) =>
        `Failed in stage ${number} of ${count}`,
      ready: "Ready",
      of: (number: number, count: number) => `Stage ${number} of ${count}`,
    },
    station: {
      camera: "Camera",
      cameraView: "Camera view",
      stage: "Stage",
    },
    form: {
      notPrepared: "The recipe could not be prepared.",
      apply: "Apply scenario",
    },
  },
  ja: {
    workspace: {
      label: "製造ワークスペース",
      openDetails: "詳細を開く",
      detailsLabel: "厨房の詳細",
      toolbar: "厨房ワークスペース",
      panels: "詳細パネル",
      save: "保存",
      saveVerified: "最後の共有保存を確認済み",
      saveBefore: "このページを離れる前に保存してください",
      kinematicPreview: "キネマティック予測 · MuJoCo 物理なし",
      kinematicPreviewTitle:
        "MuJoCo の接触や動力学チェックを行わない 3D アニメーションです。",
    },
    surface: {
      label: "表示",
      factory: "厨房",
      workflow: "ワークフロー",
      split: "分割",
      resize: "ワークフロー欄の幅を変更",
    },
    back: "レシピ一覧に戻る",
    backWord: "戻る",
    timeline: "タイムライン",
    control: {
      pause: "製造を一時停止",
      resume: "製造を再開",
      again: "もう一度実行",
      start: "製造を開始",
    },
    bar: {
      seconds: "シミュレーションの秒数",
      status: "実行の状態",
      stages: "実行の工程",
    },
    status: (word) => JA_STATUS[word] ?? word,
    stage: {
      list: "レシピのワークフロー",
      heading: "ワークフロー",
      summary: (count, seconds) => `${count}工程 · ${seconds} s`,
      original: "このアニメーションは元のレシピを表示しています。",
      added: (hold) => `追加したステップ(アニメーションなし): ${hold}`,
      goTo: "この工程の最初へ移動",
      meta: (number, from, to) => `工程${number} · ${from}–${to} s`,
      progress: "工程の進み具合",
      notStarted: "未開始",
      running: "実行中",
      current: "現在",
      done: "完了",
      failed: "失敗",
      notReached: "未到達",
      completed: "完了",
      allDone: (count) => `全${count}工程が完了`,
      failedIn: (number, count) => `工程${number}(全${count}工程)で失敗`,
      ready: "準備完了",
      of: (number, count) => `工程${number} / ${count}`,
    },
    station: {
      camera: "カメラ",
      cameraView: "カメラの視点",
      stage: "工程",
    },
    form: {
      notPrepared: "レシピを準備できませんでした。",
      apply: "シナリオを適用",
    },
  },
});
