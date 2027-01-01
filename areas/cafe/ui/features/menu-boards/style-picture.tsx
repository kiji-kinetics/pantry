import React from "react";
import type { MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import {
  MENU_BOARD_LAYOUTS,
  menuBoardStartStyle,
  type MenuBoardLayout,
  type MenuBoardStart,
} from "@kiji-kinetics/menu-board-crdt/board";
import { boardTemplate } from "@kiji-kinetics/menu-board-crdt/templates";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";

export function StylePicture(props: Readonly<{
  layout: MenuBoardLayout;
  start: MenuBoardStart;
  title: string;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  className?: string;
}>): React.ReactNode {
  const { layout, start, title, menu } = props;
  const template = React.useMemo(() => boardTemplate(title, layout, menu, start), [layout, start, menu]);
  const content = React.useMemo(() => draftBoardContent({
    title,
    layout,
    style: startStyle(start),
    ...(template.pages === undefined ? {} : { pages: template.pages }),
    elements: template.elements.map((element) => element.kind === "heading" ? { ...element, title } : element),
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

function startStyle(start: MenuBoardStart): Record<string, string | number> {
  const style: Record<string, string | number> = {};
  for (const [token, value] of Object.entries(menuBoardStartStyle(start) ?? {}))
    if (value !== null && value !== undefined) style[token] = value;
  return style;
}
