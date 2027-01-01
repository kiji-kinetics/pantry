import React from "react";
import type {
  MenuBoardReleaseItem,
  MenuBoardReleaseSection,
} from "@kiji-kinetics/cafe-control-api";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt/board";
import { journalColumns } from "@kiji-kinetics/menu-board-crdt/tablet-designs";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  boardWords,
  renderPhoto,
  renderPrice,
  secondLine,
  sectionOf,
  shownItems,
  twoDigits,
  type RenderContext,
} from "./board-parts";
import { ItemTap } from "./board-tap";
import { textWidth } from "./board-text-room";
import "./board-journal.css";

const DESCRIBED_ITEMS = 3;
const TITLE_LETTER = 0.42;

type Section = Variant<MenuBoardElement, "section">;
type Story = Variant<MenuBoardElement, "featured">;

function isStory(element: MenuBoardElement): element is Story {
  return element.kind === "featured" && element.look === "story";
}

function isJournal(context: RenderContext, element: MenuBoardElement): element is Section {
  return element.kind === "section" &&
    (element.row ?? context.content.style?.itemRow) === "journal";
}

function pageItems(context: RenderContext): readonly MenuBoardReleaseItem[] {
  return context.content.elements
    .filter((element): element is Section => isJournal(context, element))
    .flatMap((element) => {
      const section = sectionOf(context, element.sectionId);
      return section === undefined
        ? []
        : shownItems(context.content, context.entries, section);
    });
}

function storyItem(context: RenderContext, story: Story): MenuBoardReleaseItem | undefined {
  const items = pageItems(context);
  const start = context.content.items.find((item) => item.itemId === story.itemId);
  const served = start !== undefined &&
    (context.entries === null || context.entries.has(start.itemId));
  return items.find((item) => item.itemId === context.itemId) ??
    (served ? start : items[0]);
}

function listDescribes(context: RenderContext, item: MenuBoardReleaseItem): boolean {
  const lists = context.content.elements.filter((element) => isJournal(context, element));
  const items = pageItems(context);
  return lists.length === 1 && items.length <= DESCRIBED_ITEMS && items.includes(item);
}

function isFirstJournal(context: RenderContext, element: Section): boolean {
  const top = ({ placement }: MenuBoardElement): number =>
    placement.frameId === "canvas" ? placement.rect.y : placement.order;
  return context.content.elements.every((other) =>
    other.id === element.id || !isJournal(context, other) || top(other) > top(element));
}

export function JournalSection(props: Readonly<{
  context: RenderContext;
  element: Section;
  section: MenuBoardReleaseSection;
}>): React.ReactNode {
  const { context, element, section } = props;
  const { content } = context;
  const items = shownItems(content, context.entries, section);
  const story = content.elements.find(isStory);
  const shown = story === undefined ? undefined : storyItem(context, story)?.itemId;
  const pages = content.pageList ?? [];
  const page = pages.findIndex((each) => each.shown) + 1;
  const second = content.second?.sections[section.sectionId];
  const alone = !content.elements.some((each) => each.id !== element.id && isJournal(context, each));
  return <>
    {isFirstJournal(context, element) ? <p className="menu-board-journal-line">
      <span>{content.title}</span>
      {page > 0 ? <span>{twoDigits(page)} / {twoDigits(pages.length)}</span> : null}
    </p> : null}
    <h2
      className="menu-board-section-title"
      style={{ "--title-width": String(textWidth(section.title, TITLE_LETTER)) } as React.CSSProperties}
    >
      {section.title}
    </h2>
    {second === undefined && element.note.length === 0 ? null : <p className="menu-board-journal-sub">
      {secondLine(content, second)}
      {element.note.length > 0 ? <span className="menu-board-note">{element.note}</span> : null}
    </p>}
    <ul
      className="menu-board-items"
      data-row="journal"
      data-solo={alone && items.length === 1 ? "true" : undefined}
      style={{ "--journal-columns": String(journalColumns(items.length)) } as React.CSSProperties}
    >
      {items.map((item) => <JournalItem
        key={item.itemId}
        context={context}
        item={item}
        shown={item.itemId === shown}
        described={items.length <= DESCRIBED_ITEMS}
        tappable={story !== undefined}
      />)}
    </ul>
  </>;
}

function JournalItem(props: Readonly<{
  context: RenderContext;
  item: MenuBoardReleaseItem;
  shown: boolean;
  described: boolean;
  tappable: boolean;
}>): React.ReactNode {
  const { context, item } = props;
  const { content } = context;
  const entry = context.entries?.get(item.itemId);
  const soldOut = entry?.availability === "unavailable";
  return <li
    className="menu-board-item"
    data-row="journal"
    data-shown={props.shown ? "true" : undefined}
    data-sold-out={soldOut ? "true" : undefined}
  >
    <span className="menu-board-item-name">{item.name}</span>
    {soldOut
      ? <span className="menu-board-sold-out">{boardWords(content).soldOut}</span>
      : entry === undefined ? null : renderPrice(context, entry)}
    {secondLine(content, content.second?.items[item.itemId])}
    {props.described && item.description.length > 0
      ? <span className="menu-board-item-description">{item.description}</span>
      : null}
    {props.tappable ? <ItemTap
      content={content}
      itemId={item.itemId}
      name={item.name}
      shown={props.shown}
      onTap={context.onTap}
    /> : null}
  </li>;
}

export function StoryPanel(props: Readonly<{ context: RenderContext; element: Story }>): React.ReactNode {
  const { context, element } = props;
  const { content } = context;
  const item = storyItem(context, element);
  if (item === undefined)
    return <p className="menu-board-missing">{boardWords(content).featuredMissing}</p>;
  const entry = context.entries?.get(item.itemId);
  const soldOut = entry?.availability === "unavailable";
  const section = content.sections.find((each) => each.itemIds.includes(item.itemId));
  const label = element.label.length > 0 ? element.label : section?.title ?? "";
  const photo = entry?.image ?? null;
  return <div
    className="menu-board-story"
    data-photo={photo === null ? undefined : "true"}
    data-story-item={item.itemId}
    aria-live={context.onTap === undefined ? undefined : "polite"}
  >
    {photo === null ? null : renderPhoto(photo, item.name)}
    <div className="menu-board-story-copy">
      {label.length > 0 ? <span className="menu-board-featured-label">{label}</span> : null}
      <span className="menu-board-story-name">{item.name}</span>
      {secondLine(content, content.second?.items[item.itemId])}
      {item.description.length > 0 && !listDescribes(context, item) ? <p>{item.description}</p> : null}
      <div className="menu-board-story-price">
        {entry === undefined ? null : renderPrice(context, entry)}
        {soldOut
          ? <span className="menu-board-sold-out">{boardWords(content).soldOut}</span>
          : element.note.length > 0 ? <span className="menu-board-story-note">{element.note}</span> : null}
      </div>
    </div>
  </div>;
}
