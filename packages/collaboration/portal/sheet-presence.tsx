import React from "react";
import { MousePointer2, Sparkles } from "lucide-react";
import {
  COLLABORATION_AGENT_COLORS,
  COLLABORATION_POINTER_IDLE_MS,
  type CollaborationAgentActivity,
  type CollaborationAgentColor,
} from "@kiji-kinetics/collaboration";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { ActionMenu } from "@kiji-kinetics/ui/action-menu";
import type { DocumentParticipant } from "./document-client";
import type { SheetFollower } from "./sheet-follow";
import { participantColor, participantColors } from "./participant-colors";
import type { PointerAnchorFinder } from "./pointer-tracker";
import "./sheet-presence.css";

const MESSAGES = defineMessages({
  en: {
    editing: (name: string) => `${name} · editing`,
    you: (name: string) => `${name} (you)`,
    jump: (name: string, place: string) => `${name} · ${place} (click to jump)`,
    at: (name: string, place: string) => `${name} · ${place}`,
    goTo: (place: string) => `Go to ${place}`,
    follow: (name: string) => `Follow ${name}`,
    liveUnsaved: (live: number, unsaved: number) =>
      `${live > 0 ? `${live} live · ` : ""}${unsaved} unsaved`,
    liveStatus: (live: number, status: string) => `${live} live · ${status}`,
    retry: "Retry",
    status: {
      connecting: "Connecting",
      reconnecting: "Reconnecting",
      syncing: "Syncing",
      viewOnly: "View only",
      synced: "Synced",
      paused: "Paused",
    },
  },
  ja: {
    editing: (name) => `${name} · 編集中`,
    you: (name) => `${name}（あなた）`,
    jump: (name, place) => `${name} · ${place}（クリックで移動）`,
    at: (name, place) => `${name} · ${place}`,
    goTo: (place) => `${place}へ移動`,
    follow: (name) => `${name}さんをフォロー`,
    liveUnsaved: (live, unsaved) =>
      `${live > 0 ? `${live}人が参加中 · ` : ""}未保存 ${unsaved}件`,
    liveStatus: (live, status) => `${live}人が参加中 · ${status}`,
    retry: "再試行",
    status: {
      connecting: "接続中",
      reconnecting: "再接続中",
      syncing: "同期中",
      viewOnly: "閲覧のみ",
      synced: "同期済み",
      paused: "一時停止",
    },
  },
});

export type SheetSelection<Sheet extends string = string> = Readonly<{
  sheet: Sheet;
  cellKey: string | null;
}>;

type SheetParticipant<Selection extends SheetSelection = SheetSelection> =
  DocumentParticipant<Selection>;

export type SheetPeer = Readonly<{
  id: string;
  label: string;
  color: string;
  agent: CollaborationAgentColor | null;
}>;

export type SheetPresence<Sheet extends string = string> = Readonly<{
  colorBySession: ReadonlyMap<string, string>;
  peersByCell: ReadonlyMap<string, readonly SheetPeer[]>;
  peersBySheet: ReadonlyMap<Sheet, readonly SheetPeer[]>;
}>;

const NO_PEERS: readonly SheetPeer[] = [];

export function buildSheetPresence<Sheet extends string>(
  participants: readonly SheetParticipant<SheetSelection<Sheet>>[],
  agents: readonly CollaborationAgentActivity[],
  agentSheet: (cellKey: string) => Sheet | null,
): SheetPresence<Sheet> {
  const colorBySession = participantColors(participants);
  const peersByCell = new Map<string, SheetPeer[]>();
  const peersBySheet = new Map<Sheet, SheetPeer[]>();
  const self = selfUserId(participants);

  for (const participant of participants) {
    const selection = participant.selection;
    if (participant.userId === self || selection === null) continue;
    const peer = personPeer(participant, colorBySession);
    append(peersBySheet, selection.sheet, peer);
    if (selection.cellKey !== null) {
      append(peersByCell, selection.cellKey, peer);
    }
  }

  for (const activity of agents) {
    if (activity.target.length === 0) continue;
    const color = agentColor(activity);
    const peer: SheetPeer = {
      id: `agent:${activity.operationId}`,
      label: activity.agent.displayName,
      color: color.line,
      agent: color,
    };
    append(peersByCell, activity.target, peer);
    const sheet = agentSheet(activity.target);
    if (sheet !== null) {
      append(peersBySheet, sheet, peer);
    }
  }

  return { colorBySession, peersByCell, peersBySheet };
}

function personPeer(
  participant: SheetParticipant,
  colorBySession: ReadonlyMap<string, string>,
): SheetPeer {
  return {
    id: participant.sessionId,
    label: participant.displayName,
    color: participantColor(colorBySession, participant.sessionId),
    agent: null,
  };
}

export function sheetSelectionMarks<Selection extends SheetSelection>(
  participants: readonly SheetParticipant<Selection>[],
  colorBySession: ReadonlyMap<string, string>,
  sheet: string,
): SheetCellMark[] {
  const self = selfUserId(participants);
  const peersByCell = new Map<string, SheetPeer[]>();
  for (const participant of participants) {
    const selection = participant.selection;
    if (
      participant.userId === self ||
      selection?.sheet !== sheet ||
      selection.cellKey === null
    )
      continue;
    append(
      peersByCell,
      selection.cellKey,
      personPeer(participant, colorBySession),
    );
  }
  return sheetCellMarks(peersByCell);
}

export function selfUserId(
  participants: readonly DocumentParticipant<unknown>[],
): string | null {
  return participants.find((participant) => participant.isSelf)?.userId ?? null;
}

export function sheetPeers<Sheet extends string>(
  presence: SheetPresence<Sheet>,
  sheet: Sheet,
): readonly SheetPeer[] {
  return presence.peersBySheet.get(sheet) ?? NO_PEERS;
}

function append<Key>(map: Map<Key, SheetPeer[]>, key: Key, peer: SheetPeer) {
  const list = map.get(key);
  if (list === undefined) map.set(key, [peer]);
  else list.push(peer);
}

function agentColor(
  activity: CollaborationAgentActivity,
): CollaborationAgentColor {
  return COLLABORATION_AGENT_COLORS[activity.agent.colorKey ?? "violet"];
}

type SheetSyncStatus = Readonly<{
  kind: "connecting" | "reconnecting" | "syncing" | "synced" | "failed";
  access: "read" | "edit";
  message?: string;
  canRetry?: boolean;
}>;

export function SheetPeople<Selection extends SheetSelection>(
  props: Readonly<{
    status: SheetSyncStatus;
    participants: readonly SheetParticipant<Selection>[];
    agents: readonly CollaborationAgentActivity[];
    colorBySession: ReadonlyMap<string, string>;
    unsavedCount?: number;
    placeLabel: (selection: Selection) => string;
    onJump: (participant: SheetParticipant<Selection>) => void;
    follower?: SheetFollower;
    onRetry: () => void;
  }>,
): React.ReactNode {
  const { status, agents, unsavedCount = 0 } = props;
  const words = useMessages(MESSAGES);
  const self = selfUserId(props.participants);
  const participants = props.participants.filter(
    (participant) => participant.isSelf || participant.userId !== self,
  );
  const statusLabel = syncStatusLabel(status, words.status);
  const liveCount = participants.length + agents.length;

  const quiet =
    status.kind === "synced" && status.access !== "read" && unsavedCount === 0;
  const summary =
    unsavedCount > 0
      ? words.liveUnsaved(liveCount, unsavedCount)
      : liveCount > 1
        ? words.liveStatus(liveCount, statusLabel)
        : statusLabel;

  return (
    <div className="sheet-people">
      {liveCount > 0 && (
        <div className="sheet-people-stack">
          {agents.map((activity) => (
            <span
              key={activity.operationId}
              className="sheet-peer-avatar is-agent"
              style={{
                backgroundColor: agentColor(activity).fill,
                color: agentColor(activity).ink,
              }}
              title={words.editing(activity.agent.displayName)}
            >
              <Sparkles size={11} aria-hidden="true" />
            </span>
          ))}
          {participants.map((participant) => {
            const initials = avatarInitials(participant.displayName);
            if (participant.isSelf) {
              return (
                <span
                  key={participant.sessionId}
                  className="sheet-peer-avatar"
                  style={{ backgroundColor: "#18181b" }}
                  title={words.you(participant.displayName)}
                >
                  {initials}
                </span>
              );
            }
            const color = participantColor(
              props.colorBySession,
              participant.sessionId,
            );
            const selection = participant.selection;
            if (selection === null) {
              return (
                <span
                  key={participant.sessionId}
                  className="sheet-peer-avatar"
                  style={{ backgroundColor: color }}
                  title={participant.displayName}
                >
                  {initials}
                </span>
              );
            }
            const place = props.placeLabel(selection);
            const follower = props.follower;
            if (follower !== undefined) {
              const label = words.at(participant.displayName, place);
              return (
                <ActionMenu
                  key={participant.sessionId}
                  label={label}
                  align="end"
                  trigger={
                    <button
                      type="button"
                      className="sheet-peer-avatar is-clickable"
                      style={{ backgroundColor: color }}
                      title={label}
                      aria-label={label}
                    >
                      {initials}
                    </button>
                  }
                  sections={[
                    {
                      id: "person",
                      items: [
                        {
                          id: "go",
                          label: words.goTo(place),
                          onSelect: () => props.onJump(participant),
                        },
                        {
                          id: "follow",
                          label: words.follow(participant.displayName),
                          onSelect: () =>
                            follower.follow(participant.sessionId),
                        },
                      ],
                    },
                  ]}
                />
              );
            }
            const tooltip = words.jump(participant.displayName, place);
            return (
              <button
                key={participant.sessionId}
                type="button"
                className="sheet-peer-avatar is-clickable"
                style={{ backgroundColor: color }}
                title={tooltip}
                aria-label={tooltip}
                onClick={() => props.onJump(participant)}
              >
                {initials}
              </button>
            );
          })}
        </div>
      )}

      <span
        className="sheet-people-status"
        data-sync-state={status.kind}
        data-has-unsaved={unsavedCount > 0}
        data-quiet={quiet}
        title={status.kind === "failed" ? status.message : undefined}
      >
        <span className="sheet-status-dot" aria-hidden="true" />
        <span className={quiet ? "crm-sr-only" : undefined}>{summary}</span>
      </span>

      {status.kind === "failed" && status.canRetry === true && (
        <button
          type="button"
          className="sheet-people-retry"
          onClick={props.onRetry}
        >
          {words.retry}
        </button>
      )}
    </div>
  );
}

export function SheetTabPeers(
  props: Readonly<{ peers: readonly SheetPeer[] }>,
): React.ReactNode {
  if (props.peers.length === 0) return null;
  return (
    <span className="sheet-tab-peers" aria-hidden="true">
      {props.peers.slice(0, 4).map((peer) => (
        <span
          key={peer.id}
          className="sheet-tab-peer-dot"
          style={{ backgroundColor: peer.color }}
          title={peer.label}
        />
      ))}
    </span>
  );
}

export function SheetCellPeerTag(
  props: Readonly<{
    peers: readonly SheetPeer[] | undefined;
    below?: boolean;
  }>,
): React.ReactNode {
  const primary = props.peers?.[0];
  if (props.peers === undefined || primary === undefined) return null;
  const extraCount = props.peers.length - 1;
  const text =
    extraCount > 0 ? `${primary.label} +${extraCount}` : primary.label;

  return (
    <span
      className={`sheet-cell-peer-tag${props.below === true ? " is-below" : ""}`}
      style={peerColorStyle(primary.color, primary.agent)}
      aria-hidden="true"
    >
      {primary.agent !== null && <Sparkles size={9.5} />}
      <span>{text}</span>
      {primary.agent !== null && (
        <span className="sheet-cell-agent-cursor">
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

export function sheetPeerCellStyle(
  peers: readonly SheetPeer[] | undefined,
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

export const sheetCellAnchor: PointerAnchorFinder = (target) => {
  if (!(target instanceof Element)) return null;
  const element = target.closest("[data-sheet-key]");
  const anchor = element?.getAttribute("data-sheet-key") ?? "";
  return element === null || anchor.length === 0 || anchor.length > 256
    ? null
    : { anchor, element };
};

function findSheetCell(
  surface: ParentNode,
  cellKey: string,
): HTMLElement | null {
  return surface.querySelector<HTMLElement>(
    `[data-sheet-key="${CSS.escape(cellKey)}"]`,
  );
}

export function SheetPointers<Selection extends SheetSelection>(
  props: Readonly<{
    participants: readonly SheetParticipant<Selection>[];
    colorBySession: ReadonlyMap<string, string>;
    sheet?: string;
    anchoredOnly?: boolean;
  }>,
): React.ReactNode {
  const layer = React.useRef<HTMLDivElement>(null);
  const [, setClock] = React.useState(Date.now);
  const now = Date.now();
  const self = selfUserId(props.participants);
  const shown = props.participants.filter((participant) => {
    const pointer = participant.pointer;
    if (
      participant.userId === self ||
      pointer === null ||
      now - pointer.updatedAt >= COLLABORATION_POINTER_IDLE_MS
    )
      return false;
    if (props.anchoredOnly === true && pointer.anchor === undefined)
      return false;
    if (props.sheet === undefined) return true;
    return participant.selection === null
      ? pointer.anchor !== undefined
      : participant.selection.sheet === props.sheet;
  });
  const live = shown.length > 0;
  React.useEffect(() => {
    if (!live) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [live]);

  useLayerPlaces(layer, placePointers);

  return (
    <div ref={layer} className="sheet-pointer-layer" aria-hidden="true">
      {shown.map((participant) => {
        const pointer = participant.pointer!;
        const color = participantColor(
          props.colorBySession,
          participant.sessionId,
        );
        return (
          <span
            key={participant.sessionId}
            className="sheet-pointer"
            data-pointer-session={participant.sessionId}
            data-pointer-x={pointer.position.x}
            data-pointer-y={pointer.position.y}
            data-pointer-anchor={pointer.anchor}
            style={peerColorStyle(color, null)}
          >
            <MousePointer2
              size={16}
              fill="currentColor"
              stroke="#ffffff"
              strokeWidth={1.7}
            />
            <span className="sheet-pointer-name">
              {participant.displayName}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function useLayerPlaces(
  layer: React.RefObject<HTMLDivElement | null>,
  place: (layer: HTMLElement, moved: boolean) => void,
): void {
  React.useLayoutEffect(() => {
    if (layer.current !== null) place(layer.current, true);
  });
  React.useEffect(() => {
    let frame: number | null = null;
    const now = () => {
      frame = null;
      if (layer.current !== null) place(layer.current, false);
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(now);
    };
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const surface = layer.current?.parentElement;
    const resized = new ResizeObserver(schedule);
    if (surface != null) resized.observe(surface);
    return () => {
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      resized.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [layer, place]);
}

export type SheetCellMark = Readonly<{
  id: string;
  key: string;
  group: boolean;
  color: string;
  label: string;
}>;

function sheetCellMarks(
  peersByCell: ReadonlyMap<string, readonly SheetPeer[]>,
): SheetCellMark[] {
  const marks: SheetCellMark[] = [];
  for (const [key, peers] of peersByCell) {
    const primary = peers[0];
    if (primary === undefined || primary.agent !== null) continue;
    marks.push({
      id: `cell:${key}`,
      key,
      group: false,
      color: primary.color,
      label:
        peers.length > 1
          ? `${primary.label} +${peers.length - 1}`
          : primary.label,
    });
  }
  return marks;
}

export function SheetCellMarks(
  props: Readonly<{ marks: readonly SheetCellMark[] }>,
): React.ReactNode {
  const layer = React.useRef<HTMLDivElement>(null);
  useLayerPlaces(layer, placeMarks);
  return (
    <div ref={layer} className="sheet-pointer-layer" aria-hidden="true">
      {props.marks.map((mark) => (
        <span
          key={mark.id}
          className={`sheet-cell-mark${mark.group ? " is-group" : ""}`}
          data-mark-key={mark.key}
          data-mark-group={mark.group}
          style={peerColorStyle(mark.color, null)}
          hidden
        >
          <span className="sheet-cell-mark-tag">{mark.label}</span>
        </span>
      ))}
    </div>
  );
}

function placeMarks(layer: HTMLElement): void {
  const surface = layer.parentElement;
  if (surface === null || layer.childElementCount === 0) return;
  const frame = layer.getBoundingClientRect();
  for (const node of layer.children) {
    if (!(node instanceof HTMLElement)) continue;
    const key = node.dataset.markKey ?? "";
    const cells =
      node.dataset.markGroup === "true"
        ? [
            ...surface.querySelectorAll<HTMLElement>(
              `[data-sheet-key^="${CSS.escape(key)}"]`,
            ),
          ]
        : [findSheetCell(surface, key)];
    let box: {
      left: number;
      top: number;
      right: number;
      bottom: number;
    } | null = null;
    for (const cell of cells) {
      const rect = cell === null ? null : visibleBox(cell, surface);
      if (rect === null) continue;
      box =
        box === null
          ? {
              left: rect.left,
              top: rect.top,
              right: rect.right,
              bottom: rect.bottom,
            }
          : {
              left: Math.min(box.left, rect.left),
              top: Math.min(box.top, rect.top),
              right: Math.max(box.right, rect.right),
              bottom: Math.max(box.bottom, rect.bottom),
            };
    }
    if (box === null) {
      node.hidden = true;
      continue;
    }
    node.hidden = false;
    node.style.transform = `translate(${box.left - frame.left}px, ${box.top - frame.top}px)`;
    node.style.width = `${box.right - box.left}px`;
    node.style.height = `${box.bottom - box.top}px`;
    node.dataset.labelAbove = String(
      box.bottom - frame.top > frame.height - 24,
    );
  }
}

function placePointers(layer: HTMLElement, glide: boolean): void {
  const surface = layer.parentElement;
  if (surface === null || layer.childElementCount === 0) return;
  const frame = layer.getBoundingClientRect();
  for (const node of layer.children) {
    if (!(node instanceof HTMLElement)) continue;
    const x = Number(node.dataset.pointerX);
    const y = Number(node.dataset.pointerY);
    const anchor = node.dataset.pointerAnchor;
    let left: number;
    let top: number;
    if (anchor === undefined) {
      left = x * frame.width;
      top = y * frame.height;
    } else {
      const cell = findSheetCell(surface, anchor);
      const point = cell === null ? null : visiblePoint(cell, x, y, surface);
      if (point === null) {
        node.hidden = true;
        delete node.dataset.placed;
        continue;
      }
      left = point.x - frame.left;
      top = point.y - frame.top;
    }
    if (!glide) delete node.dataset.placed;
    node.hidden = false;
    node.dataset.labelLeft = String(left > frame.width * 0.78);
    node.dataset.labelAbove = String(top > frame.height * 0.88);
    node.style.transform = `translate(${left}px, ${top}px)`;
    if (node.dataset.placed !== "true") {
      void node.offsetWidth;
      node.dataset.placed = "true";
    }
  }
}

type Box = { left: number; top: number; right: number; bottom: number };

function visiblePoint(
  cell: HTMLElement,
  x: number,
  y: number,
  surface: HTMLElement,
): Readonly<{ x: number; y: number }> | null {
  const rect = cell.getBoundingClientRect();
  const box = visibleBox(cell, surface);
  if (box === null) return null;
  const point = {
    x: rect.left + x * rect.width,
    y: rect.top + y * rect.height,
  };
  return point.x < box.left ||
    point.x > box.right ||
    point.y < box.top ||
    point.y > box.bottom
    ? null
    : point;
}

function visibleBox(cell: HTMLElement, surface: HTMLElement): Box | null {
  const rect = cell.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const box: Box = {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
  const clip = (edge: Box) => {
    box.left = Math.max(box.left, edge.left);
    box.top = Math.max(box.top, edge.top);
    box.right = Math.min(box.right, edge.right);
    box.bottom = Math.min(box.bottom, edge.bottom);
  };
  for (
    let parent = cell.parentElement;
    parent !== null && parent !== surface.parentElement;
    parent = parent.parentElement
  ) {
    const style = getComputedStyle(parent);
    if (style.overflowX === "visible" && style.overflowY === "visible")
      continue;
    clip(parent.getBoundingClientRect());
  }
  const table = cell.closest("table");
  const own = cell.closest("th, td");
  if (table !== null && own !== null && !own.closest("thead, tfoot")) {
    const head = table.tHead?.getBoundingClientRect();
    if (head !== undefined && head.height > 0)
      box.top = Math.max(box.top, head.bottom);
    const foot = table.tFoot?.getBoundingClientRect();
    if (foot !== undefined && foot.height > 0)
      box.bottom = Math.min(box.bottom, foot.top);
    if (own.getAttribute("data-pinned") !== "true")
      for (const pinned of own.parentElement?.querySelectorAll(
        ':scope > [data-pinned="true"]',
      ) ?? [])
        box.left = Math.max(box.left, pinned.getBoundingClientRect().right);
  }
  return box.right - box.left < 1 || box.bottom - box.top < 1 ? null : box;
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
  status: SheetSyncStatus,
  words: (typeof MESSAGES)["en"]["status"],
): string {
  switch (status.kind) {
    case "connecting":
      return words.connecting;
    case "reconnecting":
      return words.reconnecting;
    case "syncing":
      return words.syncing;
    case "synced":
      return status.access === "read" ? words.viewOnly : words.synced;
    case "failed":
      return words.paused;
  }
}
