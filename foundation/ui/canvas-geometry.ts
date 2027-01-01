export type CanvasSize = Readonly<{ width: number; height: number }>;
export type CanvasRect = CanvasSize & Readonly<{ x: number; y: number }>;
type CanvasLimits = Readonly<{
  minimum: CanvasSize;
  normalize: (rect: CanvasRect) => CanvasRect;
}>;
const SNAP_DISTANCE = 8;
const GRID = 8;

export type Guide = Readonly<{ axis: "x" | "y"; at: number }>;

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const HANDLES: readonly Handle[] = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];

function targets(
  others: readonly CanvasRect[],
  board: CanvasSize,
): Readonly<{ x: number[]; y: number[] }> {
  const x = [0, board.width / 2, board.width];
  const y = [0, board.height / 2, board.height];
  for (const rect of others) {
    x.push(rect.x, rect.x + rect.width / 2, rect.x + rect.width);
    y.push(rect.y, rect.y + rect.height / 2, rect.y + rect.height);
  }
  return { x, y };
}

function nearest(
  edges: readonly number[],
  lines: readonly number[],
): Readonly<{ delta: number; at: number }> | null {
  let best: { delta: number; at: number } | null = null;
  for (const edge of edges)
    for (const line of lines) {
      const delta = line - edge;
      if (
        Math.abs(delta) <= SNAP_DISTANCE &&
        (best === null || Math.abs(delta) < Math.abs(best.delta))
      )
        best = { delta, at: line };
    }
  return best;
}

function toGrid(value: number): number {
  return Math.round(value / GRID) * GRID;
}

export function snapMove(
  box: CanvasRect,
  others: readonly CanvasRect[],
  board: CanvasSize,
  limits: CanvasLimits,
  free: boolean,
): Readonly<{ rect: CanvasRect; guides: readonly Guide[] }> {
  if (free) return { rect: limits.normalize(box), guides: [] };
  const lines = targets(others, board);
  const snapX = nearest(
    [box.x, box.x + box.width / 2, box.x + box.width],
    lines.x,
  );
  const snapY = nearest(
    [box.y, box.y + box.height / 2, box.y + box.height],
    lines.y,
  );
  const guides: Guide[] = [];
  if (snapX !== null) guides.push({ axis: "x", at: snapX.at });
  if (snapY !== null) guides.push({ axis: "y", at: snapY.at });
  return {
    rect: limits.normalize({
      ...box,
      x: snapX === null ? toGrid(box.x) : box.x + snapX.delta,
      y: snapY === null ? toGrid(box.y) : box.y + snapY.delta,
    }),
    guides,
  };
}

export function resizeRect(
  start: CanvasRect,
  handle: Handle,
  dx: number,
  dy: number,
  others: readonly CanvasRect[],
  board: CanvasSize,
  limits: CanvasLimits,
  modifiers: Readonly<{ free: boolean; keepRatio: boolean }>,
): Readonly<{ rect: CanvasRect; guides: readonly Guide[] }> {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (handle.includes("w")) left += dx;
  if (handle.includes("e")) right += dx;
  if (handle.includes("n")) top += dy;
  if (handle.includes("s")) bottom += dy;
  const guides: Guide[] = [];
  if (!modifiers.free) {
    const lines = targets(others, board);
    if (handle.includes("w")) left = snapEdge(left, "x", lines.x, guides);
    if (handle.includes("e")) right = snapEdge(right, "x", lines.x, guides);
    if (handle.includes("n")) top = snapEdge(top, "y", lines.y, guides);
    if (handle.includes("s")) bottom = snapEdge(bottom, "y", lines.y, guides);
  }
  if (right - left < limits.minimum.width) {
    if (handle.includes("w")) left = right - limits.minimum.width;
    else right = left + limits.minimum.width;
  }
  if (bottom - top < limits.minimum.height) {
    if (handle.includes("n")) top = bottom - limits.minimum.height;
    else bottom = top + limits.minimum.height;
  }
  if (modifiers.keepRatio && start.height > 0 && handle.length === 2) {
    const ratio = start.width / start.height;
    const width = right - left;
    const height = Math.max(limits.minimum.height, Math.round(width / ratio));
    if (handle.includes("n")) top = bottom - height;
    else bottom = top + height;
  }
  return {
    rect: limits.normalize({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    }),
    guides,
  };
}

function snapEdge(
  value: number,
  axis: Guide["axis"],
  lines: readonly number[],
  guides: Guide[],
): number {
  const snap = nearest([value], lines);
  if (!snap) return toGrid(value);
  guides.push({ axis, at: snap.at });
  return value + snap.delta;
}
