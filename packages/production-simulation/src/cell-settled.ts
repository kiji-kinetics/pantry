import { cellPrepared } from "./cell-phase.ts";
import type { CellId } from "./identity.ts";
import type { CellState, RunState } from "./state.ts";
import type { LogicalTime } from "./time.ts";

/**
 * Whether the cell has real state at `time`, so that a pause, a recovery or
 * a save can take the run here.
 *
 * - No boundary change is prepared.
 * - The cell is at `time`, or a settled hold keeps one state through it.
 *
 * A started cell is settled: its controller differs from `committed` only by
 * the loaded operation, and a save takes the controller's state
 * (`loadedCell`).
 */
export function cellSettledAt(cell: CellState, time: LogicalTime): boolean {
  if (cellPrepared(cell).length > 0) return false;
  const boundary = cell.committed.boundary;
  const phase = cell.phase;
  return (
    boundary === time ||
    (phase.kind === "held" && boundary <= time && phase.hold.until >= time)
  );
}

/** The first cell that is not settled at the run's time, or null. */
export function unsettledCell(run: RunState): CellId | null {
  for (const cell of run.cells)
    if (!cellSettledAt(cell, run.position.time)) return cell.id;
  return null;
}
