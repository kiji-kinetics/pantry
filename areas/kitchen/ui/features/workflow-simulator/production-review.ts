import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import type { NativeContinuation } from "@kiji-kinetics/production-simulation/recipes/bakery/native-continuation";
import type { PhysicsReplay } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { PreparedProductionReplacement } from "./production-draft";
import type { RackLayoutReview } from "./rack-layout";
import type { PreparedRehearsalReview } from "./rehearsal-edits";
import type { WorkspaceRunReview } from "./workspace-run-review";

export type ProductionReview = StrictUnion<
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "recording";
      operationId: string;
      fingerprint: string;
      recording: PhysicsReplay;
      handoff: NativeContinuation | null;
    }>
  | Readonly<{ kind: "run"; review: WorkspaceRunReview }>
  | Readonly<{ kind: "rehearsal"; review: PreparedRehearsalReview }>
  | Readonly<{ kind: "replacement"; review: PreparedProductionReplacement }>
  | Readonly<{ kind: "layout"; operationId: string; review: RackLayoutReview }>
>;

export type RecordingCandidate = Variant<ProductionReview, "recording">;

export type ResultReview =
  RecordingCandidate | Variant<ProductionReview, "run">;

export const NO_REVIEW: ProductionReview = { kind: "none" };

type Reviewed = Readonly<{ review: ProductionReview }>;

export function recordingCandidate(
  session: Reviewed,
): RecordingCandidate | null {
  return session.review.kind === "recording" ? session.review : null;
}

export function runReview(session: Reviewed): WorkspaceRunReview | null {
  return session.review.kind === "run" ? session.review.review : null;
}

export function rehearsalReview(
  session: Reviewed,
): PreparedRehearsalReview | null {
  return session.review.kind === "rehearsal" ? session.review.review : null;
}

export function replacementReview(
  session: Reviewed,
): PreparedProductionReplacement | null {
  return session.review.kind === "replacement" ? session.review.review : null;
}

export function layoutReview(
  session: Reviewed,
): Readonly<{ operationId: string; review: RackLayoutReview }> | null {
  return session.review.kind === "layout"
    ? { operationId: session.review.operationId, review: session.review.review }
    : null;
}

export function reviewBlocks(session: Reviewed): boolean {
  return session.review.kind !== "none" && session.review.kind !== "layout";
}

export function resultPending(session: Reviewed): boolean {
  return session.review.kind === "recording" || session.review.kind === "run";
}

export function resultReview(session: Reviewed): ProductionReview | null {
  return resultPending(session) ? session.review : null;
}

export function withoutResult(session: Reviewed): ProductionReview {
  return resultPending(session) ? NO_REVIEW : session.review;
}
