import { cellPrepared } from "./cell-phase.ts";
import type { CellId } from "./identity.ts";
import type { CellState, RunState } from "./state.ts";
import type { LogicalTime } from "./time.ts";

export function cellSettledAt(cell: CellState, time: LogicalTime): boolean {
  if (cellPrepared(cell).length > 0) return false;
  const boundary = cell.committed.boundary;
  const phase = cell.phase;
  return (
    boundary === time ||
    (phase.kind === "held" && boundary <= time && phase.hold.until >= time)
  );
}

export function unsettledCell(run: RunState): CellId | null {
  for (const cell of run.cells)
    if (!cellSettledAt(cell, run.position.time)) return cell.id;
  return null;
}
