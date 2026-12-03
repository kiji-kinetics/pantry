import type { CellId } from "./identity.ts";
import type { CellState, RunState } from "./state.ts";
import type { LogicalTime } from "./time.ts";

/**
 * Whether the cell's committed checkpoint is its real state at `time`, so
 * that a pause, a recovery or a save can take the run here.
 *
 * - No boundary change is prepared.
 * - The cell is at `time`, or a settled hold keeps one state through it.
 * - An operation that started has an accepted segment. The controller loads
 *   the operation at `start`, and its first segment names the checkpoint
 *   before the start, so the engine has no checkpoint of the state between.
 *   A continuation starts inside a restored world, which is its checkpoint.
 */
export function cellSettledAt(cell: CellState, time: LogicalTime): boolean {
  if (cell.prepared.length > 0) return false;
  const attempt = cell.attempt;
  if (
    attempt !== null &&
    attempt.lifecycle.kind === "running" &&
    attempt.origin.kind !== "continuation" &&
    attempt.segments.length === 0
  )
    return false;
  const boundary = cell.committed.boundary;
  return (
    boundary === time ||
    (cell.hold.kind === "settled" &&
      boundary <= time &&
      cell.hold.until >= time)
  );
}

/** The first cell that is not settled at the run's time, or null. */
export function unsettledCell(run: RunState): CellId | null {
  for (const cell of run.cells)
    if (!cellSettledAt(cell, run.position.time)) return cell.id;
  return null;
}
