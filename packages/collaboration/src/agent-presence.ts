import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { isShortProtocolText, COLLABORATION_SOCKET_LIMIT } from "./wire.ts";

export const COLLABORATION_AGENT_COLOR_KEYS = [
  "violet",
  "teal",
  "gold",
] as const;
export type CollaborationAgentColorKey =
  (typeof COLLABORATION_AGENT_COLOR_KEYS)[number];

export type CollaborationAgentColor = Readonly<{
  fill: string;
  line: string;
  ink: string;
}>;

function agentColor(key: CollaborationAgentColorKey): CollaborationAgentColor {
  return {
    fill: `var(--pantry-agent-${key}-fill)`,
    line: `var(--pantry-agent-${key}-line)`,
    ink: `var(--pantry-agent-${key}-ink)`,
  };
}

export const COLLABORATION_AGENT_COLORS: Readonly<
  Record<CollaborationAgentColorKey, CollaborationAgentColor>
> = {
  violet: agentColor("violet"),
  teal: agentColor("teal"),
  gold: agentColor("gold"),
};

export type CollaborationAgent = Readonly<{
  sessionId: string;
  displayName: string;
  colorKey?: CollaborationAgentColorKey;
}>;

type CollaborationAgentActionKind =
  | "create"
  | "move"
  | "resize"
  | "text"
  | "style"
  | "remove"
  | "comment"
  | "history";

type CollaborationAgentRect = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export type CollaborationAgentAction = Readonly<{
  kind: CollaborationAgentActionKind;
  elementIds: readonly string[];
  rect: CollaborationAgentRect | null;
  field: string | null;
  state: "pending" | "applied";
  text?: string;
}>;

export type CollaborationAgentActivity = Readonly<{
  agent: CollaborationAgent;
  operationId: string;
  target: string;
  action?: CollaborationAgentAction;
}>;

export const COLLABORATION_AGENT_ACTION_ELEMENTS = 12;
const COLLABORATION_AGENT_ACTION_BYTES = 900;
export const COLLABORATION_AGENT_DRAFT_TEXT_LIMIT = 280;
const ACTION_KINDS: ReadonlySet<string> = new Set<CollaborationAgentActionKind>(
  ["create", "move", "resize", "text", "style", "remove", "comment", "history"],
);
const COLOR_KEYS: ReadonlySet<string> = new Set(COLLABORATION_AGENT_COLOR_KEYS);
const RECT_LIMIT = 100_000;

export function isCollaborationAgentActivities(
  value: unknown,
): value is readonly CollaborationAgentActivity[] {
  if (!Array.isArray(value) || value.length > COLLABORATION_SOCKET_LIMIT)
    return false;
  const keys = new Set<string>();
  for (const item of value) {
    if (
      !isRecord(item) ||
      !(
        hasExactKeys(item, ["agent", "operationId", "target"]) ||
        (hasExactKeys(item, ["agent", "operationId", "target", "action"]) &&
          isCollaborationAgentAction(item.action))
      ) ||
      !isCollaborationAgent(item.agent) ||
      !isShortProtocolText(item.operationId) ||
      !isShortProtocolText(item.target)
    )
      return false;
    const key = JSON.stringify([item.agent.sessionId, item.operationId]);
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

function isCollaborationAgent(value: unknown): value is CollaborationAgent {
  return (
    isRecord(value) &&
    (hasExactKeys(value, ["sessionId", "displayName"]) ||
      (hasExactKeys(value, ["sessionId", "displayName", "colorKey"]) &&
        typeof value.colorKey === "string" &&
        COLOR_KEYS.has(value.colorKey))) &&
    isShortProtocolText(value.sessionId) &&
    isShortProtocolText(value.displayName)
  );
}

export function isCollaborationAgentAction(
  value: unknown,
): value is CollaborationAgentAction {
  if (!isRecord(value)) return false;
  const keys = ["kind", "elementIds", "rect", "field", "state"];
  const withText = Object.hasOwn(value, "text");
  if (!hasExactKeys(value, withText ? [...keys, "text"] : keys)) return false;
  const { text, ...rest } = value;
  return (
    typeof value.kind === "string" &&
    ACTION_KINDS.has(value.kind) &&
    Array.isArray(value.elementIds) &&
    value.elementIds.length <= COLLABORATION_AGENT_ACTION_ELEMENTS &&
    value.elementIds.every(isShortProtocolText) &&
    new Set(value.elementIds).size === value.elementIds.length &&
    (value.rect === null || isAgentRect(value.rect)) &&
    (value.field === null || isShortProtocolText(value.field)) &&
    (value.state === "pending" || value.state === "applied") &&
    (!withText ||
      (typeof text === "string" &&
        [...text].length <= COLLABORATION_AGENT_DRAFT_TEXT_LIMIT)) &&
    new TextEncoder().encode(JSON.stringify(rest)).byteLength <=
      COLLABORATION_AGENT_ACTION_BYTES
  );
}

function isAgentRect(value: unknown): value is CollaborationAgentRect {
  if (!isRecord(value) || !hasExactKeys(value, ["x", "y", "width", "height"]))
    return false;
  return [value.x, value.y, value.width, value.height].every(
    (part) =>
      typeof part === "number" &&
      Number.isFinite(part) &&
      Math.abs(part) <= RECT_LIMIT,
  );
}
