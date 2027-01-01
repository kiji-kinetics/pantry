import React from "react";
import type {
  MenuBoardReleaseItem,
  MenuBoardReleaseSection,
} from "@kiji-kinetics/cafe-control-api";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt/board";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  OrderQr,
  boardWords,
  renderPhoto,
  renderPrice,
  secondLine,
  shownItems,
  twoDigits,
  type RenderContext,
} from "./board-parts";
import { textWidth, widthInLines } from "./board-text-room";
import "./board-strip.css";

const LONGEST_COLUMN = 8;
const FEWEST_ROWS = 3;
const CAPITALS = 0.58;
const LONGEST_LINE = 15;
const NOTE_LINES = { large: 5, medium: 3 } as const;

type Strip = Variant<MenuBoardElement, "strip">;
type RowSize = "large" | "medium" | "small";

type StripSection = Readonly<{
  section: MenuBoardReleaseSection;
  items: readonly MenuBoardReleaseItem[];
  first: number;
}>;

export function stripSections(context: RenderContext): readonly StripSection[] {
  const { content, entries } = context;
  const sections = content.sections
    .map((section) => ({ section, items: shownItems(content, entries, section) }))
    .filter(({ items }) => items.length > 0);
  return sections.map((each, index) => ({
    ...each,
    first: 1 + sections.slice(0, index).reduce((sum, { items }) => sum + items.length, 0),
  }));
}

export function BoardStrip(props: Readonly<{ context: RenderContext; element: Strip }>): React.ReactNode {
  const { context, element } = props;
  const { strip, content, orderUrl } = context;
  if (context.notServing) return null;
  const sections = stripSections(context);
  return <div
    ref={strip.box}
    className="menu-board-strip"
    data-scrolls="sideways"
    role="region"
    aria-label={boardWords(content).wholeMenu}
    tabIndex={context.onTap === undefined ? undefined : 0}
    onScroll={strip.moved}
    onPointerDown={strip.held}
    onWheel={strip.held}
    onKeyDown={strip.held}
  >
    {sections.map((each, index) => <section
      key={each.section.sectionId}
      className="menu-board-strip-section"
      data-strip-section={each.section.sectionId}
    >
      <StripSpine context={context} section={each.section} place={`${String(index + 1)}/${String(sections.length)}`} />
      {each.items.length === 1
        ? <StripFeature context={context} {...each} />
        : <StripRows context={context} {...each} />}
    </section>)}
    {orderUrl === null || element.title.length === 0 ? null : <div className="menu-board-strip-end">
      <OrderQr url={orderUrl} language={content.language ?? "en"} />
      <strong>{element.title}</strong>
      <span>{element.detail}</span>
    </div>}
  </div>;
}

function StripSpine(props: Readonly<{
  context: RenderContext;
  section: MenuBoardReleaseSection;
  place: string;
}>): React.ReactNode {
  const { context, section } = props;
  const second = context.content.second?.sections[section.sectionId];
  return <div
    className="menu-board-strip-spine"
    style={{
      "--spine-title": String(textWidth(section.title, 0.6)),
      "--spine-second": String(textWidth(second ?? "", 0.6)),
    } as React.CSSProperties}
  >
    <h2>{section.title}</h2>
    {secondLine(context.content, second)}
    <span className="menu-board-strip-place">{props.place}</span>
  </div>;
}

function rowSize(rows: number): RowSize {
  return rows <= FEWEST_ROWS ? "large" : rows <= 5 ? "medium" : "small";
}

function nameWidth(names: readonly string[]): number {
  return Math.max(
    widthInLines(names, 2, CAPITALS),
    Math.min(LONGEST_LINE, widthInLines(names, 1, CAPITALS)),
  );
}

function StripRows(props: StripSection & Readonly<{ context: RenderContext }>): React.ReactNode {
  const { context, items } = props;
  const columns = Math.ceil(items.length / LONGEST_COLUMN);
  const rows = Math.max(FEWEST_ROWS, Math.ceil(items.length / columns));
  const size = rowSize(rows);
  const photos = items.some((item) => context.entries?.get(item.itemId)?.image != null);
  const notes = size === "small" ? [] : items.map((item) => item.description);
  return <ol
    className="menu-board-strip-rows"
    data-size={size}
    data-photos={photos ? "true" : undefined}
    start={props.first}
    style={{
      "--strip-rows": String(rows),
      "--strip-names": String(nameWidth(items.map((item) => item.name))),
      "--strip-notes": String(size === "small" ? 0 : widthInLines(notes, NOTE_LINES[size])),
    } as React.CSSProperties}
  >
    {items.map((item, index) => <StripItem
      key={item.itemId}
      context={context}
      item={item}
      number={props.first + index}
      photos={photos}
      described={size !== "small"}
    />)}
  </ol>;
}

function StripItem(props: Readonly<{
  context: RenderContext;
  item: MenuBoardReleaseItem;
  number: number;
  photos: boolean;
  described: boolean;
}>): React.ReactNode {
  const { context, item } = props;
  const entry = context.entries?.get(item.itemId);
  const soldOut = entry?.availability === "unavailable";
  return <li className="menu-board-strip-item" data-sold-out={soldOut ? "true" : undefined}>
    <span className="menu-board-strip-number">{twoDigits(props.number)}</span>
    {props.photos ? <StripPhoto context={context} item={item} /> : null}
    <span className="menu-board-strip-copy">
      <StripWords context={context} item={item} described={props.described} />
    </span>
    <StripPrice context={context} item={item} />
  </li>;
}

function StripFeature(props: StripSection & Readonly<{ context: RenderContext }>): React.ReactNode {
  const { context } = props;
  const [item] = props.items;
  if (item === undefined) return null;
  const soldOut = context.entries?.get(item.itemId)?.availability === "unavailable";
  return <div className="menu-board-strip-feature menu-board-strip-item" data-sold-out={soldOut ? "true" : undefined}>
    {context.entries?.get(item.itemId)?.image == null ? null : <StripPhoto context={context} item={item} />}
    <span className="menu-board-strip-number">{twoDigits(props.first)}</span>
    <StripWords context={context} item={item} described />
    <StripPrice context={context} item={item} />
  </div>;
}

function StripPhoto(props: Readonly<{ context: RenderContext; item: MenuBoardReleaseItem }>): React.ReactNode {
  const image = props.context.entries?.get(props.item.itemId)?.image;
  return image == null
    ? <span className="menu-board-photo menu-board-photo-empty" aria-hidden="true" />
    : renderPhoto(image, props.item.name);
}

function StripWords(props: Readonly<{
  context: RenderContext;
  item: MenuBoardReleaseItem;
  described: boolean;
}>): React.ReactNode {
  const { content } = props.context;
  const { item } = props;
  return <>
    <span className="menu-board-strip-name">{item.name}</span>
    {secondLine(content, content.second?.items[item.itemId])}
    {props.described && item.description.length > 0
      ? <span className="menu-board-strip-note">{item.description}</span>
      : null}
  </>;
}

function StripPrice(props: Readonly<{ context: RenderContext; item: MenuBoardReleaseItem }>): React.ReactNode {
  const { context } = props;
  const entry = context.entries?.get(props.item.itemId);
  if (entry === undefined) return null;
  return entry.availability === "unavailable"
    ? <span className="menu-board-strip-stamp">{boardWords(context.content).soldOut}</span>
    : renderPrice(context, entry);
}
