import React from "react";
import { Crosshair, MousePointer2, Sparkles, TextCursor, type LucideIcon } from "lucide-react";
import type {
  CollaborationAgentAction,
  CollaborationAgentActivity,
  CollaborationAgentColorKey,
} from "@kiji-kinetics/collaboration";
import type { MenuBoardElement, MenuBoardRect } from "@kiji-kinetics/menu-board-crdt/board";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";
import "./canvas-agents.css";

export type CanvasAgentMark = Readonly<{
  key: string;
  sessionId: string;
  name: string;
  color: CollaborationAgentColorKey;
  action: CollaborationAgentAction;
  target: MenuBoardRect | null;
  outlines: readonly Readonly<{ elementId: string; rect: MenuBoardRect }>[];
  label: string;
}>;

const MESSAGES = defineMessages({
  en: {
    actions: {
      create: (target: string) => `placing ${target}`,
      move: (target: string) => `moving ${target}`,
      resize: (target: string) => `resizing ${target}`,
      text: (target: string) => `writing ${target}`,
      style: (target: string) => `styling ${target}`,
      remove: (target: string) => `removing ${target}`,
      comment: (target: string) => `commenting on ${target}`,
      history: (target: string) => `changing the history of ${target}`,
    } satisfies Record<
      CollaborationAgentAction["kind"],
      (target: string) => string
    >,
    targets: {
      text: "a text",
      element: "an element",
      menuName: "the menu's name",
      menu: "the menu",
    },
    generating: "Generating …",
    status: (marks: readonly Readonly<{ name: string; label: string }>[]) =>
      marks.map((mark) => `${mark.name}, AI agent: ${mark.label}.`).join(" "),
  },
  ja: {
    actions: {
      create: (target) => `${target}を配置中`,
      move: (target) => `${target}を移動中`,
      resize: (target) => `${target}のサイズを変更中`,
      text: (target) => `${target}を入力中`,
      style: (target) => `${target}のスタイルを変更中`,
      remove: (target) => `${target}を削除中`,
      comment: (target) => `${target}にコメント中`,
      history: (target) => `${target}の履歴を変更中`,
    },
    targets: {
      text: "テキスト",
      element: "要素",
      menuName: "メニュー名",
      menu: "メニュー",
    },
    generating: "生成中…",
    status: (marks) =>
      marks
        .map((mark) => `${mark.name}（AIエージェント）：${mark.label}。`)
        .join(""),
  },
});

const CURSORS: Readonly<Record<CollaborationAgentAction["kind"], LucideIcon>> = {
  create: Crosshair,
  move: MousePointer2,
  resize: Crosshair,
  text: TextCursor,
  style: MousePointer2,
  remove: MousePointer2,
  comment: MousePointer2,
  history: MousePointer2,
};

export function canvasAgentMarks(
  activities: readonly CollaborationAgentActivity[],
  elements: readonly MenuBoardElement[],
  rects: ReadonlyMap<string, MenuBoardRect>,
  language: Language,
): CanvasAgentMark[] {
  const messages = MESSAGES[language];
  const names = MENU_BOARD_MESSAGES[language].elementNames;
  return activities.flatMap((activity) => {
    const action = activity.action;
    if (action === undefined) return [];
    const outlines = action.elementIds.flatMap((elementId) => {
      const rect = rects.get(elementId);
      return rect === undefined ? [] : [{ elementId, rect }];
    });
    const main = action.elementIds[0];
    const target = (main === undefined ? undefined : rects.get(main)) ??
      (action.kind === "create" ? action.rect : null);
    if (target === null && action.elementIds.length > 0) return [];
    const element = main === undefined ? undefined : elements.find((candidate) => candidate.id === main);
    return [{
      key: JSON.stringify([activity.agent.sessionId, activity.operationId]),
      sessionId: activity.agent.sessionId,
      name: activity.agent.displayName,
      color: activity.agent.colorKey ?? "violet",
      action,
      target,
      outlines,
      label: messages.actions[action.kind](targetName(action, element, names, messages.targets)),
    }];
  });
}

function targetName(
  action: CollaborationAgentAction,
  element: MenuBoardElement | undefined,
  names: Readonly<Record<MenuBoardElement["kind"], string>>,
  targets: (typeof MESSAGES)["en"]["targets"],
): string {
  if (action.elementIds.length === 0 && action.kind === "create")
    return action.field === "text" ? targets.text : targets.element;
  if (action.elementIds.length === 0) return action.field === "title" ? targets.menuName : targets.menu;
  if (element === undefined) return action.field === "text" ? targets.text : targets.element;
  const detail = elementDetail(element).trim();
  const name = detail.length === 0 ? names[element.kind] : detail;
  return name.length > 28 ? `${name.slice(0, 27)}…` : name;
}

function elementDetail(element: MenuBoardElement): string {
  switch (element.kind) {
    case "heading":
    case "order_qr":
    case "pickup_codes":
    case "contents":
    case "strip":
      return element.title;
    case "text":
      return element.text;
    case "featured":
      return element.label;
    case "section":
    case "image":
    case "stack":
      return "";
    default:
      return element satisfies never;
  }
}

export function CanvasAgents(props: Readonly<{
  marks: readonly CanvasAgentMark[];
  scale: number;
}>): React.ReactNode {
  const inverse = props.scale === 0 ? 1 : 1 / props.scale;
  const leaving = useLeavingMarks(props.marks);
  return [...props.marks.map((mark) => [mark, false] as const), ...leaving.map((mark) => [mark, true] as const)]
    .map(([mark, gone]) => <div
      key={mark.key}
      className="menu-canvas-agent-mark"
      data-agent-color={mark.color}
      data-leaving={gone ? "true" : undefined}
    >
      {mark.outlines.map((outline) => <div
        key={outline.elementId}
        className="menu-canvas-agent-outline"
        data-agent-color={mark.color}
        data-state={mark.action.state}
        data-element-id={outline.elementId}
        style={rectStyle(outline.rect, inverse)}
      />)}
      <GhostBox mark={mark} inverse={inverse} />
      <DraftText mark={mark} inverse={inverse} />
      <AgentCursor mark={mark} inverse={inverse} />
    </div>);
}

function GhostBox(props: Readonly<{ mark: CanvasAgentMark; inverse: number }>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { mark } = props;
  const rect = ghostRect(mark);
  if (rect === null) return null;
  const created = mark.action.kind === "create";
  const text = created ? mark.action.text : undefined;
  return <div
    className="menu-canvas-agent-ghost"
    data-agent-color={mark.color}
    data-kind={mark.action.kind}
    data-agent-ghost={mark.name}
    style={{ ...rectStyle(rect, props.inverse), "--agent-text": `${textSize(rect)}px` } as React.CSSProperties}
  >
    {text === undefined || text.length === 0
      ? created ? <span className="menu-canvas-agent-generating" style={{ transform: `scale(${props.inverse})` }}>
        <Sparkles size={12} aria-hidden="true" />
        {messages.generating}
      </span> : null
      : <DraftLetters text={text} />}
  </div>;
}

function ghostRect(mark: CanvasAgentMark): MenuBoardRect | null {
  const action = mark.action;
  if (action.state !== "pending" || action.rect === null) return null;
  if (action.kind === "create") return mark.outlines.length === 0 ? action.rect : null;
  if (action.kind !== "move" && action.kind !== "resize") return null;
  const target = mark.target;
  return target !== null && sameRect(target, action.rect) ? null : action.rect;
}

function DraftText(props: Readonly<{ mark: CanvasAgentMark; inverse: number }>): React.ReactNode {
  const { mark } = props;
  const text = mark.action.text;
  if (mark.action.kind !== "text" || mark.action.state !== "pending" || text === undefined || mark.target === null)
    return null;
  return <div
    className="menu-canvas-agent-draft"
    data-agent-color={mark.color}
    data-agent-draft={mark.name}
    style={{ ...rectStyle(mark.target, props.inverse), "--agent-text": `${textSize(mark.target)}px` } as React.CSSProperties}
  >
    <DraftLetters text={text} />
  </div>;
}

function DraftLetters(props: Readonly<{ text: string }>): React.ReactNode {
  return <p className="menu-canvas-agent-letters">
    {props.text}
    <span className="menu-canvas-agent-caret" aria-hidden="true" />
  </p>;
}

function textSize(rect: MenuBoardRect): number {
  return Math.round(Math.max(18, Math.min(44, rect.height * 0.32)));
}

function sameRect(first: MenuBoardRect, second: MenuBoardRect): boolean {
  return first.x === second.x && first.y === second.y &&
    first.width === second.width && first.height === second.height;
}

const LEAVE_MS = 320;

function useLeavingMarks(marks: readonly CanvasAgentMark[]): readonly CanvasAgentMark[] {
  const [leaving, setLeaving] = React.useState<readonly CanvasAgentMark[]>([]);
  const last = React.useRef<readonly CanvasAgentMark[]>([]);
  const timers = React.useRef(new Set<ReturnType<typeof setTimeout>>());
  React.useEffect(() => () => {
    for (const timer of timers.current) clearTimeout(timer);
  }, []);
  const signature = marks.map((mark) => `${mark.key}:${mark.action.state}`).join("|");
  React.useEffect(() => {
    const shown = new Set(marks.map((mark) => mark.key));
    const agents = new Set(marks.map((mark) => mark.sessionId));
    const gone = last.current.filter((mark) =>
      !shown.has(mark.key) && mark.action.state === "pending" && !agents.has(mark.sessionId));
    last.current = marks;
    setLeaving((before) => {
      const kept = before.filter((mark) => !shown.has(mark.key) && !agents.has(mark.sessionId));
      return gone.length === 0 && kept.length === before.length ? before : [...kept, ...gone];
    });
    if (gone.length === 0) return;
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setLeaving((before) => before.filter((mark) => !gone.includes(mark)));
    }, LEAVE_MS);
    timers.current.add(timer);
  }, [signature]);
  return leaving;
}

export function useAgentMotion(
  root: React.RefObject<HTMLElement | null>,
  marks: readonly CanvasAgentMark[],
  rects: ReadonlyMap<string, MenuBoardRect>,
  ownDrag: Readonly<{ has(elementId: string): boolean }>,
): void {
  const previous = React.useRef<ReadonlyMap<string, MenuBoardRect>>(new Map());
  React.useLayoutEffect(() => {
    const before = previous.current;
    previous.current = rects;
    const named = new Set(marks
      .filter((mark) => mark.action.kind === "move" || mark.action.kind === "resize")
      .flatMap((mark) => mark.action.elementIds));
    if (named.size === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const id of named) {
      const from = before.get(id);
      const to = rects.get(id);
      if (from === undefined || to === undefined || sameRect(from, to) || ownDrag.has(id)) continue;
      const node = root.current?.querySelector(`.menu-board-canvas-element[data-element-id="${CSS.escape(id)}"]`);
      if (!(node instanceof HTMLElement) || typeof node.animate !== "function") continue;
      node.animate([boxFrame(from), boxFrame(to)], { duration: AGENT_MOVE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    }
  });
}

const AGENT_MOVE_MS = 240;

function boxFrame(rect: MenuBoardRect): Keyframe {
  return { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` };
}

function AgentCursor(props: Readonly<{ mark: CanvasAgentMark; inverse: number }>): React.ReactNode {
  const { mark } = props;
  const Icon = CURSORS[mark.action.kind];
  const at = cursorPoint(mark.action, mark.target);
  const size = sizeBadge(mark.action, mark.target);
  return <div
    className="menu-canvas-agent"
    data-agent-color={mark.color}
    data-kind={mark.action.kind}
    data-state={mark.action.state}
    data-agent={mark.name}
    style={{ left: at.x, top: at.y, transform: `scale(${props.inverse})` }}
  >
    <Icon className="menu-canvas-agent-pointer" size={22} strokeWidth={mark.action.kind === "move" ? 1.5 : 2.25} aria-hidden="true" />
    <span className="menu-canvas-agent-tag">
      <span className="menu-canvas-agent-name">
        <Sparkles size={12} aria-hidden="true" />
        <span className="menu-canvas-agent-ai">AI</span>
        {mark.name}
      </span>
      <span className="menu-canvas-agent-action">{mark.label}</span>
      {size === null ? null : <span className="menu-canvas-agent-size">{size}</span>}
    </span>
  </div>;
}

function cursorPoint(action: CollaborationAgentAction, target: MenuBoardRect | null): Readonly<{ x: number; y: number }> {
  if (target === null) return { x: 0, y: 0 };
  const rect = action.kind === "resize" && action.rect !== null ? action.rect : target;
  switch (action.kind) {
    case "create":
    case "resize":
      return { x: rect.x + rect.width, y: rect.y + rect.height };
    case "text":
      return { x: rect.x, y: rect.y + Math.min(rect.height / 2, 40) };
    default:
      return { x: rect.x, y: rect.y };
  }
}

function sizeBadge(action: CollaborationAgentAction, target: MenuBoardRect | null): string | null {
  if (action.kind !== "create" && action.kind !== "move" && action.kind !== "resize") return null;
  const rect = action.rect ?? target;
  return rect === null ? null : `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
}

function rectStyle(rect: MenuBoardRect, inverse: number): React.CSSProperties {
  return {
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
    "--agent-line": `${Math.max(2, 3 * inverse)}px`,
  } as React.CSSProperties;
}

export function agentsOnElement(marks: readonly CanvasAgentMark[], elementId: string): CanvasAgentMark[] {
  return marks.filter((mark) => mark.action.elementIds.includes(elementId));
}

export function CanvasAgentStatus(props: Readonly<{ marks: readonly CanvasAgentMark[] }>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return <p className="visually-hidden" role="status">
    {messages.status(props.marks)}
  </p>;
}
