// The one review of a production session (Refactor 18, step 6). A session
// shows at most one review: a recording candidate, a saved run to open, a
// rehearsal change, a production replacement or a rack layout. Opening a
// review closes the one before it.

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
      // A native loading or retrieval result carries the state its successor
      // resumes from.
      handoff: NativeContinuation | null;
    }>
  | Readonly<{ kind: "run"; review: WorkspaceRunReview }>
  | Readonly<{ kind: "rehearsal"; review: PreparedRehearsalReview }>
  | Readonly<{ kind: "replacement"; review: PreparedProductionReplacement }>
  // A reviewed rack translation for one rehearsal tray's first request.
  | Readonly<{ kind: "layout"; operationId: string; review: RackLayoutReview }>
>;

export type RecordingCandidate = Variant<ProductionReview, "recording">;

/** A recording candidate or a saved run: a result that waits for a decision. */
export type ResultReview =
  RecordingCandidate | Variant<ProductionReview, "run">;

export const NO_REVIEW: ProductionReview = { kind: "none" };

type Reviewed = Readonly<{ review: ProductionReview }>;

/** The recording candidate on review, or null. */
export function recordingCandidate(
  session: Reviewed,
): RecordingCandidate | null {
  return session.review.kind === "recording" ? session.review : null;
}

/** The saved run on review, or null. */
export function runReview(session: Reviewed): WorkspaceRunReview | null {
  return session.review.kind === "run" ? session.review.review : null;
}

/** The rehearsal change on review, or null. */
export function rehearsalReview(
  session: Reviewed,
): PreparedRehearsalReview | null {
  return session.review.kind === "rehearsal" ? session.review.review : null;
}

/** The production replacement on review, or null. */
export function replacementReview(
  session: Reviewed,
): PreparedProductionReplacement | null {
  return session.review.kind === "replacement" ? session.review.review : null;
}

/** The rack layout on review, or null. */
export function layoutReview(
  session: Reviewed,
): Readonly<{ operationId: string; review: RackLayoutReview }> | null {
  return session.review.kind === "layout"
    ? { operationId: session.review.operationId, review: session.review.review }
    : null;
}

/**
 * True while a review waits for a decision: a candidate, a saved run, a
 * rehearsal change or a replacement. A rack layout review does not stop the
 * other work of the session.
 */
export function reviewBlocks(session: Reviewed): boolean {
  return session.review.kind !== "none" && session.review.kind !== "layout";
}

/** True while a recording candidate or a saved run waits for a decision. */
export function resultPending(session: Reviewed): boolean {
  return session.review.kind === "recording" || session.review.kind === "run";
}

/** The recording candidate or saved run on review, or null. */
export function resultReview(session: Reviewed): ProductionReview | null {
  return resultPending(session) ? session.review : null;
}

/** The review without a recording candidate or a saved run. */
export function withoutResult(session: Reviewed): ProductionReview {
  return resultPending(session) ? NO_REVIEW : session.review;
}
