export const DRAFT_BOUNDS = Object.freeze({
  minX: 0,
  maxX: 8000,
  minY: 0,
  maxY: 4000,
});

export type DraftNode = Readonly<{
  workflow: string;
  key: string;
  label: string;
  order: number;
  body: Readonly<Record<string, unknown>>;
}>;
export type DraftEdge = Readonly<{
  workflow: string;
  from: string;
  to: string;
  order: number;
  branch: "accept" | "reject" | null;
}>;
export type DraftPosition = Readonly<{ x: number; y: number }>;
export type DraftSnapshot = Readonly<{
  nodes: readonly DraftNode[];
  edges: readonly DraftEdge[];
  positions: Readonly<Record<string, DraftPosition>>;
}>;

export type DraftChangeSet = Readonly<{
  put: readonly DraftNode[];
  remove: readonly Readonly<{ workflow: string; key: string }>[];
  putEdges: readonly DraftEdge[];
  removeEdges: readonly Readonly<{
    workflow: string;
    from: string;
    to: string;
  }>[];
  positions: Readonly<Record<string, DraftPosition>>;
  moves: Readonly<
    Record<string, Readonly<{ from: DraftPosition; to: DraftPosition }>>
  >;
}>;

export function draftNodeId(workflow: string, key: string): string {
  return `${workflow}/${key}`;
}

export function draftEdgeId(
  workflow: string,
  from: string,
  to: string,
): string {
  return `${workflow}/${from}>${to}`;
}
