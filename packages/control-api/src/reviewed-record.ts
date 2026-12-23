import { assertNever } from "@kiji-kinetics/std";
import type { MemoryRevisionState } from "./memory.ts";

/* A Memory and an Eval pass the same review, so the questions about their
 * revisions have one answer for the pages and for the agents. */

type ReviewedRecord<Revision> = Readonly<{ revisions: readonly Revision[] }>;

/** The revision now in use, when a person accepted one that still stands. */
export function acceptedRevision<Revision extends MemoryRevisionState>({
  revisions,
}: ReviewedRecord<Revision>): Revision | null {
  return revisions.find(({ kind }) => kind === "accepted") ?? null;
}

/** The candidate waiting for a decision, when the newest revision is one. */
export function openCandidate<Revision extends MemoryRevisionState>({
  revisions,
}: ReviewedRecord<Revision>): Revision | null {
  const head = revisions.at(-1);
  return head?.kind === "candidate" ? head : null;
}

/** The revision a reader should see first: what is in use, else the newest. */
export function leadRevision<Revision extends MemoryRevisionState>(
  record: ReviewedRecord<Revision>,
): Revision | null {
  return acceptedRevision(record) ?? record.revisions.at(-1) ?? null;
}

/** When the state of a revision was decided. Null while it waits. */
export function revisionDecidedAt(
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

/** The time of the last proposal or decision on a record. */
export function lastChangedAt(
  record: ReviewedRecord<
    MemoryRevisionState & Readonly<{ proposedAt: number }>
  >,
): number {
  return Math.max(
    0,
    ...record.revisions.flatMap((revision) => [
      revision.proposedAt,
      revisionDecidedAt(revision) ?? 0,
    ]),
  );
}
