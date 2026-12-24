import React from "react";
import type { MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import {
  MENU_BOARD_LAYOUTS,
  menuBoardStartStyle,
  type MenuBoardLayout,
  type MenuBoardStart,
} from "@kiji-kinetics/menu-board-crdt/board";
import { templateElements } from "@kiji-kinetics/menu-board-crdt/templates";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";

/**
 * The board that a start makes (Plan 40B, the start screen), drawn small
 * from the shop's own menu and live prices. The server builds a new board
 * from the same template, so the picture is the board that the person gets.
 */
export function StylePicture(props: Readonly<{
  layout: MenuBoardLayout;
  start: MenuBoardStart;
  title: string;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  className?: string;
}>): React.ReactNode {
  const { layout, start, title, menu } = props;
  // A template gives its elements new IDs. So a letter of the title changes
  // only the heading, and the picture keeps its other elements.
  const template = React.useMemo(() => templateElements(title, layout, menu, start), [layout, start, menu]);
  const content = React.useMemo(() => draftBoardContent({
    title,
    layout,
    style: startStyle(start),
    elements: template.map((element) => element.kind === "heading" ? { ...element, title } : element),
  }, menu), [template, title]);
  return <span
    className={props.className ?? "menu-board-start-picture"}
    data-shape={MENU_BOARD_LAYOUTS[layout].shape}
    aria-hidden="true"
    inert
  >
    <ScaledBoard content={content} facts={{ facts: props.facts, verified: true, pickup: SAMPLE_PICKUP }} fill />
  </span>;
}

/** The style tokens that a start sets, as the server sets them on the new board. */
function startStyle(start: MenuBoardStart): Record<string, string | number> {
  const style: Record<string, string | number> = {};
  for (const [token, value] of Object.entries(menuBoardStartStyle(start) ?? {}))
    if (value !== null && value !== undefined) style[token] = value;
  return style;
}
