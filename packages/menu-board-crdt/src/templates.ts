import {
  MENU_BOARD_BAND,
  MENU_BOARD_DEFAULT_CONSTRAINTS,
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_SCREEN_SIZES,
  type MenuBoardBandGrid,
  type MenuBoardCanvasPlacement,
  type MenuBoardConstraints,
  type MenuBoardDesign,
  type MenuBoardElement,
  type MenuBoardFramePlacement,
  type MenuBoardItemRow,
  type MenuBoardLayout,
  type MenuBoardRect,
  type MenuBoardScreenShape,
  type MenuBoardStart,
  MENU_BOARD_DESIGNS,
  menuBoardBandGrid,
} from "./index.ts";
import { isMenuBoardPickupLayout } from "./board.ts";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";

export function templateElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
  start: MenuBoardStart = "template",
): MenuBoardElement[] {
  if (start === "blank") return [];
  if (start !== "template")
    return designElements(title, layout, menu, start)
      .map(withBoardRow.bind(null, MENU_BOARD_DESIGNS[start].itemRow));
  if (isMenuBoardPickupLayout(layout)) return pickupElements(title);
  return MENU_BOARD_LAYOUTS[layout].canvas
    ? canvasElements(title, layout, menu)
    : frameElements(title, layout, menu);
}

function designElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
  start: MenuBoardDesign,
): MenuBoardElement[] {
  const { arrangement, itemRow } = MENU_BOARD_DESIGNS[start];
  switch (arrangement) {
    case "pickup":
      return canvasPickupElements(title, layout);
    case "bands":
      return photoCanvasElements(title, layout, menu, itemRow);
    case "columns":
      return priceListElements(title, layout, menu);
    case "leaflet":
      return leafletElements(title, layout, menu);
    default:
      return arrangement satisfies never;
  }
}

function withBoardRow(boardRow: MenuBoardItemRow, element: MenuBoardElement): MenuBoardElement {
  if (element.kind !== "section" || element.row !== boardRow) return element;
  const { row: _row, ...section } = element;
  return section;
}

function frameElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const portrait = MENU_BOARD_LAYOUTS[layout].orientation === "portrait";
  const columns = MENU_BOARD_LAYOUTS[layout].frames.filter(
    (frame): frame is MenuBoardFramePlacement["frameId"] =>
      frame.startsWith("column_"),
  );
  const last: MenuBoardFramePlacement["frameId"] = portrait
    ? "footer"
    : (columns.at(-1) ?? "column_1");
  const side = columns.length > 1 && !fillsColumns(menu, columns.length - 1);
  const lists = side ? columns.slice(0, -1) : columns;
  const foot = side || portrait ? 0 : QR_HEIGHT + GAP;
  const elements: MenuBoardElement[] = [
    heading(title, { frameId: "header", order: 0 }),
  ];
  let order = 0;
  sectionColumns(menu, lists.length, FRAME_LIST_HEIGHT, foot).forEach((sections, index) => {
    const frameId = lists[index];
    if (frameId === undefined) return;
    for (const section of sections)
      elements.push(sectionElement(section.id, { frameId, order: order++ }));
  });
  const featured = menu.items[0];
  if (featured !== undefined && side)
    elements.push(featuredElement(featured.id, { frameId: last, order: order++ }));
  elements.push(orderQr({ frameId: last, order }));
  return elements;
}

const FRAME_LIST_HEIGHT = 640;
const COLUMN_ITEMS = 14;

function fillsColumns(menu: MenuDraftSnapshot, count: number): boolean {
  return menu.items.length > COLUMN_ITEMS * count;
}

type SectionRows = Readonly<{ id: string; rows: number }>;

function nameRows(row: MenuBoardItemRow | undefined): number {
  return row === "compact" ? 2.3 : row === "thumbnail" ? 1.2 : 1;
}

function sectionColumns(
  menu: MenuDraftSnapshot,
  count: number,
  height: number,
  foot: number,
  row?: MenuBoardItemRow,
  sections: MenuDraftSnapshot["sections"] = menu.sections,
): SectionRows[][] {
  const rows = sections.map((section) => ({
    id: section.id,
    rows: nameRows(row) + itemCount(menu, section.id),
  }));
  const total = columnRows(rows);
  const used = Math.max(1, Math.min(count, foot > 0 ? rows.length + 1 : rows.length));
  const free = Math.max(1, used * height - foot);
  const end = foot > 0 ? [{ id: "", rows: (total * foot) / free }] : [];
  return splitInOrder([...rows, ...end], used).map((column) => column.filter((section) => section.id !== ""));
}

function columnRows(column: readonly SectionRows[]): number {
  return column.reduce((sum, section) => sum + section.rows, 0);
}

function itemCount(menu: MenuDraftSnapshot, sectionId: string): number {
  return menu.items.filter((item) => item.placement.sectionId === sectionId).length;
}

const ITEM_HEIGHT = 40;
const COLUMN_WIDTH = 290;

function columnElements(
  menu: MenuDraftSnapshot,
  box: MenuBox,
  place: Placer,
  options: Readonly<{ count: number; foot?: number; row?: MenuBoardItemRow; sections?: MenuDraftSnapshot["sections"] }>,
): Readonly<{ elements: MenuBoardElement[]; foot: MenuBox }> {
  const { foot = 0, row, sections } = options;
  const inColumns = (count: number): SectionRows[][] => sectionColumns(menu, count, box.height, foot, row, sections);
  let columns = inColumns(options.count);
  for (let count = options.count + 1; count * (COLUMN_WIDTH + GAP) - GAP <= box.width; count++) {
    if (!tooLong(columns, box.height)) break;
    columns = inColumns(count);
  }
  const shownRow = row === "thumbnail" && tooLong(columns, box.height) ? "compact" : row;
  const width = Math.floor((box.width - (columns.length - 1) * GAP) / Math.max(1, columns.length));
  const elements = columns.flatMap((column, index) => {
    const height = box.height - (index === columns.length - 1 ? foot : 0);
    const free = height - (column.length - 1) * GAP;
    const rows = columnRows(column);
    let y = box.y;
    return column.map((section, position) => {
      const own = position === column.length - 1
        ? box.y + height - y
        : Math.max(64, Math.floor((free * section.rows) / Math.max(1, rows)));
      const rect = { x: box.x + index * (width + GAP), y, width, height: own };
      y += own + GAP;
      return sectionElement(
        section.id,
        place(rect, columns.length === 1 ? { horizontal: "stretch", vertical: "scale" } : MENU_BOARD_DEFAULT_CONSTRAINTS),
        shownRow,
      );
    });
  });
  const x = box.x + Math.max(0, columns.length - 1) * (width + GAP);
  return { elements, foot: { x, y: box.y + box.height - foot, width, height: foot } };
}

function tooLong(columns: readonly (readonly SectionRows[])[], height: number): boolean {
  return Math.max(0, ...columns.map(columnRows)) * ITEM_HEIGHT > height;
}

const MARGIN = 48;
const GAP = 32;
const HEADING_HEIGHT = { landscape: 120, tablet: 120, portrait: 160 } as const;
const QR_HEIGHT = 200;

function canvasElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const shape = MENU_BOARD_LAYOUTS[layout].shape;
  const size = MENU_BOARD_SCREEN_SIZES[shape];
  const inner = size.width - 2 * MARGIN;
  const top = MARGIN + HEADING_HEIGHT[shape] + GAP;
  const bottom = size.height - MARGIN;
  const place = placer();
  const elements: MenuBoardElement[] = [
    heading(
      title,
      place(
        { x: MARGIN, y: MARGIN, width: inner, height: HEADING_HEIGHT[shape] },
        { horizontal: "stretch", vertical: "top" },
      ),
    ),
  ];
  const qrTop = bottom - QR_HEIGHT;
  const listHeight = qrTop - GAP - top;
  if (shape === "portrait") {
    elements.push(...columnElements(
      menu,
      { x: MARGIN, y: top, width: inner, height: listHeight },
      place,
      { count: 1 },
    ).elements);
    elements.push(
      orderQr(
        place(
          { x: MARGIN, y: qrTop, width: inner, height: QR_HEIGHT },
          { horizontal: "stretch", vertical: "bottom" },
        ),
      ),
    );
    return elements;
  }
  const columns = shape === "landscape" ? 3 : 2;
  const columnWidth = Math.floor((inner - (columns - 1) * GAP) / columns);
  const sideX = MARGIN + (columns - 1) * (columnWidth + GAP);
  const side = !fillsColumns(menu, columns - 1);
  const lists = columnElements(
    menu,
    { x: MARGIN, y: top, width: side ? sideX - GAP - MARGIN : inner, height: bottom - top },
    place,
    side ? { count: columns - 1 } : { count: columns, foot: QR_HEIGHT + GAP },
  );
  elements.push(...lists.elements);
  const featured = menu.items[0];
  if (featured !== undefined && side)
    elements.push(featuredElement(
      featured.id,
      place(
        { x: sideX, y: top, width: columnWidth, height: listHeight },
        { horizontal: "right", vertical: "top" },
      ),
    ));
  elements.push(
    orderQr(
      place(
        side
          ? { x: sideX, y: qrTop, width: columnWidth, height: QR_HEIGHT }
          : { ...lists.foot, y: qrTop, height: QR_HEIGHT },
        { horizontal: "right", vertical: "bottom" },
      ),
    ),
  );
  return elements;
}

const PHOTO_HEADER_HEIGHT = 170;
const PHOTO_QR_WIDTH = 420;

type MenuBox = Readonly<{ x: number; y: number; width: number; height: number }>;

function designFrame(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
  place: Placer,
): Readonly<{ heading: MenuBoardElement; box: MenuBox; shape: MenuBoardScreenShape; qr: () => MenuBoardElement }> {
  const shape = MENU_BOARD_LAYOUTS[layout].shape;
  const size = MENU_BOARD_SCREEN_SIZES[shape];
  const portrait = shape === "portrait";
  const inner = size.width - 2 * MARGIN;
  const qrWidth = portrait ? PHOTO_HEADER_HEIGHT : PHOTO_QR_WIDTH;
  const top = MARGIN + PHOTO_HEADER_HEIGHT + GAP;
  return {
    heading: heading(
      title,
      place(
        { x: MARGIN, y: MARGIN, width: inner - qrWidth - GAP, height: PHOTO_HEADER_HEIGHT },
        { horizontal: "stretch", vertical: "top" },
      ),
    ),
    box: { x: MARGIN, y: top, width: inner, height: size.height - MARGIN - top },
    shape,
    qr: () =>
      orderQr(
        place(
          { x: size.width - MARGIN - qrWidth, y: MARGIN, width: qrWidth, height: PHOTO_HEADER_HEIGHT },
          { horizontal: "right", vertical: "top" },
        ),
      ),
  };
}

const PHOTO_LEAST = { width: 96, height: 72 } as const;
const SHELF_GAP = 24;
const SHELF_CELLS = 14;

function photoCanvasElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
  row: MenuBoardItemRow,
): MenuBoardElement[] {
  const place = placer();
  const frame = designFrame(title, layout, menu, place);
  return [
    frame.heading,
    ...(bandElements(menu, menu.sections, frame.box, place, row) ??
      columnElements(menu, frame.box, place, { count: PRICE_LIST_COLUMNS[frame.shape], row: "thumbnail" }).elements),
    frame.qr(),
  ];
}

function bandElements(
  menu: MenuDraftSnapshot,
  sections: MenuDraftSnapshot["sections"],
  box: MenuBox,
  place: Placer,
  row: MenuBoardItemRow,
): MenuBoardElement[] | null {
  const counts = sections.map((section) => Math.max(1, itemCount(menu, section.id)));
  let best: Readonly<{ rects: readonly MenuBoardRect[]; score: number; photo: MenuBoardBandGrid["photo"] }> | null = null;
  for (let cells = 1; cells <= SHELF_CELLS; cells++)
    for (const shelves of [counts.map((_count, index) => [index]), shelvesOf(counts, cells)]) {
      const rects = shelfRects(box, counts, shelves, cells);
      const grid = menuBoardBandGrid(row, rects.map((rect, index) => ({ ...rect, items: counts[index] ?? 1 })));
      const score = grid.score * (shelves.length === counts.length ? 1.2 : 1);
      if (best === null || score > best.score) best = { rects, score, photo: grid.photo };
    }
  if (best === null) return [];
  if (best.photo.width < PHOTO_LEAST.width || best.photo.height < PHOTO_LEAST.height) return null;
  return best.rects.map((rect, index) =>
    sectionElement(
      sections[index]?.id ?? "",
      place(rect, rect.width === box.width ? { horizontal: "stretch", vertical: "scale" } : MENU_BOARD_DEFAULT_CONSTRAINTS),
      row,
    ));
}

function shelfRows(counts: readonly number[], cells: number): number {
  let rows = 1;
  while (rows < Math.max(...counts) && shelfCells(counts, rows) > cells) rows++;
  return shelfCells(counts, rows) > cells ? Infinity : rows;
}

function shelfCells(counts: readonly number[], rows: number): number {
  return counts.reduce((sum, count) => sum + Math.ceil(count / rows), 0);
}

function shelvesOf(counts: readonly number[], cells: number): number[][] {
  const nameRows = 0.4;
  const best: Readonly<{ rows: number; shelves: number[][] }>[] = [{ rows: 0, shelves: [] }];
  for (let end = 1; end <= counts.length; end++)
    for (let start = 0; start < end; start++) {
      const before = best[start];
      if (before === undefined) continue;
      const rows = before.rows + nameRows + shelfRows(counts.slice(start, end), cells);
      const current = best[end];
      if (current === undefined || rows < current.rows)
        best[end] = { rows, shelves: [...before.shelves, Array.from({ length: end - start }, (_value, index) => start + index)] };
    }
  return best[counts.length]?.shelves ?? [];
}

function shelfRects(
  box: MenuBox,
  counts: readonly number[],
  shelves: readonly (readonly number[])[],
  cells: number,
): MenuBoardRect[] {
  const { cellGap, rowGap, title } = MENU_BOARD_BAND;
  const cell = (box.width - (cells - 1) * cellGap) / cells;
  const rows = shelves.map((shelf) => shelfRows(shelf.map((index) => counts[index] ?? 1), cells));
  const total = rows.reduce((sum, count) => sum + count, 0);
  const cellHeight =
    (box.height - (shelves.length - 1) * SHELF_GAP - shelves.length * title - (total - shelves.length) * rowGap) / total;
  const rects: MenuBoardRect[] = [];
  let y = box.y;
  shelves.forEach((shelf, position) => {
    const shelfRowCount = rows[position] ?? 1;
    const height = position === shelves.length - 1
      ? box.y + box.height - y
      : Math.max(1, Math.floor(title + shelfRowCount * cellHeight + (shelfRowCount - 1) * rowGap));
    let used = 0;
    shelf.forEach((index, place) => {
      const own = Math.ceil((counts[index] ?? 1) / shelfRowCount);
      const x = box.x + Math.round(used * (cell + cellGap));
      const right = place === shelf.length - 1
        ? box.x + box.width
        : box.x + Math.round((used + own) * (cell + cellGap) - cellGap);
      rects.push({ x, y, width: right - x, height });
      used += own;
    });
    y += height + SHELF_GAP;
  });
  return rects;
}

const PRICE_LIST_COLUMNS = { landscape: 3, tablet: 2, portrait: 2 } as const;

function priceListElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const place = placer();
  const frame = designFrame(title, layout, menu, place);
  return [
    frame.heading,
    ...columnElements(menu, frame.box, place, { count: PRICE_LIST_COLUMNS[frame.shape], row: "thumbnail" }).elements,
    frame.qr(),
  ];
}

function splitInOrder<T extends Readonly<{ rows: number }>>(values: readonly T[], count: number): T[][] {
  const runs = Math.min(count, values.length);
  if (runs <= 1) return values.length === 0 ? [] : [[...values]];
  const prefix = [0];
  for (const value of values) prefix.push((prefix.at(-1) ?? 0) + value.rows);
  const sum = (from: number, to: number): number => (prefix[to] ?? 0) - (prefix[from] ?? 0);
  const largest = Array.from({ length: runs + 1 }, () => new Array<number>(values.length + 1).fill(Infinity));
  const start = Array.from({ length: runs + 1 }, () => new Array<number>(values.length + 1).fill(0));
  const row0 = largest[0];
  if (row0 !== undefined) row0[0] = 0;
  for (let j = 1; j <= runs; j++)
    for (let i = j; i <= values.length; i++)
      for (let from = j - 1; from < i; from++) {
        const candidate = Math.max(largest[j - 1]?.[from] ?? Infinity, sum(from, i));
        const current = largest[j];
        if (current !== undefined && candidate < (current[i] ?? Infinity)) {
          current[i] = candidate;
          const starts = start[j];
          if (starts !== undefined) starts[i] = from;
        }
      }
  const result: T[][] = [];
  let to = values.length;
  for (let j = runs; j >= 1; j--) {
    const from = start[j]?.[to] ?? 0;
    result.unshift(values.slice(from, to));
    to = from;
  }
  return result;
}

function leafletElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const place = placer();
  const frame = designFrame(title, layout, menu, place);
  const { box, shape } = frame;
  const photoCount = Math.ceil(menu.sections.length / 2);
  const photos = menu.sections.slice(0, photoCount);
  const lists = menu.sections.slice(photoCount);
  const portrait = shape === "portrait";
  const listWidth = portrait ? box.width : Math.floor((box.width - 2 * GAP) / 3);
  const listHeight = portrait ? Math.floor(box.height / 3) : box.height;
  const photoBox: MenuBox = lists.length === 0
    ? box
    : portrait
      ? { ...box, height: box.height - listHeight - GAP }
      : { ...box, width: box.width - listWidth - GAP };
  const listBox: MenuBox = {
    x: box.x + box.width - listWidth,
    y: box.y + box.height - listHeight,
    width: listWidth,
    height: listHeight,
  };
  const bands = bandElements(menu, photos, photoBox, place, "round");
  return [
    frame.heading,
    ...(bands === null
      ? columnElements(menu, box, place, { count: PRICE_LIST_COLUMNS[shape], row: "compact" }).elements
      : [...bands, ...columnElements(menu, listBox, place, { count: portrait ? 2 : 1, row: "compact", sections: lists }).elements]),
    frame.qr(),
  ];
}

function heading(
  title: string,
  placement: MenuBoardElement["placement"],
): MenuBoardElement {
  return {
    id: elementId(),
    kind: "heading",
    placement,
    eyebrow: "",
    title: title.slice(0, 280),
    detail: "Prices include tax",
  };
}

function featuredElement(itemId: string, placement: MenuBoardElement["placement"]): MenuBoardElement {
  return { id: elementId(), kind: "featured", placement, itemId, label: "Today’s pick", note: "" };
}

function sectionElement(
  sectionId: string,
  placement: MenuBoardElement["placement"],
  row?: MenuBoardItemRow,
): MenuBoardElement {
  return { id: elementId(), kind: "section", placement, sectionId, note: "", ...(row === undefined ? {} : { row }) };
}

type Placer = (rect: MenuBoardRect, constraints?: MenuBoardConstraints) => MenuBoardCanvasPlacement;

function placer(): Placer {
  let order = 0;
  return (rect, constraints = MENU_BOARD_DEFAULT_CONSTRAINTS) => ({ frameId: "canvas", order: order++, rect, constraints });
}

function orderQr(placement: MenuBoardElement["placement"]): MenuBoardElement {
  return {
    id: elementId(),
    kind: "order_qr",
    placement,
    title: "Order ahead",
    detail: "Scan, pay, and collect at the counter with your pickup code.",
  };
}

function canvasPickupElements(title: string, layout: MenuBoardLayout): MenuBoardElement[] {
  const shape = MENU_BOARD_LAYOUTS[layout].shape;
  const size = MENU_BOARD_SCREEN_SIZES[shape];
  const portrait = shape === "portrait";
  const inner = size.width - 2 * MARGIN;
  const top = MARGIN + HEADING_HEIGHT[shape] + GAP;
  const bottom = size.height - MARGIN;
  const place = placer();
  const elements: MenuBoardElement[] = [{
    id: elementId(),
    kind: "heading",
    placement: place({ x: MARGIN, y: MARGIN, width: inner, height: HEADING_HEIGHT[shape] }, { horizontal: "stretch", vertical: "top" }),
    eyebrow: "",
    title: title.slice(0, 280),
    detail: "Scan to order",
  }];
  const listBottom = bottom - QR_HEIGHT - GAP;
  const codes = (stage: "preparing" | "ready", rect: MenuBoardRect): MenuBoardElement => ({
    id: elementId(),
    kind: "pickup_codes",
    placement: place(rect),
    stage,
    title: stage === "ready" ? "Ready" : "Preparing",
  });
  if (portrait) {
    const height = Math.floor((listBottom - top - GAP) / 2);
    elements.push(codes("preparing", { x: MARGIN, y: top, width: inner, height }));
    elements.push(codes("ready", { x: MARGIN, y: top + height + GAP, width: inner, height }));
  } else {
    const width = Math.floor((inner - GAP) / 2);
    elements.push(codes("preparing", { x: MARGIN, y: top, width, height: listBottom - top }));
    elements.push(codes("ready", { x: MARGIN + width + GAP, y: top, width, height: listBottom - top }));
  }
  elements.push(orderQr(place(
    { x: MARGIN, y: bottom - QR_HEIGHT, width: inner, height: QR_HEIGHT },
    { horizontal: "stretch", vertical: "bottom" },
  )));
  return elements;
}

function pickupElements(title: string): MenuBoardElement[] {
  return [
    {
      id: elementId(),
      kind: "heading",
      placement: { frameId: "header", order: 0 },
      eyebrow: "",
      title: title.slice(0, 280),
      detail: "",
    },
    {
      id: elementId(),
      kind: "pickup_codes",
      placement: { frameId: "column_1", order: 0 },
      stage: "preparing",
      title: "Preparing",
    },
    {
      id: elementId(),
      kind: "pickup_codes",
      placement: { frameId: "column_2", order: 0 },
      stage: "ready",
      title: "Ready",
    },
  ];
}

function elementId(): string {
  return `element_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
}
