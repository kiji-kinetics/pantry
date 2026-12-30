import assert from "node:assert/strict";

const TICK_MICROSECONDS = 2000;
const GRID_MICROSECONDS = 32 * TICK_MICROSECONDS;

function reportsEvents(cell) {
  return (
    cell.hold !== "settled" &&
    (cell.attempt?.lifecycle === "running" ||
      cell.attempt?.lifecycle === "dispatched")
  );
}

export function assertSharedBarrier(view) {
  const grid =
    (Math.floor(view.time / GRID_MICROSECONDS) + 1) * GRID_MICROSECONDS;
  for (const cell of view.cells) {
    if (cell.hold === "settled") continue;
    assert.ok(
      cell.boundary >= view.time,
      "factory time never passes an evolving cell",
    );
    assert.ok(
      cell.boundary <= grid,
      "no cell computes past the next point of the shared grid",
    );
    if (cell.attempt !== null && cell.hold !== "unresolved") continue;
    for (const other of view.cells)
      if (other.id !== cell.id && reportsEvents(other))
        assert.ok(
          cell.boundary <= other.boundary + TICK_MICROSECONDS,
          "a resting cell never passes an event another cell may report",
        );
  }
}
