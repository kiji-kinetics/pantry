import type {
  MemoryContent,
  MemoryEvidence,
  MemoryRevisionState,
  MemoryRevisionView,
  MemoryView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import { EXECUTION_MESSAGES } from "@kiji-kinetics/area-brain-contract/ui/features/brain/execution-model";
import { brainMessages } from "./brain-messages";

/** The words of a Memory and its versions. */
const MESSAGES = defineMessages({
  en: {
    replacementToReview: "Replacement to review",
    acceptedAndInUse: "Accepted and in use",
    editedByReviewer: "Edited by a reviewer",
    superseded: "Replaced by a later version",
    memoryKind: {
      fact: "Fact",
      preference: "Preference",
      lesson: "Lesson",
    } satisfies Record<MemoryContent["memoryKind"], string>,
    applicability: {
      portalChat: "Chats in the Portal",
      skill: "Work that uses one skill",
      supplier: "One supplier",
      record: "One record",
    },
    author: {
      agent: "The agent",
      reviewer: "A reviewer, on this page",
      person: "A person, privately",
    },
    evidence: {
      proposal_correction: "A reviewed correction of an email reply",
      operator_instruction: "An instruction a person gave",
      case_observation: "An observation recorded in a Case",
      case_context_collection: "Collected Case context",
    } satisfies Record<MemoryEvidence["kind"], string>,
    evidenceSeparator: ". ",
    effectiveFrom: (date: string) => `From ${date}`,
    effectiveRange: (from: string, until: string) => `${from} to ${until}`,
    effective: (range: string, timezone: string) =>
      `${range}, ${timezone} time`,
  },
  ja: {
    replacementToReview: "確認待ちの差し替え",
    acceptedAndInUse: "承認済み・使用中",
    editedByReviewer: "確認者が編集",
    superseded: "新しいバージョンに置き換え済み",
    memoryKind: {
      fact: "事実",
      preference: "好み",
      lesson: "教訓",
    },
    applicability: {
      portalChat: "Portal のチャット",
      skill: "1つのスキルを使う作業",
      supplier: "1つの仕入れ先",
      record: "1件の記録",
    },
    author: {
      agent: "エージェント",
      reviewer: "確認者（このページで）",
      person: "スタッフ（非公開）",
    },
    evidence: {
      proposal_correction: "確認済みのメール返信の修正",
      operator_instruction: "スタッフの指示",
      case_observation: "ケースに記録された観察",
      case_context_collection: "収集したケースのコンテキスト",
    },
    evidenceSeparator: "。",
    effectiveFrom: (date) => `${date}から`,
    effectiveRange: (from, until) => `${from}〜${until}`,
    effective: (range, timezone) => `${range}（${timezone}時間）`,
  },
});

function messages(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

/** The revision now in use, when a person accepted one that still stands. */
export function acceptedRevision(
  memory: MemoryView,
): MemoryRevisionView | null {
  return (
    memory.revisions.find((revision) => revision.kind === "accepted") ?? null
  );
}

/** The candidate waiting for a decision, when the newest revision is one. */
export function openCandidate(memory: MemoryView): MemoryRevisionView | null {
  const head = memory.revisions.at(-1);
  return head?.kind === "candidate" ? head : null;
}

/** The revision a reader should see first: what is in use, else the newest. */
export function leadRevision(memory: MemoryView): MemoryRevisionView | null {
  return acceptedRevision(memory) ?? memory.revisions.at(-1) ?? null;
}

export function memoryStatuses(
  memory: MemoryView,
): readonly StatusChipStatus[] {
  const shared = brainMessages();
  const accepted = acceptedRevision(memory);
  const candidate = openCandidate(memory);
  if (accepted !== null)
    return candidate === null
      ? [{ kind: "success", label: shared.inUse }]
      : [
          { kind: "success", label: shared.inUse },
          { kind: "warning", label: messages().replacementToReview },
        ];
  if (candidate !== null)
    return [{ kind: "warning", label: shared.needsReview }];
  return [
    { kind: "neutral", label: endedLabel(memory.revisions.at(-1)?.kind) },
  ];
}

/**
 * The state of a Memory or an Eval that nothing in use or waiting holds:
 * revoked, declined, or not in use.
 */
export function endedLabel(
  head: MemoryRevisionState["kind"] | undefined,
): string {
  const shared = brainMessages();
  return head === "revoked"
    ? shared.revoked
    : head === "rejected"
      ? EXECUTION_MESSAGES[portalLanguage()].status.declined
      : shared.notInUse;
}

export function revisionStateLabel(revision: MemoryRevisionView): string {
  const words = messages();
  switch (revision.kind) {
    case "candidate":
      return brainMessages().waitingForReview;
    case "accepted":
      return words.acceptedAndInUse;
    case "rejected":
      return revision.rejection.reason === "revised"
        ? words.editedByReviewer
        : EXECUTION_MESSAGES[portalLanguage()].status.declined;
    case "superseded":
      return words.superseded;
    case "revoked":
      return brainMessages().revoked;
    default:
      return assertNever(revision, "Unexpected value");
  }
}

export function kindLabel(kind: MemoryContent["memoryKind"]): string {
  return messages().memoryKind[kind];
}

export function applicabilityLabel(
  applicability: MemoryContent["applicability"],
): string {
  const words = messages().applicability;
  switch (applicability.kind) {
    case "portal_chat":
      return words.portalChat;
    case "skill":
      return words.skill;
    case "commerce_entity":
      return applicability.entity.typeId === "trade_partner"
        ? words.supplier
        : words.record;
    default:
      return assertNever(applicability, "Unexpected value");
  }
}

export function authorLabel(revision: MemoryRevisionView): string {
  const words = messages().author;
  if (revision.proposedBy.kind === "agent") return words.agent;
  return revision.proposedBy.submission === "shared_review"
    ? words.reviewer
    : words.person;
}

/** The records that a version cites, as one line of sentences. */
export function evidenceText(evidence: readonly MemoryEvidence[]): string {
  return evidence
    .map((record) => evidenceKindLabel(record.kind))
    .join(messages().evidenceSeparator);
}

export function evidenceKindLabel(kind: MemoryEvidence["kind"]): string {
  return messages().evidence[kind];
}

export function effectiveLabel(validity: MemoryContent["validity"]): string {
  const words = messages();
  const range =
    validity.effectiveUntil === null
      ? words.effectiveFrom(calendarDateLabel(validity.effectiveFrom))
      : words.effectiveRange(
          calendarDateLabel(validity.effectiveFrom),
          calendarDateLabel(validity.effectiveUntil),
        );
  return words.effective(range, validity.timezone);
}

/** A calendar day with the month as a word: "Oct 13, 2026" for "2026-10-13". */
function calendarDateLabel(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(portalLocale(), {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

/**
 * When a version was last proposed or decided. An Eval version has the same
 * states, so the Evals of the Knowledge list use it too.
 */
export function revisionChangedAt(
  revision: MemoryRevisionState,
): number | null {
  switch (revision.kind) {
    case "candidate":
      return null;
    case "accepted":
      return revision.acceptance.decidedAt;
    case "rejected":
      return revision.rejection.decidedAt;
    case "superseded":
      return revision.supersession.supersededAt;
    case "revoked":
      return revision.revocation.decidedAt;
    default:
      return assertNever(revision, "Unexpected value");
  }
}

/** The time of the last proposal or decision on a Memory. */
export function lastChangedAt(memory: MemoryView): number {
  let latest = 0;
  for (const revision of memory.revisions)
    latest = Math.max(
      latest,
      revision.proposedAt,
      revisionChangedAt(revision) ?? 0,
    );
  return latest;
}

/** What the Overview counts. A Memory can be in use and have a candidate. */
export function overviewCounts(memories: readonly MemoryView[]): Readonly<{
  needsReview: number;
  inUse: number;
  notInUse: number;
}> {
  let needsReview = 0;
  let inUse = 0;
  let notInUse = 0;
  for (const memory of memories) {
    const accepted = acceptedRevision(memory) !== null;
    if (openCandidate(memory) !== null) needsReview += 1;
    if (accepted) inUse += 1;
    else if (openCandidate(memory) === null) notInUse += 1;
  }
  return { needsReview, inUse, notInUse };
}

/** The reviewed content of a revision, without its lifecycle. */
export function revisionContent(revision: MemoryRevisionView): MemoryContent {
  return {
    memoryKind: revision.memoryKind,
    statement: revision.statement,
    applicability: revision.applicability,
    validity: revision.validity,
    evidence: revision.evidence,
    sourceCaseId: revision.sourceCaseId,
  };
}
