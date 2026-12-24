import { defineMessages } from "@kiji-kinetics/std/language";

/**
 * The words that several shared parts of `foundation/ui` show: the buttons
 * that every dialog and card has, and the states of a step or a task.
 */
export const COMMON_MESSAGES = defineMessages({
  en: {
    cancel: "Cancel",
    close: "Close",
    tryAgain: "Try again",
    copy: "Copy",
    copied: "Copied",
    copyByHand: "Select the text and copy it by hand.",
    unavailable: "Unavailable",
    /** The state of one task of a plan or one step of an agent's work. */
    workState: {
      pending: "Pending",
      running: "Working",
      completed: "Completed",
      blocked: "Blocked",
      waiting: "Waiting",
      failed: "Needs attention",
      cancelled: "Cancelled",
    },
  },
  ja: {
    cancel: "キャンセル",
    close: "閉じる",
    tryAgain: "再試行",
    copy: "コピー",
    copied: "コピーしました",
    copyByHand: "テキストを選択して、手動でコピーしてください。",
    unavailable: "利用できません",
    workState: {
      pending: "未着手",
      running: "作業中",
      completed: "完了",
      blocked: "ブロック中",
      waiting: "待機中",
      failed: "要確認",
      cancelled: "キャンセル済み",
    },
  },
});
