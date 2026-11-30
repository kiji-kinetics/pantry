import {
  MENU_BOARD_DEFAULT_CONSTRAINTS,
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_SCREEN_SIZES,
  type MenuBoardCanvasPlacement,
  type MenuBoardConstraints,
  type MenuBoardElement,
  type MenuBoardFramePlacement,
  type MenuBoardItemRow,
  type MenuBoardLayout,
  type MenuBoardRect,
  type MenuBoardStart,
  MENU_BOARD_DESIGNS,
} from "./index.ts";
import type { MenuDraftSnapshot } from "@purin-labs/menu-draft-crdt";

/**
 * The elements of a new board (Plan 40B): a heading, one section list for
 * each menu section, a featured item and the order QR code, placed in a
 * fixed layout's frames or on the free canvas of its screen shape. A pickup
 * layout gets the two lists of order codes instead of a menu.
 */
export function templateElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
  start: MenuBoardStart = "template",
): MenuBoardElement[] {
  // The start screen (Plan 40B): a blank canvas has no element, a designed
  // menu shows a band of photos for each section, and a designed pickup
  // board shows the order codes on the canvas.
  if (start === "blank") return [];
  if (start !== "template") {
    const arrangement = MENU_BOARD_DESIGNS[start].arrangement;
    switch (arrangement) {
      case "pickup":
        return canvasPickupElements(title, layout);
      case "bands":
        return photoCanvasElements(title, layout, menu);
      case "columns":
        return priceListElements(title, layout, menu);
      case "leaflet":
        return leafletElements(title, layout, menu);
      default:
        return arrangement satisfies never;
    }
  }
  if (layout === "pickup_board" || layout === "portrait_pickup")
    return pickupElements(title);
  return MENU_BOARD_LAYOUTS[layout].canvas
    ? canvasElements(title, layout, menu)
    : frameElements(title, layout, menu);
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
  const sectionColumns =
    columns.length > 1 && !portrait ? columns.slice(0, -1) : columns;
  const elements: MenuBoardElement[] = [
    heading(title, menu, { frameId: "header", order: 0 }),
  ];
  menu.sections.forEach((section, index) => {
    const frameId = portrait
      ? "column_1"
      : sectionColumns[Math.min(index, sectionColumns.length - 1)];
    if (frameId === undefined) return;
    elements.push({
      id: elementId(),
      kind: "section",
      placement: { frameId, order: index },
      sectionId: section.id,
      note: "",
    });
  });
  const featured = menu.items[0];
  if (featured !== undefined && !portrait)
    elements.push({
      id: elementId(),
      kind: "featured",
      placement: { frameId: last, order: 0 },
      itemId: featured.id,
      label: "Today’s pick",
      note: "",
    });
  elements.push(orderQr({ frameId: last, order: 1 }));
  return elements;
}

const MARGIN = 48;
const GAP = 32;
const HEADING_HEIGHT = 120;
const QR_HEIGHT = 200;
const FEATURED_HEIGHT = 240;

/**
 * The same elements on a free canvas: the heading across the top, the
 * sections in columns, and a side column with the featured item and the QR
 * code. A portrait board stacks the sections and puts the QR code at the
 * foot. The constraints keep the heading across the top and the QR code in
 * its corner when the board plays on another screen shape.
 */
function canvasElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const shape = MENU_BOARD_LAYOUTS[layout].shape;
  const size = MENU_BOARD_SCREEN_SIZES[shape];
  const inner = size.width - 2 * MARGIN;
  const top = MARGIN + HEADING_HEIGHT + GAP;
  const bottom = size.height - MARGIN;
  const place = placer();
  const elements: MenuBoardElement[] = [
    heading(
      title,
      menu,
      place(
        { x: MARGIN, y: MARGIN, width: inner, height: HEADING_HEIGHT },
        { horizontal: "stretch", vertical: "top" },
      ),
    ),
  ];
  const sections = menu.sections;
  if (shape === "portrait") {
    const listBottom = bottom - QR_HEIGHT - GAP;
    const height = sideLength(listBottom - top, sections.length);
    sections.forEach((section, index) =>
      elements.push(
        sectionElement(
          section.id,
          place({
            x: MARGIN,
            y: top + index * (height + GAP),
            width: inner,
            height,
          }),
        ),
      ),
    );
    elements.push(
      orderQr(
        place(
          { x: MARGIN, y: bottom - QR_HEIGHT, width: inner, height: QR_HEIGHT },
          { horizontal: "stretch", vertical: "bottom" },
        ),
      ),
    );
    return elements;
  }
  const columns = shape === "landscape" ? 3 : 2;
  const columnWidth = Math.floor((inner - (columns - 1) * GAP) / columns);
  const sectionColumns = columns - 1;
  const perColumn = Math.max(1, Math.ceil(sections.length / sectionColumns));
  const sectionHeight = sideLength(bottom - top, perColumn);
  sections.forEach((section, index) => {
    const column = Math.min(Math.floor(index / perColumn), sectionColumns - 1);
    const row = index - column * perColumn;
    elements.push(
      sectionElement(
        section.id,
        place({
          x: MARGIN + column * (columnWidth + GAP),
          y: top + row * (sectionHeight + GAP),
          width: columnWidth,
          height: sectionHeight,
        }),
      ),
    );
  });
  const sideX = MARGIN + sectionColumns * (columnWidth + GAP);
  const featured = menu.items[0];
  if (featured !== undefined)
    elements.push({
      id: elementId(),
      kind: "featured",
      placement: place(
        { x: sideX, y: top, width: columnWidth, height: FEATURED_HEIGHT },
        { horizontal: "right", vertical: "top" },
      ),
      itemId: featured.id,
      label: "Today’s pick",
      note: "",
    });
  elements.push(
    orderQr(
      place(
        {
          x: sideX,
          y: bottom - QR_HEIGHT,
          width: columnWidth,
          height: QR_HEIGHT,
        },
        { horizontal: "right", vertical: "bottom" },
      ),
    ),
  );
  return elements;
}

const PHOTO_HEADER_HEIGHT = 180;
const PHOTO_QR_WIDTH = 420;

/** A box on the canvas that a designed menu fills with its sections. */
type MenuBox = Readonly<{ x: number; y: number; width: number; height: number }>;

/**
 * The frame of a designed menu: a quiet heading, and the order QR code
 * beside it, or at the foot of a portrait board. It gives the box that the
 * menu's sections fill. The QR code is placed last, after the sections.
 */
function designFrame(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
  place: Placer,
): Readonly<{ heading: MenuBoardElement; box: MenuBox; portrait: boolean; qr: () => MenuBoardElement }> {
  const shape = MENU_BOARD_LAYOUTS[layout].shape;
  const size = MENU_BOARD_SCREEN_SIZES[shape];
  const portrait = shape === "portrait";
  const inner = size.width - 2 * MARGIN;
  const bottom = size.height - MARGIN;
  const headingWidth = portrait ? inner : inner - PHOTO_QR_WIDTH - GAP;
  const top = MARGIN + PHOTO_HEADER_HEIGHT + GAP;
  const listBottom = portrait ? bottom - PHOTO_HEADER_HEIGHT - GAP : bottom;
  return {
    heading: heading(
      title,
      menu,
      place(
        { x: MARGIN, y: MARGIN, width: headingWidth, height: PHOTO_HEADER_HEIGHT },
        { horizontal: "stretch", vertical: "top" },
      ),
    ),
    box: { x: MARGIN, y: top, width: inner, height: listBottom - top },
    portrait,
    qr: () =>
      orderQr(
        portrait
          ? place(
            { x: MARGIN, y: bottom - PHOTO_HEADER_HEIGHT, width: inner, height: PHOTO_HEADER_HEIGHT },
            { horizontal: "stretch", vertical: "bottom" },
          )
          : place(
            { x: size.width - MARGIN - PHOTO_QR_WIDTH, y: MARGIN, width: PHOTO_QR_WIDTH, height: PHOTO_HEADER_HEIGHT },
            { horizontal: "right", vertical: "top" },
          ),
      ),
  };
}

/**
 * A designed menu in bands: one band for each menu section across the
 * whole board, where each item shows its photo (the item row of the
 * design). The bands stretch with the screen, so the board fills a
 * portrait TV and a tablet too.
 */
function photoCanvasElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const place = placer();
  const frame = designFrame(title, layout, menu, place);
  const { box } = frame;
  const height = sideLength(box.height, menu.sections.length);
  const elements: MenuBoardElement[] = [frame.heading];
  menu.sections.forEach((section, index) =>
    elements.push(
      sectionElement(
        section.id,
        place(
          { x: box.x, y: box.y + index * (height + GAP), width: box.width, height },
          { horizontal: "stretch", vertical: "scale" },
        ),
      ),
    ),
  );
  elements.push(frame.qr());
  return elements;
}

/** The number of columns of a price list on each screen shape. */
const PRICE_LIST_COLUMNS = { landscape: 3, tablet: 2, portrait: 2 } as const;

/**
 * A price list: the sections in columns, as a printed café menu sets them.
 * The sections keep their menu order down each column and then across, and
 * each column takes about the same number of rows. A section's height
 * follows its number of items, so a long section gets more room.
 */
function priceListElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const place = placer();
  const frame = designFrame(title, layout, menu, place);
  const { box } = frame;
  const sections = menu.sections.map((section) => ({
    id: section.id,
    // The title takes about two rows.
    rows: 2 + menu.items.filter((item) => item.placement.sectionId === section.id).length,
  }));
  const count = Math.max(1, Math.min(PRICE_LIST_COLUMNS[MENU_BOARD_LAYOUTS[layout].shape], sections.length));
  const width = Math.floor((box.width - (count - 1) * GAP) / count);
  const elements: MenuBoardElement[] = [frame.heading];
  splitInOrder(sections, count).forEach((column, index) => {
    const x = box.x + index * (width + GAP);
    const rows = column.reduce((sum, section) => sum + section.rows, 0);
    const free = box.height - (column.length - 1) * GAP;
    let y = box.y;
    column.forEach((section, row) => {
      const height = row === column.length - 1
        ? box.y + box.height - y
        : Math.max(64, Math.floor((free * section.rows) / Math.max(1, rows)));
      elements.push(sectionElement(section.id, place({ x, y, width, height })));
      y += height + GAP;
    });
  });
  elements.push(frame.qr());
  return elements;
}

/**
 * Up to `count` runs of `values` in their order, so that the largest sum of
 * rows in one run is as small as the order allows (a linear partition).
 */
function splitInOrder<T extends Readonly<{ rows: number }>>(values: readonly T[], count: number): T[][] {
  const runs = Math.min(count, values.length);
  if (runs <= 1) return values.length === 0 ? [] : [[...values]];
  const prefix = [0];
  for (const value of values) prefix.push((prefix.at(-1) ?? 0) + value.rows);
  const sum = (from: number, to: number): number => (prefix[to] ?? 0) - (prefix[from] ?? 0);
  // largest[j][i]: the smallest largest run when the first i values fill j runs;
  // start[j][i]: where the last of those runs starts.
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

/**
 * A leaflet: the first half of the sections in bands of round photos, with
 * the section's name at the left, and the other sections as short lists, as
 * a printed coffee leaflet sets them. On a portrait board the lists sit side
 * by side at the foot, as on the printed page; on a landscape board or a
 * tablet they stack in a column at the right, so that the bands keep the
 * board's whole height. A list section has its own item row ("compact"); a
 * person can change either.
 */
function leafletElements(
  title: string,
  layout: MenuBoardLayout,
  menu: MenuDraftSnapshot,
): MenuBoardElement[] {
  const place = placer();
  const frame = designFrame(title, layout, menu, place);
  const { box } = frame;
  const photoCount = Math.max(1, Math.ceil(menu.sections.length / 2));
  const photos = menu.sections.slice(0, photoCount);
  const lists = menu.sections.slice(photoCount);
  const elements: MenuBoardElement[] = [frame.heading];
  const band = (sectionId: string, rect: MenuBoardRect): void => {
    elements.push(sectionElement(sectionId, place(rect, { horizontal: "stretch", vertical: "scale" })));
  };
  const list = (sectionId: string, rect: MenuBoardRect): void => {
    elements.push(sectionElement(sectionId, place(rect), "compact"));
  };
  if (lists.length > 0 && !frame.portrait) {
    const listWidth = Math.floor((box.width - 2 * GAP) / 3);
    const bandWidth = box.width - listWidth - GAP;
    const bandHeight = sideLength(box.height, photos.length);
    photos.forEach((section, index) =>
      band(section.id, { x: box.x, y: box.y + index * (bandHeight + GAP), width: bandWidth, height: bandHeight }));
    const listHeight = sideLength(box.height, lists.length);
    lists.forEach((section, index) =>
      list(section.id, {
        x: box.x + bandWidth + GAP,
        y: box.y + index * (listHeight + GAP),
        width: listWidth,
        height: listHeight,
      }));
  } else {
    // The lists take a third of the room, two side by side in each row.
    const columns = Math.max(1, Math.min(2, lists.length));
    const listsHeight = lists.length === 0 ? 0 : Math.floor(box.height / 3);
    const bandHeight = sideLength(lists.length === 0 ? box.height : box.height - listsHeight - GAP, photos.length);
    photos.forEach((section, index) =>
      band(section.id, { x: box.x, y: box.y + index * (bandHeight + GAP), width: box.width, height: bandHeight }));
    const listWidth = Math.floor((box.width - (columns - 1) * GAP) / columns);
    const rowHeight = sideLength(listsHeight, Math.ceil(lists.length / columns));
    const listTop = box.y + box.height - listsHeight;
    lists.forEach((section, index) =>
      list(section.id, {
        x: box.x + (index % columns) * (listWidth + GAP),
        y: listTop + Math.floor(index / columns) * (rowHeight + GAP),
        width: listWidth,
        height: rowHeight,
      }));
  }
  elements.push(frame.qr());
  return elements;
}

/** The side of one of `count` equal boxes in `length`, with gaps. */
function sideLength(length: number, count: number): number {
  const boxes = Math.max(1, count);
  return Math.max(64, Math.floor((length - (boxes - 1) * GAP) / boxes));
}

function heading(
  title: string,
  menu: MenuDraftSnapshot,
  placement: MenuBoardElement["placement"],
): MenuBoardElement {
  return {
    id: elementId(),
    kind: "heading",
    placement,
    eyebrow: menu.title.slice(0, 280),
    title: title.slice(0, 280),
    detail: "Prices include tax",
  };
}

function sectionElement(
  sectionId: string,
  placement: MenuBoardElement["placement"],
  row?: MenuBoardItemRow,
): MenuBoardElement {
  return { id: elementId(), kind: "section", placement, sectionId, note: "", ...(row === undefined ? {} : { row }) };
}

type Placer = (rect: MenuBoardRect, constraints?: MenuBoardConstraints) => MenuBoardCanvasPlacement;

/** Places elements on the free canvas, each in front of the one before. */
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

/**
 * The order codes on a free canvas: the heading across the top, the
 * preparing and ready lists side by side (one above the other on a
 * portrait board), and the order QR code, for the Night market design.
 */
function canvasPickupElements(title: string, layout: MenuBoardLayout): MenuBoardElement[] {
  const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[layout].shape];
  const portrait = MENU_BOARD_LAYOUTS[layout].shape === "portrait";
  const inner = size.width - 2 * MARGIN;
  const top = MARGIN + HEADING_HEIGHT + GAP;
  const bottom = size.height - MARGIN;
  const place = placer();
  const elements: MenuBoardElement[] = [{
    id: elementId(),
    kind: "heading",
    placement: place({ x: MARGIN, y: MARGIN, width: inner, height: HEADING_HEIGHT }, { horizontal: "stretch", vertical: "top" }),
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
    const height = sideLength(listBottom - top, 2);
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

/** The order codes in two columns; a pickup board shows no menu. */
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
