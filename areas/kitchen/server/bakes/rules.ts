import type { Result } from "@kiji-kinetics/kernel/result";
import type { BakeDeciderRole } from "./records";
import type { BakeRunError } from "./run";

/**
 * The rules that the bake proposals (Plan 24 S1) and the hand bakes share: who
 * may act, how many pieces a shortfall asks for, and how a command refuses.
 */

export type BakeMemberRole = BakeDeciderRole | "viewer";

/** The person who asks for a bake command, with their role now. */
export type BakePerson = Readonly<{ userId: string; role: BakeMemberRole }>;

export type BakeCommandError = Readonly<{
  code:
    | "bake_level_missing"
    | "bake_level_by_hand"
    | "bake_recipe_missing"
    | "bake_quantity_required"
    | "bake_quantity_invalid"
    | "bake_proposal_taken"
    | "bake_proposal_active"
    | "bake_proposal_missing"
    | "bake_proposal_waiting"
    | "bake_proposal_not_approved"
    | "bake_role_insufficient"
    | "bake_reason_required"
    | "bake_oven_missing"
    | "bake_run_missing"
    | "bake_run_not_completed"
    | "bake_run_refused"
    | "bake_run_shadow"
    | "bake_hand_record_missing"
    | "bake_hand_record_taken"
    | "bake_hand_record_unsettled"
    /** Another bake of the product was recorded a moment ago. */
    | "bake_hand_record_recent"
    | "bake_hand_record_stale"
    | "bake_hand_record_ended"
    /** Commerce refused the stock change: the stock did not change. */
    | "bake_stock_refused"
    /** Nobody knows if the stock changed. The same request finishes it. */
    | "bake_stock_unavailable";
  message: string;
  /** With `bake_run_refused`: the state rule of the run that refused. */
  run?: BakeRunError["code"];
}>;

/** The most pieces of one bake. */
export const MAX_BAKE_PIECES = 10_000;

export function refuseBake(
  code: BakeCommandError["code"],
  message: string,
): Result<never, BakeCommandError> {
  return { ok: false, error: { code, message } };
}

export function mayDecideBakes(role: BakeMemberRole): role is BakeDeciderRole {
  return role === "owner" || role === "admin" || role === "operator";
}

/** The shortfall, rounded up to whole mould groups or trays. */
export function bakeQuantity(
  pieces: number,
  piecesPerGroup: number,
): Readonly<{ quantityPieces: number; mouldGroups: number }> {
  const mouldGroups = Math.max(1, Math.ceil(pieces / piecesPerGroup));
  return { quantityPieces: mouldGroups * piecesPerGroup, mouldGroups };
}

/**
 * The pieces that bring the counter back to its level: 0 at or above the
 * level, and null when the counter stock is not counted.
 */
export function toBakePieces(
  level: Readonly<{ levelPieces: number; piecesPerGroup: number }>,
  counterPieces: number | null,
): number | null {
  if (counterPieces === null) return null;
  const short = level.levelPieces - counterPieces;
  return short <= 0
    ? 0
    : bakeQuantity(short, level.piecesPerGroup).quantityPieces;
}
