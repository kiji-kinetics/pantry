import React from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import {
  MENU_BOARD_TEXT_LIMIT,
  type MenuBoardElement,
  type MenuBoardPage,
  type MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  MENU_BOARD_PAGE_LIMIT,
  MENU_BOARD_ROOT_PAGE_ID,
  menuBoardElementPageId,
  menuBoardPageName,
} from "@kiji-kinetics/menu-board-crdt/pages";
import { defineMessages } from "@kiji-kinetics/std/language";
import { ConfirmInPlace } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Select } from "@kiji-kinetics/ui/select";
import type { MenuBoardClient, MenuBoardNotice } from "./board-client";
import "./board-pages.css";

const MESSAGES = defineMessages({
  en: {
    pages: "Pages",
    page: (number: number) => `Page ${String(number)}`,
    addPage: "Add a page",
    pageName: "Name of this page",
    moveEarlier: "Move this page earlier",
    moveLater: "Move this page later",
    removePage: "Remove this page",
    removeQuestion: (name: string) => `Remove ${name}?`,
    removeConsequence: (count: number) =>
      count === 1
        ? "Its 1 element goes with it. Undo brings both back."
        : `Its ${String(count)} elements go with it. Undo brings them back.`,
    remove: "Remove",
    onPage: "Page",
    onTap: "On tap",
    nothing: "Nothing",
    pageInUse: "Undo kept the page: it has elements now, or a tap opens it.",
    open: (name: string) => `Open ${name}`,
    tapNote:
      "On a tablet, a tap opens the page. After a minute with no touch, the screen shows the first page again.",
  },
  ja: {
    pages: "ページ",
    page: (number) => `ページ${String(number)}`,
    addPage: "ページを追加",
    pageName: "このページの名前",
    moveEarlier: "このページを前に移動",
    moveLater: "このページを後ろに移動",
    removePage: "このページを削除",
    removeQuestion: (name) => `${name}を削除しますか？`,
    removeConsequence: (count) =>
      `このページの要素${String(count)}件も削除されます。「元に戻す」で復元できます。`,
    remove: "削除",
    onPage: "ページ",
    onTap: "タップしたとき",
    nothing: "何もしない",
    pageInUse: "ページは残しました。要素があるか、タップで開く設定があります。",
    open: (name) => `${name}を開く`,
    tapNote:
      "タブレットでは、タップでページが開きます。1分間操作がないと、最初のページに戻ります。",
  },
});

type Messages = (typeof MESSAGES)["en"];

export type MenuSectionTitles = readonly Readonly<{
  id: string;
  title: string;
}>[];

function pageName(
  messages: Messages,
  board: MenuBoardSnapshot,
  sections: MenuSectionTitles,
  page: MenuBoardPage,
): string {
  const name = menuBoardPageName(
    page,
    board.elements,
    sections.map(({ id, title }) => ({ sectionId: id, title })),
  );
  return name.length > 0
    ? name
    : messages.page(board.pages.findIndex(({ id }) => id === page.id) + 1);
}

export function boardOnPage(
  board: MenuBoardSnapshot,
  pageId: string | null,
): Readonly<{ page: MenuBoardPage; board: MenuBoardSnapshot }> | null {
  const page =
    board.pages.find((candidate) => candidate.id === pageId) ?? board.pages[0];
  if (page === undefined) return null;
  const on = (element: MenuBoardElement): boolean =>
    menuBoardElementPageId(element) === page.id;
  const lost = (element: MenuBoardElement): boolean =>
    !board.pages.some(
      (candidate) => candidate.id === menuBoardElementPageId(element),
    );
  return {
    page,
    board: {
      ...board,
      elements: board.elements.filter(on),
      unplaced: board.unplaced.filter(
        (element) => on(element) || lost(element),
      ),
    },
  };
}

export function elementOnPage<Element extends MenuBoardElement>(
  page: MenuBoardPage,
  element: Element,
): Element {
  return page.id === MENU_BOARD_ROOT_PAGE_ID
    ? element
    : { ...element, pageId: page.id };
}

export function PageNotice(
  props: Readonly<{ notice: MenuBoardNotice | null }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return props.notice === null ? null : (
    <p className="menu-board-float menu-boards-hint" role="status">
      {messages.pageInUse}
    </p>
  );
}

export function PageStrip(
  props: Readonly<{
    board: MenuBoardSnapshot;
    sections: MenuSectionTitles;
    page: MenuBoardPage;
    editable: boolean;
    client: React.RefObject<MenuBoardClient | null>;
    onPage: (pageId: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { pages } = props.board;
  const nameOf = pageName.bind(null, messages, props.board, props.sections);
  const { page } = props;
  const index = pages.indexOf(page);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const count = [...props.board.elements, ...props.board.unplaced].filter(
    (element) => menuBoardElementPageId(element) === page.id,
  ).length;
  const remove = (): void => {
    setRemoving(null);
    props.client.current?.removePage(page.id);
    const next = pages[index === 0 ? 1 : index - 1];
    if (next !== undefined) props.onPage(next.id);
  };
  const add = (): void => {
    const id = `page_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
    props.client.current?.addPage({ id, title: "" });
    props.onPage(id);
  };
  if (removing === page.id)
    return (
      <div className="menu-board-float menu-board-pages">
        <ConfirmInPlace
          label={messages.removePage}
          question={messages.removeQuestion(nameOf(page))}
          consequence={messages.removeConsequence(count)}
          confirmLabel={messages.remove}
          busy={false}
          confirming
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        />
      </div>
    );
  return (
    <div
      className="menu-board-float menu-board-pages"
      role="group"
      aria-label={messages.pages}
    >
      <div
        className="menu-board-pages-list"
        role="group"
        aria-label={messages.pages}
      >
        {pages.map((each) => (
          <button
            key={each.id}
            type="button"
            aria-pressed={each.id === page.id}
            onClick={() => props.onPage(each.id)}
          >
            {nameOf(each)}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="menu-board-icon-button"
        aria-label={messages.addPage}
        title={messages.addPage}
        disabled={!props.editable || pages.length >= MENU_BOARD_PAGE_LIMIT}
        onClick={add}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
      <span className="menu-board-toolbar-divider" aria-hidden="true" />
      <input
        className="menu-board-pages-name"
        aria-label={messages.pageName}
        placeholder={nameOf({ ...page, title: "" })}
        value={page.title}
        maxLength={MENU_BOARD_TEXT_LIMIT}
        disabled={!props.editable}
        onChange={(event) =>
          props.client.current?.renamePage(page.id, event.target.value)
        }
      />
      {pages.length < 2 ? null : (
        <>
          <button
            type="button"
            className="menu-board-icon-button"
            aria-label={messages.moveEarlier}
            title={messages.moveEarlier}
            disabled={!props.editable || index === 0}
            onClick={() => props.client.current?.movePage(page.id, index - 1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="menu-board-icon-button"
            aria-label={messages.moveLater}
            title={messages.moveLater}
            disabled={!props.editable || index === pages.length - 1}
            onClick={() => props.client.current?.movePage(page.id, index + 1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="menu-board-icon-button"
            aria-label={messages.removePage}
            title={messages.removePage}
            disabled={!props.editable}
            onClick={() => (count === 0 ? remove() : setRemoving(page.id))}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}

export function ElementPageFields(
  props: Readonly<{
    element: MenuBoardElement;
    elements: readonly MenuBoardElement[];
    board: MenuBoardSnapshot;
    sections: MenuSectionTitles;
    page: MenuBoardPage;
    editable: boolean;
    client: React.RefObject<MenuBoardClient | null>;
    onMoved: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { element, board, sections } = props;
  const { pages } = board;
  if (pages.length < 2) return null;
  const names = pages.map((page) => ({
    value: page.id,
    label: pageName(messages, board, sections, page),
  }));
  const targets = [
    { value: "", label: messages.nothing },
    ...names.map(({ value, label }) => ({
      value,
      label: messages.open(label),
    })),
  ];
  return (
    <>
      {element.placement.frameId === "stack" ? null : (
        <label>
          <span>{messages.onPage}</span>
          <Select.Root
            items={names}
            value={props.page.id}
            disabled={!props.editable}
            onValueChange={(value) => {
              if (value === null || value === props.page.id) return;
              const moved = [
                element,
                ...props.elements.filter(
                  (child) =>
                    child.placement.frameId === "stack" &&
                    child.placement.stackId === element.id,
                ),
              ];
              props.client.current?.setElementPages(
                moved.map((each) => each.id),
                value,
              );
              props.onMoved();
            }}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {names.map(({ value, label }) => (
                <Select.Item key={value} value={value}>
                  {label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </label>
      )}
      <label>
        <span>{messages.onTap}</span>
        <Select.Root
          items={targets}
          value={element.tap?.pageId ?? ""}
          disabled={!props.editable}
          onValueChange={(value) => {
            if (value === null) return;
            props.client.current?.setTap(
              element.id,
              value === "" ? null : { kind: "page", pageId: value },
            );
          }}
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Popup>
            {targets.map(({ value, label }) => (
              <Select.Item key={value} value={value}>
                {label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </label>
      {element.tap === undefined ? null : (
        <p className="menu-boards-drawer-note">{messages.tapNote}</p>
      )}
    </>
  );
}
