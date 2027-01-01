import React from "react";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt/board";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  boardWords,
  secondLine,
  twoDigits,
  type RenderContext,
} from "./board-parts";
import { stripSections } from "./board-strip";
import { pageLabel } from "./board-tap";
import { longestWord } from "./board-text-room";
import "./board-contents.css";

type Contents = Variant<MenuBoardElement, "contents">;

type Entry = Readonly<{
  id: string;
  name: string;
  shown: boolean;
  open: (() => void) | undefined;
}>;

export function BoardContents(props: Readonly<{ context: RenderContext; element: Contents }>): React.ReactNode {
  const { context, element } = props;
  const { content } = context;
  const strip = content.elements.some((each) => each.kind === "strip");
  const entries = strip ? sectionEntries(context) : pageEntries(context);
  const words = element.title.length === 0 ? null : <span className="menu-board-contents-title">
    {element.title}
    {secondLine(content, content.second?.titles[element.id])}
  </span>;
  const detail = element.detail.length === 0
    ? null
    : <span className="menu-board-contents-detail">{element.detail}</span>;
  const list = React.useRef<HTMLOListElement>(null);
  const shown = entries.find((entry) => entry.shown)?.id;
  React.useLayoutEffect(() => {
    const cell = list.current?.querySelector<HTMLElement>('li[data-shown="true"]');
    if (list.current === null || cell === null || cell === undefined) return;
    const { clientWidth } = list.current;
    list.current.scrollTo({ left: cell.offsetLeft - (clientWidth - cell.offsetWidth) / 2 });
  }, [shown]);
  return <nav
    className="menu-board-contents"
    data-of={strip ? "strip" : "pages"}
    aria-label={boardWords(content).contents}
    style={{
      "--contents-count": String(entries.length),
      "--contents-word": String(longestWord(entries.map(({ name }) => name), 0.56)),
    } as React.CSSProperties}
  >
    {words}
    <ol ref={list} data-scrolls="sideways">
      {entries.map((entry, index) => <li key={entry.id} data-shown={entry.shown ? "true" : undefined}>
        <ContentsEntry entry={entry} number={strip ? String(index + 1) : twoDigits(index + 1)} />
      </li>)}
    </ol>
    {detail}
  </nav>;
}

function ContentsEntry(props: Readonly<{ entry: Entry; number: string }>): React.ReactNode {
  const { entry } = props;
  const text = <>
    <span className="menu-board-contents-number" aria-hidden="true">{props.number}</span>
    <span className="menu-board-contents-name">{entry.name}</span>
  </>;
  return entry.open === undefined
    ? <span className="menu-board-contents-entry">{text}</span>
    : <button
      type="button"
      className="menu-board-contents-entry"
      data-contents-entry={entry.id}
      aria-current={entry.shown ? "true" : undefined}
      onClick={entry.open}
    >
      {text}
    </button>;
}

function pageEntries(context: RenderContext): readonly Entry[] {
  const { content, onTap } = context;
  return (content.pageList ?? []).map((page) => ({
    id: page.id,
    name: pageLabel(content, page.id) ?? page.name,
    shown: page.shown,
    open: onTap?.bind(null, { kind: "page", pageId: page.id }),
  }));
}

function sectionEntries(context: RenderContext): readonly Entry[] {
  const { strip, onTap } = context;
  const sections = stripSections(context);
  const current = strip.sectionId ?? sections[0]?.section.sectionId;
  return sections.map(({ section }) => ({
    id: section.sectionId,
    name: section.title,
    shown: section.sectionId === current,
    open: onTap === undefined ? undefined : strip.show.bind(null, section.sectionId),
  }));
}
