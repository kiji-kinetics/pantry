import { COLLABORATION_AGENT_DRAFT_TEXT_LIMIT } from "@kiji-kinetics/collaboration";
import type { MenuBoardRect } from "@kiji-kinetics/menu-board-crdt/board";
import type { MenuBoardDraftEdit } from "../../actors/menu-board-agent-action";

const DRAFT_KINDS: ReadonlySet<string> = new Set([
  "add_text",
  "set_text",
  "place_on_canvas",
]);

export function draftChange(
  args: Readonly<Record<string, unknown>>,
): Readonly<{ index: number; draft: MenuBoardDraftEdit }> | null {
  const edits = args.edits;
  if (!Array.isArray(edits) || edits.length === 0) return null;
  const index = edits.length - 1;
  const last: unknown = edits[index];
  if (typeof last !== "object" || last === null || Array.isArray(last))
    return null;
  const draft = draftEdit(last as Readonly<Record<string, unknown>>);
  return draft === null ? null : { index, draft };
}

function draftEdit(
  args: Readonly<Record<string, unknown>>,
): MenuBoardDraftEdit | null {
  const kind = args.kind;
  if (typeof kind !== "string" || !DRAFT_KINDS.has(kind)) return null;
  const text = typeof args.text === "string" ? args.text : null;
  return {
    kind: kind as MenuBoardDraftEdit["kind"],
    elementId: typeof args.elementId === "string" ? args.elementId : null,
    prop: typeof args.prop === "string" ? args.prop : null,
    text:
      text === null
        ? null
        : [...text].slice(0, COLLABORATION_AGENT_DRAFT_TEXT_LIMIT).join(""),
    rect: draftRect(args),
  };
}

export function draftBoardId(
  args: Readonly<Record<string, unknown>>,
  complete: boolean,
): string | null {
  const boardId = args.boardId;
  if (typeof boardId !== "string" || boardId === "") return null;
  const fields = Object.keys(args);
  return complete || fields.indexOf("boardId") < fields.length - 1
    ? boardId
    : null;
}

function draftRect(
  args: Readonly<Record<string, unknown>>,
): MenuBoardRect | null {
  const fields = Object.keys(args);
  const parts = (["x", "y", "width", "height"] as const).map((field) =>
    draftInteger(args[field], fields.indexOf(field) < fields.length - 1),
  );
  if (parts.some((part) => part === null)) return null;
  const [x, y, width, height] = parts as number[];
  if (
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined ||
    width < 16 ||
    height < 16 ||
    Math.abs(x) > 4000 ||
    Math.abs(y) > 4000 ||
    width > 4000 ||
    height > 4000
  )
    return null;
  return { x, y, width, height };
}

function draftInteger(value: unknown, closed: boolean): number | null {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  if (typeof value !== "string" || !closed || !/^-?\d{1,4}$/.test(value))
    return null;
  return Number(value);
}
