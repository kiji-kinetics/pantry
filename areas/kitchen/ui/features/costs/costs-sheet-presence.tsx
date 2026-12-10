import React from "react";
import { MousePointer2, Sparkles } from "lucide-react";
import {
  COLLABORATION_AGENT_COLORS,
  COLLABORATION_POINTER_IDLE_MS,
  type CollaborationAgentActivity,
  type CollaborationAgentColor,
} from "@kiji-kinetics/collaboration";
import type { CostsSheetTab } from "@kiji-kinetics/costs-sheet-crdt";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { CostsSheetPresence, CostsSheetView } from "./costs-sheet-client";
import { COSTS_MESSAGES, type CostsText } from "./costs-messages";
import { COSTS_CHAIN_MESSAGES } from "./costs-chain-messages";

const FIGMA_PRESENCE_PALETTE = [
  "#0d9488",
  "#e11d48",
  "#2563eb",
  "#d97706",
  "#7c3aed",
  "#16a34a",
  "#dc2626",
  "#0284c7",
] as const;

/** Each agent in its own colours, apart from the colours of people. */
function agentColor(
  activity: CollaborationAgentActivity,
): CollaborationAgentColor {
  return COLLABORATION_AGENT_COLORS[activity.agent.colorKey ?? "violet"];
}

export type CellPeerBadge = Readonly<{
  id: string;
  label: string;
  /** The line around the cell and the dot on the tab. */
  color: string;
  /** An agent's pastel tag: its fill and the ink on it. A person has none. */
  agent: CollaborationAgentColor | null;
}>;

export type PresenceIndex = Readonly<{
  colorBySession: ReadonlyMap<string, string>;
  peersByCell: ReadonlyMap<string, readonly CellPeerBadge[]>;
  peersByTab: Readonly<Record<CostsSheetTab, readonly CellPeerBadge[]>>;
}>;

export function buildPresenceIndex(
  participants: readonly CostsSheetPresence[],
  agents: readonly CollaborationAgentActivity[],
): PresenceIndex {
  const colorBySession = assignParticipantColors(participants);
  const peersByCell = new Map<string, CellPeerBadge[]>();
  const peersByTab: Record<CostsSheetTab, CellPeerBadge[]> = {
    margins: [],
    weekly: [],
    pricing: [],
    recipes: [],
    actuals: [],
    forecast: [],
    supplies: [],
  };

  for (const participant of participants) {
    if (participant.isSelf) continue;
    const color =
      colorBySession.get(participant.sessionId) ?? FIGMA_PRESENCE_PALETTE[0];
    const badge: CellPeerBadge = {
      id: participant.sessionId,
      label: participant.displayName,
      color,
      agent: null,
    };
    const selection = participant.selection;
    if (selection !== null) {
      peersByTab[selection.sheet].push(badge);
      if (selection.cellKey !== null) {
        const list = peersByCell.get(selection.cellKey) ?? [];
        list.push(badge);
        peersByCell.set(selection.cellKey, list);
      }
    }
  }

  for (const activity of agents) {
    const badge: CellPeerBadge = {
      id: `agent:${activity.operationId}`,
      label: activity.agent.displayName,
      color: agentColor(activity).line,
      agent: agentColor(activity),
    };
    const target = activity.target;
    if (target.length > 0) {
      const list = peersByCell.get(target) ?? [];
      list.push(badge);
      peersByCell.set(target, list);
      const sheet = inferSheetFromCellKey(target);
      if (sheet !== null) {
        peersByTab[sheet].push(badge);
      }
    }
  }

  return { colorBySession, peersByCell, peersByTab };
}

export function CostsPresenceBar(
  props: Readonly<{
    view: CostsSheetView;
    presence: PresenceIndex;
    unsavedCount?: number;
    onJumpToTab: (sheet: CostsSheetTab) => void;
    onRetry: () => void;
    actions?: React.ReactNode;
  }>,
): React.ReactNode {
  const { view, presence, unsavedCount = 0 } = props;
  const text = useMessages(COSTS_MESSAGES);
  const chain = useMessages(COSTS_CHAIN_MESSAGES);
  const words = text.presence;
  const statusLabel = syncStatusLabel(view, words);
  const liveCount = view.participants.length + view.agents.length;

  // In sync with nothing unsaved, the avatars say enough: the words stay for
  // a screen reader.
  const quiet =
    view.kind === "synced" && view.access !== "read" && unsavedCount === 0;
  const summaryText =
    unsavedCount > 0
      ? words.liveUnsaved(liveCount, unsavedCount)
      : liveCount > 1
        ? words.liveStatus(liveCount, statusLabel)
        : statusLabel;

  return (
    <div
      className="costs-header-actions"
      role="region"
      aria-label={words.region}
    >
      <div className="costs-presence-cluster">
        {liveCount > 0 && (
          <div className="costs-avatar-stack">
            {view.agents.map((activity) => (
              <span
                key={activity.operationId}
                className="costs-peer-avatar is-agent"
                style={{
                  backgroundColor: agentColor(activity).fill,
                  color: agentColor(activity).ink,
                }}
                title={words.editing(activity.agent.displayName)}
              >
                <Sparkles size={11} aria-hidden="true" />
              </span>
            ))}
            {view.participants.map((participant) => {
              const color = participant.isSelf
                ? "#18181b"
                : (presence.colorBySession.get(participant.sessionId) ??
                  FIGMA_PRESENCE_PALETTE[0]);
              const initials = avatarInitials(participant.displayName);
              const tabBadge =
                !participant.isSelf && participant.selection !== null
                  ? shortTabLabel(participant.selection.sheet, text, chain)
                  : null;
              const tooltip = participant.isSelf
                ? words.you(participant.displayName)
                : tabBadge !== null
                  ? words.jump(participant.displayName, tabBadge)
                  : participant.displayName;

              if (!participant.isSelf && participant.selection !== null) {
                const targetSheet = participant.selection.sheet;
                return (
                  <button
                    key={participant.sessionId}
                    type="button"
                    className="costs-peer-avatar is-clickable"
                    style={{ backgroundColor: color }}
                    title={tooltip}
                    aria-label={tooltip}
                    onClick={() => props.onJumpToTab(targetSheet)}
                  >
                    {initials}
                  </button>
                );
              }

              return (
                <span
                  key={participant.sessionId}
                  className="costs-peer-avatar"
                  style={{ backgroundColor: color }}
                  title={tooltip}
                >
                  {initials}
                </span>
              );
            })}
          </div>
        )}

        <span
          className="costs-presence-status"
          data-sync-state={view.kind}
          data-has-unsaved={unsavedCount > 0}
          data-quiet={quiet}
          title={view.kind === "failed" ? view.message : undefined}
        >
          <span className="costs-status-dot" aria-hidden="true" />
          <span className={quiet ? "crm-sr-only" : undefined}>
            {summaryText}
          </span>
        </span>

        {view.kind === "failed" && view.recovery === "retry" && (
          <button
            type="button"
            className="costs-retry-inline"
            onClick={props.onRetry}
          >
            {words.retry}
          </button>
        )}
      </div>

      {props.actions}
    </div>
  );
}

export function CostsTabPresenceDots(
  props: Readonly<{ peers: readonly CellPeerBadge[] }>,
): React.ReactNode {
  if (props.peers.length === 0) return null;
  return (
    <span className="costs-tab-peers" aria-hidden="true">
      {props.peers.slice(0, 4).map((peer) => (
        <span
          key={peer.id}
          className="costs-tab-peer-dot"
          style={{ backgroundColor: peer.color }}
          title={peer.label}
        />
      ))}
    </span>
  );
}

export function CostsMousePointerLayer(
  props: Readonly<{
    participants: readonly CostsSheetPresence[];
    colorBySession: ReadonlyMap<string, string>;
  }>,
): React.ReactNode {
  const [, setClock] = React.useState(Date.now);
  React.useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="costs-mouse-layer" aria-hidden="true">
      {props.participants.map((participant) => {
        const pointer = participant.pointer;
        if (
          participant.isSelf ||
          pointer === null ||
          Date.now() - pointer.updatedAt >= COLLABORATION_POINTER_IDLE_MS
        ) {
          return null;
        }
        const color =
          props.colorBySession.get(participant.sessionId) ??
          FIGMA_PRESENCE_PALETTE[0];
        const { x, y } = pointer.position;
        const flipLeft = x > 0.78 ? " label-left" : "";
        const flipAbove = y > 0.88 ? " label-above" : "";
        return (
          <span
            key={participant.sessionId}
            className={`costs-mouse-pointer${flipLeft}${flipAbove}`}
            style={{
              ...peerColorStyle(color, null),
              left: `${x * 100}%`,
              top: `${y * 100}%`,
            }}
          >
            <MousePointer2
              size={16}
              fill="currentColor"
              stroke="#ffffff"
              strokeWidth={1.7}
            />
            <span className="costs-mouse-name">{participant.displayName}</span>
          </span>
        );
      })}
    </div>
  );
}

export function CellPeerOutline(
  props: Readonly<{
    peers: readonly CellPeerBadge[] | undefined;
    below?: boolean;
  }>,
): React.ReactNode {
  const peers = props.peers;
  if (peers === undefined || peers.length === 0) return null;
  const primary = peers[0];
  if (primary === undefined) return null;
  const extraCount = peers.length - 1;
  const text =
    extraCount > 0 ? `${primary.label} +${extraCount}` : primary.label;

  return (
    <span
      className={`costs-cell-peer-tag${props.below === true ? " is-below" : ""}`}
      style={peerColorStyle(primary.color, primary.agent)}
      aria-hidden="true"
    >
      {primary.agent !== null && <Sparkles size={9.5} />}
      <span>{text}</span>
      {/* An agent also shows its cursor at the corner of the cell that it
          edits, as on the menu board canvas. */}
      {primary.agent !== null && (
        <span className="costs-cell-agent-cursor">
          <MousePointer2
            size={16}
            fill="currentColor"
            stroke={primary.agent.ink}
            strokeWidth={1.7}
          />
        </span>
      )}
    </span>
  );
}

export function peerCellStyle(
  peers: readonly CellPeerBadge[] | undefined,
): React.CSSProperties | undefined {
  const primary = peers?.[0];
  if (primary === undefined) return undefined;
  return peerColorStyle(primary.color, primary.agent);
}

function peerColorStyle(
  color: string,
  agent: CollaborationAgentColor | null,
): React.CSSProperties {
  if (agent === null) {
    return {
      ["--peer-color" as string]: color,
      ["--peer-tint" as string]: `${color}12`,
    };
  }
  return {
    ["--peer-color" as string]: color,
    ["--peer-tint" as string]: `color-mix(in srgb, ${agent.fill} 40%, transparent)`,
    ["--peer-fill" as string]: agent.fill,
    ["--peer-ink" as string]: agent.ink,
  };
}

function assignParticipantColors(
  participants: readonly CostsSheetPresence[],
): ReadonlyMap<string, string> {
  const ordered = [...participants].sort((a, b) =>
    a.sessionId.localeCompare(b.sessionId),
  );
  const usedIndices = new Set<number>();
  const map = new Map<string, string>();

  for (const participant of ordered) {
    let idx = hashString(participant.userId) % FIGMA_PRESENCE_PALETTE.length;
    for (let step = 0; step < FIGMA_PRESENCE_PALETTE.length; step += 1) {
      const candidate = (idx + step) % FIGMA_PRESENCE_PALETTE.length;
      if (!usedIndices.has(candidate)) {
        idx = candidate;
        usedIndices.add(candidate);
        break;
      }
    }
    map.set(
      participant.sessionId,
      FIGMA_PRESENCE_PALETTE[idx] ?? FIGMA_PRESENCE_PALETTE[0],
    );
  }
  return map;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (const ch of input) {
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  }
  return Math.abs(hash);
}

function avatarInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) {
    return (words[0] ?? "?").slice(0, 2).toUpperCase();
  }
  const first = words[0]?.[0] ?? "";
  const last = words[words.length - 1]?.[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

function syncStatusLabel(
  view: CostsSheetView,
  words: CostsText["presence"],
): string {
  switch (view.kind) {
    case "connecting":
      return words.status.connecting;
    case "reconnecting":
      return words.status.reconnecting;
    case "syncing":
      return words.status.syncing;
    case "synced":
      return view.access === "read"
        ? words.status.viewOnly
        : words.status.synced;
    case "failed":
      return words.status.paused;
  }
}

/** Where a person is: the stage, and the view when the stage has more than one. */
function shortTabLabel(
  sheet: CostsSheetTab,
  text: CostsText,
  chain: (typeof COSTS_CHAIN_MESSAGES)["en"],
): string {
  switch (sheet) {
    case "supplies":
      return chain.stages.ingredients;
    case "recipes":
      return chain.stages.recipes;
    case "margins":
    case "weekly":
    case "pricing":
      return text.withView(chain.stages.prices, chain.view[sheet]);
    case "actuals":
    case "forecast":
      return text.withView(chain.stages.profit, chain.view[sheet]);
  }
}

function inferSheetFromCellKey(cellKey: string): CostsSheetTab | null {
  if (cellKey.startsWith("supply:")) return "supplies";
  if (cellKey.startsWith("recipe:")) return "recipes";
  if (cellKey.startsWith("product:") && cellKey.endsWith(":sensitivity"))
    return "pricing";
  if (cellKey.startsWith("actuals:")) return "actuals";
  if (cellKey.startsWith("forecast:")) return "forecast";
  if (cellKey.startsWith("product:") && /:day:[0-6]$/u.test(cellKey))
    return "weekly";
  if (cellKey.startsWith("product:")) return "margins";
  return null;
}
