import { assertNever } from "@kiji-kinetics/std";
import type { MemoryRevisionState } from "./memory.ts";

type ReviewedRecord<Revision> = Readonly<{ revisions: readonly Revision[] }>;

export function acceptedRevision<Revision extends MemoryRevisionState>({
  revisions,
}: ReviewedRecord<Revision>): Revision | null {
  return revisions.find(({ kind }) => kind === "accepted") ?? null;
}

export function openCandidate<Revision extends MemoryRevisionState>({
  revisions,
}: ReviewedRecord<Revision>): Revision | null {
  const head = revisions.at(-1);
  return head?.kind === "candidate" ? head : null;
}

export function leadRevision<Revision extends MemoryRevisionState>(
  record: ReviewedRecord<Revision>,
): Revision | null {
  return acceptedRevision(record) ?? record.revisions.at(-1) ?? null;
}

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
