import React from "react";
import type {
  MenuBoardElement,
  MenuBoardRect,
  MenuBoardTapTarget,
} from "@kiji-kinetics/menu-board-crdt/board";
import { menuBoardPageElements } from "@kiji-kinetics/menu-board-crdt/pages";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { BoardContent } from "./board-languages";
import "./board-tap.css";

export type BoardTapHandler = (target: MenuBoardTapTarget) => void;

const TAP_WORDS = defineMessages({
  en: {
    open: (title: string) => `Open ${title}`,
    page: (number: number) => `page ${String(number)}`,
  },
  ja: {
    open: (title) => `${title}を開く`,
    page: (number) => `ページ${String(number)}`,
  },
});

export function boardPageContent(
  content: BoardContent,
  pageId: string | undefined,
): BoardContent {
  if (content.pages === undefined) return content;
  return {
    ...content,
    elements: menuBoardPageElements(content.pages, content.elements, pageId),
  };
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
  const pages = props.content.pages ?? [];
  const index = pages.findIndex((page) => page.id === tap.pageId);
  if (index < 0) return null;
  const words = TAP_WORDS[props.content.language ?? "en"];
  const title = pages[index]?.title.trim() ?? "";
  const { canvas } = props;
  return (
    <button
      type="button"
      className="menu-board-tap"
      data-tap-for={props.element.id}
      data-tap-page={tap.pageId}
      aria-label={words.open(title.length > 0 ? title : words.page(index + 1))}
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
