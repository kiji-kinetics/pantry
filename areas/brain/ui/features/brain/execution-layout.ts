import type {
  CaseExecutionNode,
  CaseExecutionNodeKind,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

import {
  kindLabel,
  type CaseExecution,
} from "@kiji-kinetics/area-brain-contract/ui/features/brain/execution-model";

export type ExecutionStage =
  "request" | "assignment" | "work" | "proposal" | "decision" | "delivery";

const MESSAGES = defineMessages({
  en: { work: "Turn and tools", decision: "Approval and effect" },
  ja: { work: "ターンとツール", decision: "承認と処理" },
});

export function stageLabel(stage: ExecutionStage, language: Language): string {
  switch (stage) {
    case "request":
      return kindLabel("trigger", language);
    case "assignment":
    case "proposal":
    case "delivery":
      return kindLabel(stage, language);
    case "work":
    case "decision":
      return MESSAGES[language][stage];
    default:
      return assertNever(stage, "Unexpected value");
  }
}

const KIND_SLOT: Readonly<Record<CaseExecutionNodeKind, number>> = {
  trigger: 0,
  assignment: 1,
  turn: 2,
  attempt: 3,
  tool_operation: 3,
  proposal: 4,
  approval: 5,
  effect: 6,
  delivery: 7,
};

const SLOT_STAGE: readonly ExecutionStage[] = [
  "request",
  "assignment",
  "work",
  "work",
  "proposal",
  "decision",
  "decision",
  "delivery",
];

const SLOTS = SLOT_STAGE.length;

export const EXECUTION_NODE_WIDTH = 232;
export const EXECUTION_NODE_HEIGHT = 68;
const COLUMN_GAP = 72;
const ROW_GAP = 14;
const LANE_GAP = 36;
const HEADING_HEIGHT = 36;
const PADDING = 28;
const FAN_OUT_SPAN = 640;

type LaidOutNode = Readonly<{
  node: CaseExecutionNode;
  x: number;
  y: number;
  column: number;
  lane: number;
}>;

type ExecutionLane = Readonly<{
  lane: number;
  assignmentNodeId: string | null;
  top: number;
  height: number;
}>;

type StageHeading = Readonly<{
  stage: ExecutionStage;
  x: number;
  width: number;
}>;

type LaidOutEdge = Readonly<{
  key: string;
  from: string | null;
  to: string | null;
  path: string;
}>;

export type ExecutionFold = Readonly<{
  key: string;
  x: number;
  y: number;
  hidden: number;
  kind: CaseExecutionNodeKind | null;
}>;

const EXECUTION_STACK_LIMIT = 6;

export type ExecutionLayout = Readonly<{
  width: number;
  height: number;
  nodes: readonly LaidOutNode[];
  lanes: readonly ExecutionLane[];
  headings: readonly StageHeading[];
  edges: readonly LaidOutEdge[];
  folds: readonly ExecutionFold[];
  foldOf: ReadonlyMap<string, string>;
}>;

const EMPTY_LAYOUT: ExecutionLayout = {
  width: 0,
  height: 0,
  nodes: [],
  lanes: [],
  headings: [],
  edges: [],
  folds: [],
  foldOf: new Map(),
};

export function layoutExecution(
  execution: CaseExecution,
  unfolded: ReadonlySet<string> = new Set(),
): ExecutionLayout {
  if (execution.nodes.length === 0) return EMPTY_LAYOUT;
  const byId = new Map(execution.nodes.map((node) => [node.nodeId, node]));
  const incoming = new Map<string, CaseExecutionNode[]>();
  const outgoing = new Map<string, CaseExecutionNode[]>();
  for (const edge of execution.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (from === undefined || to === undefined) continue;
    incoming.set(to.nodeId, [...(incoming.get(to.nodeId) ?? []), from]);
    outgoing.set(from.nodeId, [...(outgoing.get(from.nodeId) ?? []), to]);
  }

  const passOf = new Map<string, number>();
  const visiting = new Set<string>();
  const pass = (node: CaseExecutionNode): number => {
    const known = passOf.get(node.nodeId);
    if (known !== undefined) return known;
    if (visiting.has(node.nodeId)) return 0;
    visiting.add(node.nodeId);
    let latest = 0;
    for (const source of incoming.get(node.nodeId) ?? [])
      latest = Math.max(
        latest,
        pass(source) + (KIND_SLOT[source.kind] >= KIND_SLOT[node.kind] ? 1 : 0),
      );
    visiting.delete(node.nodeId);
    passOf.set(node.nodeId, latest);
    return latest;
  };
  const slotOf = (node: CaseExecutionNode): number =>
    pass(node) * SLOTS + KIND_SLOT[node.kind];

  const assignments = execution.nodes.filter(
    (node) => node.kind === "assignment",
  );
  const laneOfAssignment = new Map(
    assignments.map((node, index) => [node.nodeId, index]),
  );
  const unlinkedLane = assignments.length;
  const nearestAssignment = (node: CaseExecutionNode): number | null => {
    const seen = new Set<string>([node.nodeId]);
    let frontier: readonly CaseExecutionNode[] = [node];
    while (frontier.length > 0) {
      const next: CaseExecutionNode[] = [];
      for (const current of frontier)
        for (const source of incoming.get(current.nodeId) ?? []) {
          if (seen.has(source.nodeId)) continue;
          seen.add(source.nodeId);
          const lane = laneOfAssignment.get(source.nodeId);
          if (lane !== undefined) return lane;
          next.push(source);
        }
      frontier = next;
    }
    return null;
  };
  const laneOf = (node: CaseExecutionNode): number => {
    const own = laneOfAssignment.get(node.nodeId);
    if (own !== undefined) return own;
    const before = nearestAssignment(node);
    if (before !== null) return before;
    if (node.kind === "trigger")
      for (const target of outgoing.get(node.nodeId) ?? []) {
        const lane = laneOfAssignment.get(target.nodeId);
        if (lane !== undefined) return lane;
      }
    return unlinkedLane;
  };

  const slots = [...new Set(execution.nodes.map(slotOf))].sort(
    (left, right) => left - right,
  );
  const columnOfSlot = new Map(slots.map((slot, index) => [slot, index]));
  const columnX = (column: number): number =>
    PADDING + column * (EXECUTION_NODE_WIDTH + COLUMN_GAP);

  type Cell = { lane: number; column: number; nodes: CaseExecutionNode[] };
  const cells = new Map<string, Cell>();
  for (const node of execution.nodes) {
    const lane = laneOf(node);
    const column = columnOfSlot.get(slotOf(node)) ?? 0;
    const key = `${String(lane)}:${String(column)}`;
    const cell = cells.get(key) ?? { lane, column, nodes: [] };
    cell.nodes.push(node);
    cells.set(key, cell);
  }
  type Stack = Cell & {
    key: string;
    shown: CaseExecutionNode[];
    hidden: CaseExecutionNode[];
    control: boolean;
  };
  const stacks: Stack[] = [...cells.entries()].map(([key, cell]) => {
    const long = cell.nodes.length > EXECUTION_STACK_LIMIT;
    const folded = long && !unfolded.has(key);
    const kept = folded ? EXECUTION_STACK_LIMIT - 1 : cell.nodes.length;
    return {
      ...cell,
      key,
      shown: cell.nodes.slice(0, kept),
      hidden: cell.nodes.slice(kept),
      control: long,
    };
  });
  const rowsOf = (stack: Stack): number =>
    stack.shown.length + (stack.control ? 1 : 0);
  const laneRows = new Map<number, number>();
  for (const stack of stacks)
    laneRows.set(
      stack.lane,
      Math.max(laneRows.get(stack.lane) ?? 1, rowsOf(stack)),
    );
  const stackHeight = (rows: number): number =>
    rows * EXECUTION_NODE_HEIGHT + (rows - 1) * ROW_GAP;

  const lanes: ExecutionLane[] = [];
  let top = PADDING + HEADING_HEIGHT;
  for (const lane of [...laneRows.keys()].sort((left, right) => left - right)) {
    const height = stackHeight(laneRows.get(lane) ?? 1);
    lanes.push({
      lane,
      assignmentNodeId: assignments[lane]?.nodeId ?? null,
      top,
      height,
    });
    top += height + LANE_GAP;
  }
  const laneAt = new Map(lanes.map((lane) => [lane.lane, lane]));

  const placed = new Map<string, LaidOutNode>();
  const folds: ExecutionFold[] = [];
  const foldOf = new Map<string, string>();
  for (const stack of stacks) {
    const lane = laneAt.get(stack.lane);
    if (lane === undefined) continue;
    const first = lane.top + (lane.height - stackHeight(rowsOf(stack))) / 2;
    const rowY = (row: number): number =>
      first + row * (EXECUTION_NODE_HEIGHT + ROW_GAP);
    stack.shown.forEach((node, row) => {
      placed.set(node.nodeId, {
        node,
        x: columnX(stack.column),
        y: rowY(row),
        column: stack.column,
        lane: stack.lane,
      });
    });
    if (!stack.control) continue;
    const kinds = new Set(stack.hidden.map((node) => node.kind));
    folds.push({
      key: stack.key,
      x: columnX(stack.column),
      y: rowY(stack.shown.length),
      hidden: stack.hidden.length,
      kind: kinds.size === 1 ? (stack.hidden[0]?.kind ?? null) : null,
    });
    for (const node of stack.hidden) foldOf.set(node.nodeId, stack.key);
  }
  const foldAt = new Map(folds.map((fold) => [fold.key, fold]));

  const centre = (entry: Readonly<{ y: number }>): number =>
    entry.y + EXECUTION_NODE_HEIGHT / 2;
  for (const cell of cells.values()) {
    const only = cell.nodes.length === 1 ? cell.nodes[0] : undefined;
    if (only === undefined || only.kind !== "trigger") continue;
    const alone = [...cells.values()].every(
      (other) => other === cell || other.column !== cell.column,
    );
    const entry = placed.get(only.nodeId);
    const targets = (outgoing.get(only.nodeId) ?? []).flatMap((target) => {
      const at = placed.get(target.nodeId);
      return at === undefined ? [] : [centre(at)];
    });
    if (!alone || entry === undefined || targets.length < 2) continue;
    if (Math.max(...targets) - Math.min(...targets) > FAN_OUT_SPAN) continue;
    const middle = targets.reduce((sum, y) => sum + y, 0) / targets.length;
    placed.set(only.nodeId, {
      ...entry,
      y: middle - EXECUTION_NODE_HEIGHT / 2,
    });
  }

  const headings: StageHeading[] = [];
  let open: {
    key: string;
    stage: ExecutionStage;
    from: number;
    to: number;
  } | null = null;
  const close = (): void => {
    if (open === null) return;
    headings.push({
      stage: open.stage,
      x: columnX(open.from),
      width: columnX(open.to) + EXECUTION_NODE_WIDTH - columnX(open.from),
    });
    open = null;
  };
  slots.forEach((slot, column) => {
    const stage = SLOT_STAGE[slot % SLOTS] ?? "work";
    const key = `${String(Math.floor(slot / SLOTS))}:${stage}`;
    if (open !== null && open.key === key) {
      open.to = column;
      return;
    }
    close();
    open = { key, stage, from: column, to: column };
  });
  close();

  const edges = new Map<string, LaidOutEdge>();
  const end = (
    nodeId: string,
  ): Readonly<{
    id: string | null;
    key: string;
    x: number;
    y: number;
  }> | null => {
    const node = placed.get(nodeId);
    if (node !== undefined)
      return { id: nodeId, key: nodeId, x: node.x, y: node.y };
    const fold = foldAt.get(foldOf.get(nodeId) ?? "");
    return fold === undefined
      ? null
      : { id: null, key: `fold:${fold.key}`, x: fold.x, y: fold.y };
  };
  for (const edge of execution.edges) {
    const from = end(edge.from);
    const to = end(edge.to);
    if (from === null || to === null || from.key === to.key) continue;
    const key = `${from.key}>${to.key}`;
    if (edges.has(key)) continue;
    const startX = from.x + EXECUTION_NODE_WIDTH;
    const startY = centre(from);
    const endX = to.x;
    const endY = centre(to);
    const bend = Math.max(24, (endX - startX) / 2);
    edges.set(key, {
      key,
      from: from.id,
      to: to.id,
      path: `M ${String(startX)} ${String(startY)} C ${String(startX + bend)} ${String(startY)}, ${String(endX - bend)} ${String(endY)}, ${String(endX)} ${String(endY)}`,
    });
  }

  const last = lanes.at(-1);
  return {
    width: columnX(slots.length - 1) + EXECUTION_NODE_WIDTH + PADDING,
    height: (last === undefined ? top : last.top + last.height) + PADDING,
    nodes: execution.nodes.flatMap((node) => {
      const entry = placed.get(node.nodeId);
      return entry === undefined ? [] : [entry];
    }),
    lanes,
    headings,
    edges: [...edges.values()],
    folds,
    foldOf,
  };
}
