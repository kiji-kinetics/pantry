import React from "react";
import type {
  MenuBoardElement,
  MenuBoardRect,
  MenuBoardTapTarget,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  menuBoardPageElements,
  menuBoardPageName,
} from "@kiji-kinetics/menu-board-crdt/pages";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { BoardContent } from "./board-languages";
import "./board-tap.css";

type BoardTouch =
  | MenuBoardTapTarget
  | Readonly<{ kind: "item"; itemId: string }>;

export type BoardTapHandler = (target: BoardTouch) => void;

const TAP_WORDS = defineMessages({
  en: {
    open: (title: string) => `Open ${title}`,
    page: (number: number) => `page ${String(number)}`,
    show: (name: string) => `Show ${name}`,
  },
  ja: {
    open: (title) => `${title}を開く`,
    page: (number) => `ページ${String(number)}`,
    show: (name) => `${name}を表示`,
  },
});

export function boardPageContent(
  content: BoardContent,
  pageId: string | undefined,
): BoardContent {
  const { pages, ...rest } = content;
  if (pages === undefined) return content;
  const shown = pages.find((page) => page.id === pageId) ?? pages[0];
  return {
    ...rest,
    elements: menuBoardPageElements(pages, content.elements, shown?.id),
    pageList: pages.map((page) => ({
      id: page.id,
      name: menuBoardPageName(page, content.elements, content.sections),
      shown: page.id === shown?.id,
    })),
  };
}

export function pageLabel(content: BoardContent, pageId: string): string | null {
  const pages = content.pageList ?? [];
  const index = pages.findIndex((page) => page.id === pageId);
  if (index < 0) return null;
  const name = pages[index]?.name ?? "";
  return name.length > 0
    ? name
    : TAP_WORDS[content.language ?? "en"].page(index + 1);
}

export function BoardTap(
  props: Readonly<{
    content: BoardContent;
    element: MenuBoardElement;
    onTap: BoardTapHandler | undefined;
    canvas?: Readonly<{ rect: MenuBoardRect; layer: number }>;
  }>,
): React.ReactNode {
  const { onTap } = props;
  const tap = props.element.tap;
  if (onTap === undefined || tap === undefined) return null;
  const label = pageLabel(props.content, tap.pageId);
  if (label === null) return null;
  const { canvas } = props;
  return (
    <button
      type="button"
      className="menu-board-tap"
      data-tap-for={props.element.id}
      data-tap-page={tap.pageId}
      aria-label={TAP_WORDS[props.content.language ?? "en"].open(label)}
      style={
        canvas === undefined
          ? undefined
          : {
              left: canvas.rect.x + canvas.rect.width / 2,
              top: canvas.rect.y + canvas.rect.height / 2,
              width: `max(${String(canvas.rect.width)}px, var(--board-touch))`,
              height: `max(${String(canvas.rect.height)}px, var(--board-touch))`,
              zIndex: canvas.layer,
            }
      }
      onClick={(event) => {
        event.stopPropagation();
        onTap(tap);
      }}
    />
  );
}

export function ItemTap(
  props: Readonly<{
    content: BoardContent;
    itemId: string;
    name: string;
    shown: boolean;
    onTap: BoardTapHandler | undefined;
  }>,
): React.ReactNode {
  const { onTap, itemId } = props;
  if (onTap === undefined) return null;
  return (
    <button
      type="button"
      className="menu-board-tap"
      data-tap-item={itemId}
      aria-label={TAP_WORDS[props.content.language ?? "en"].show(props.name)}
      aria-pressed={props.shown}
      onClick={(event) => {
        event.stopPropagation();
        onTap({ kind: "item", itemId });
      }}
    />
  );
}
