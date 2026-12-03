import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The words that several views of the Brain pages share: Knowledge, its
 * Memories and its Evals (Plan 101). A word of one file stays in that file.
 */
export const BRAIN_MESSAGES = defineMessages({
  en: {
    tryAgain: "Try again",
    cancel: "Cancel",
    decline: "Decline",
    revoke: "Revoke",
    keepIt: "Keep it",
    openTheCase: "Open the Case",
    saveForReview: "Save for review",
    waitingForDecision: "Waiting for an owner or admin to decide.",
    timezoneExample: "For example, Australia/Sydney.",
    waitingForReview: "Waiting for review",
    needsReview: "Needs review",
    inUse: "In use",
    notInUse: "Not in use",
    revoked: "Revoked",
  },
  ja: {
    tryAgain: "再試行",
    cancel: "キャンセル",
    decline: "却下",
    revoke: "取り消す",
    keepIt: "残す",
    openTheCase: "ケースを開く",
    saveForReview: "保存して確認に回す",
    waitingForDecision: "オーナーか管理者の判断を待っています。",
    timezoneExample: "例: Asia/Tokyo",
    waitingForReview: "確認待ち",
    needsReview: "要確認",
    inUse: "使用中",
    notInUse: "未使用",
    revoked: "取り消し済み",
  },
});

/** The shared words, for code outside a component. */
export function brainMessages(): (typeof BRAIN_MESSAGES)["en"] {
  return BRAIN_MESSAGES[portalLanguage()];
}
