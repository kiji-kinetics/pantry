import { isRecord } from "@kiji-kinetics/std";
import {
  parseMenuTranslationsJson,
  type MenuTranslations,
} from "@kiji-kinetics/menu-draft-crdt/translations";

/**
 * A menu board (Plan 40B): a layout of frames, and elements that sit in those
 * frames. A board names menu sections and items by their draft IDs; it never
 * holds a price, stock, availability or order state. This module has no Yjs,
 * so that the screen player can read a published board without it.
 */

export const MENU_BOARD_ELEMENT_LIMIT = 48;
export const MENU_BOARD_TEXT_LIMIT = 280;

export type MenuBoardLayout =
  | "three_columns"
  | "two_columns"
  | "portrait_list"
  | "pickup_board"
  | "tablet_two_columns"
  | "portrait_pickup"
  | "canvas_landscape"
  | "canvas_portrait"
  | "canvas_tablet";

export type MenuBoardFrameId =
  | "header"
  | "column_1"
  | "column_2"
  | "column_3"
  | "footer"
  | "canvas";

type MenuBoardOrientation = "landscape" | "portrait";

/** The screen shapes that a board is drawn for (Plan 40B phase 5). */
export type MenuBoardScreenShape = "landscape" | "portrait" | "tablet";

/** The size of each shape in board units; a screen scales it to fit. */
export const MENU_BOARD_SCREEN_SIZES: Readonly<
  Record<MenuBoardScreenShape, Readonly<{ width: number; height: number }>>
> = {
  landscape: { width: 1600, height: 900 },
  portrait: { width: 720, height: 1280 },
  tablet: { width: 1200, height: 900 },
};

type MenuBoardLayoutShape = Readonly<{
  orientation: MenuBoardOrientation;
  shape: MenuBoardScreenShape;
  /** A free canvas has the one frame "canvas", and its elements have rects. */
  canvas: boolean;
  frames: readonly MenuBoardFrameId[];
}>;

/**
 * The fixed layouts (a header frame and its columns) and the free canvas, for
 * each screen shape.
 */
export const MENU_BOARD_LAYOUTS: Readonly<
  Record<MenuBoardLayout, MenuBoardLayoutShape>
> = {
  three_columns: {
    orientation: "landscape",
    shape: "landscape",
    canvas: false,
    frames: ["header", "column_1", "column_2", "column_3"],
  },
  two_columns: {
    orientation: "landscape",
    shape: "landscape",
    canvas: false,
    frames: ["header", "column_1", "column_2"],
  },
  portrait_list: {
    orientation: "portrait",
    shape: "portrait",
    canvas: false,
    frames: ["header", "column_1", "footer"],
  },
  pickup_board: {
    orientation: "landscape",
    shape: "landscape",
    canvas: false,
    frames: ["header", "column_1", "column_2"],
  },
  tablet_two_columns: {
    orientation: "landscape",
    shape: "tablet",
    canvas: false,
    frames: ["header", "column_1", "column_2"],
  },
  portrait_pickup: {
    orientation: "portrait",
    shape: "portrait",
    canvas: false,
    frames: ["header", "column_1", "column_2"],
  },
  canvas_landscape: {
    orientation: "landscape",
    shape: "landscape",
    canvas: true,
    frames: ["canvas"],
  },
  canvas_portrait: {
    orientation: "portrait",
    shape: "portrait",
    canvas: true,
    frames: ["canvas"],
  },
  canvas_tablet: {
    orientation: "landscape",
    shape: "tablet",
    canvas: true,
    frames: ["canvas"],
  },
};

/** The stage of the order codes that a pickup list shows. */
type MenuBoardPickupStage = "preparing" | "ready";

/** A rectangle on the free canvas, in board units of the board's shape. */
export type MenuBoardRect = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export type MenuBoardHorizontalConstraint =
  "left" | "right" | "center" | "stretch" | "scale";
export type MenuBoardVerticalConstraint =
  "top" | "bottom" | "center" | "stretch" | "scale";

/** How an element moves when the board plays on another screen shape. */
export type MenuBoardConstraints = Readonly<{
  horizontal: MenuBoardHorizontalConstraint;
  vertical: MenuBoardVerticalConstraint;
}>;

export const MENU_BOARD_DEFAULT_CONSTRAINTS: MenuBoardConstraints = {
  horizontal: "scale",
  vertical: "scale",
};

/** An element in a frame of a fixed layout, at an ordering key. */
export type MenuBoardFramePlacement = Readonly<{
  frameId: Exclude<MenuBoardFrameId, "canvas">;
  order: number;
}>;

/**
 * An element on the free canvas: its rectangle and constraints, with `order`
 * as its stacking order (higher is in front). It is one atomic value, so two
 * moves of one element converge to one of them.
 */
export type MenuBoardCanvasPlacement = Readonly<{
  frameId: "canvas";
  order: number;
  rect: MenuBoardRect;
  constraints: MenuBoardConstraints;
}>;

/**
 * An element in an auto-layout stack on the free canvas (Plan 40B phase 5,
 * slice 8): the stack, its ordering key, and the element's own size. The
 * stack places it; the element keeps its size along the stack's direction.
 * It is one atomic value, as every placement is.
 */
export type MenuBoardStackPlacement = Readonly<{
  frameId: "stack";
  stackId: string;
  order: number;
  size: Readonly<{ width: number; height: number }>;
}>;

export type MenuBoardPlacement =
  | MenuBoardFramePlacement
  | MenuBoardCanvasPlacement
  | MenuBoardStackPlacement;

/** The smallest side of an element on the canvas, in board units. */
export const MENU_BOARD_MIN_SIDE = 16;
/** The largest coordinate on the canvas, in board units. */
export const MENU_BOARD_MAX_COORDINATE = 4000;

/**
 * `translations`: the element's text props in other menu languages (Plan
 * 103), each with the digest of the source text that it translates. Absent
 * on an element with none.
 */
type ElementBase = Readonly<{
  id: string;
  placement: MenuBoardPlacement;
  translations?: MenuTranslations<string>;
}>;

/** The props of each element kind. Each prop is one key in the document. */
export type MenuBoardElementProps =
  | Readonly<{
      kind: "heading";
      eyebrow: string;
      title: string;
      detail: string;
    }>
  | Readonly<{
      kind: "section";
      sectionId: string;
      note: string;
      /**
       * The item-row variant of this section (Plan 40B phase 5); absent to
       * use the board's default.
       */
      row?: MenuBoardItemRow;
    }>
  | Readonly<{
      kind: "featured";
      itemId: string;
      label: string;
      note: string;
      /**
       * How a product shows (Plan 40B, the Products panel): a card, a row, a
       * tile or a big price. Absent for the featured card of before.
       */
      look?: MenuBoardProductLook;
    }>
  | Readonly<{ kind: "order_qr"; title: string; detail: string }>
  | Readonly<{ kind: "pickup_codes"; stage: MenuBoardPickupStage; title: string }>
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{
      /**
       * Plan 40B, the image element: a photo from the shop's media library,
       * on a free canvas. A release names the library's address.
       */
      kind: "image";
      mediaId: string;
      altText: string;
      fit: MenuBoardImageFit;
      /**
       * How much of the image shows over what is under it, in whole per
       * cent from 10 to 100, as text. Absent for an image that hides it.
       */
      opacity?: string;
      /**
       * The radius of the image's corners in whole board units, from 0 to
       * 400, as text. Absent for square corners.
       */
      radius?: string;
    }>
  | Readonly<{
      /**
       * Plan 40B phase 5, slice 8: an auto-layout stack. It shows nothing
       * itself and places its elements one after another, with a gap
       * between them and padding inside its rect.
       */
      kind: "stack";
      direction: MenuBoardStackDirection;
      /** Whole board units, as text, from 0 to 400. */
      gap: string;
      padding: string;
      align: MenuBoardStackAlign;
    }>;

/** How an image fills its rect: cropped to fill it, or whole inside it. */
export type MenuBoardImageFit = "cover" | "contain";

export function isMenuBoardImageFit(value: unknown): value is MenuBoardImageFit {
  return value === "cover" || value === "contain";
}

/** A media ID of the shop's library, as Commerce names one. */
export function isMenuBoardMediaId(value: unknown): value is string {
  return typeof value === "string" && /^media_[0-9a-f]{32}$/u.test(value);
}

/** Whether an image element's props are valid values. */
const MENU_BOARD_IMAGE_OPACITY_LIMITS = { min: 10, max: 100 } as const;
const MENU_BOARD_IMAGE_RADIUS_LIMIT = 400;

function isWholeText(value: unknown, min: number, max: number): boolean {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,2})$/u.test(value))
    return false;
  const number = Number(value);
  return number >= min && number <= max;
}

export function isMenuBoardImageProps(
  props: Readonly<Record<string, unknown>>,
): boolean {
  return isMenuBoardMediaId(props.mediaId) && isMenuBoardImageFit(props.fit);
}

export type MenuBoardStackDirection = "vertical" | "horizontal";
/** Where a stack puts its elements across its direction. */
export type MenuBoardStackAlign = "start" | "center" | "end" | "stretch";
export const MENU_BOARD_STACK_SPACING_LIMIT = 400;

export function isMenuBoardStackDirection(
  value: unknown,
): value is MenuBoardStackDirection {
  return value === "vertical" || value === "horizontal";
}

export function isMenuBoardStackAlign(
  value: unknown,
): value is MenuBoardStackAlign {
  return (
    value === "start" ||
    value === "center" ||
    value === "end" ||
    value === "stretch"
  );
}

/** A gap or a padding: a whole number of board units, as text. */
function isMenuBoardStackSpacing(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(0|[1-9][0-9]{0,2})$/u.test(value) &&
    Number(value) <= MENU_BOARD_STACK_SPACING_LIMIT
  );
}

/** Whether a stack element's props are valid values. */
export function isMenuBoardStackProps(
  props: Readonly<Record<string, unknown>>,
): boolean {
  return (
    isMenuBoardStackDirection(props.direction) &&
    isMenuBoardStackSpacing(props.gap) &&
    isMenuBoardStackSpacing(props.padding) &&
    isMenuBoardStackAlign(props.align)
  );
}

export type MenuBoardElement = ElementBase & MenuBoardElementProps;
type MenuBoardElementKind = MenuBoardElement["kind"];

export type MenuBoardSnapshot = Readonly<{
  title: string;
  layout: MenuBoardLayout;
  /** The board's style tokens; empty for the default look. */
  style: MenuBoardStyle;
  /** Elements in a frame of the layout, by frame, then order, then ID. */
  elements: readonly MenuBoardElement[];
  /**
   * Elements whose frame the layout does not have, for example after two
   * people changed the layout and moved an element at the same time. A board
   * with one cannot be published until someone moves it.
   */
  unplaced: readonly MenuBoardElement[];
}>;

/** The text props of each kind; the other props are IDs. */
export const MENU_BOARD_TEXT_PROPS: Readonly<
  Record<MenuBoardElementKind, readonly string[]>
> = {
  heading: ["eyebrow", "title", "detail"],
  section: ["note"],
  featured: ["label", "note"],
  order_qr: ["title", "detail"],
  pickup_codes: ["title"],
  text: ["text"],
  image: ["altText"],
  stack: [],
};

export const MENU_BOARD_ID_PROPS: Readonly<
  Record<MenuBoardElementKind, readonly string[]>
> = {
  heading: [],
  section: ["sectionId"],
  featured: ["itemId"],
  order_qr: [],
  pickup_codes: ["stage"],
  text: [],
  image: ["mediaId", "fit"],
  stack: ["direction", "gap", "padding", "align"],
};

/**
 * The variants of the item-row component, which repeats for every item of a
 * section: the name and the price on one line, with dot leaders between
 * them, stacked over the description, with the price first, or as tiles.
 * The photo rows put each item's photo first: on a card with a label strip
 * (poster), over a rule with a number and the notes (catalogue), on the
 * ground with the name under it (gallery), or in a circle with the price
 * after the name (round). "thumbnail" puts a small round photo before the
 * name and the notes, and "compact" lists the names and notes in columns.
 */
export const MENU_BOARD_ITEM_ROWS = [
  "line",
  "leader",
  "stacked",
  "price_first",
  "tiles",
  "poster",
  "catalogue",
  "gallery",
  "thumbnail",
  "round",
  "compact",
] as const;
export type MenuBoardItemRow = (typeof MENU_BOARD_ITEM_ROWS)[number];

/**
 * The geometry of a band of photos (the designed menus), in board units,
 * as the board's CSS sets it: the gaps between cells and between rows, the
 * section's name above the photos, and the column at the left that holds
 * the name instead (at most 200 units, 22 per cent of the band, and its gap).
 */
export const MENU_BOARD_BAND = {
  cellGap: 24,
  rowGap: 12,
  title: 44,
  nameColumn: 200,
  nameShare: 0.22,
  nameGap: 32,
  /** A narrower band has the name of its section above the photos. */
  nameLeft: 900,
  /** A narrower cell sets the name of an item in a small text. */
  cellMin: 160,
} as const;

/**
 * The item rows that put each item's photo first, with the room under a
 * photo for its label, the padding of a card, and whether the photo fills
 * its cell (a crop) or shows whole in it.
 */
const PHOTO_ROWS: Readonly<
  Partial<Record<MenuBoardItemRow, Readonly<{ label: number; padding: number; crop: boolean }>>>
> = {
  poster: { label: 56, padding: 24, crop: true },
  catalogue: { label: 56, padding: 0, crop: false },
  gallery: { label: 52, padding: 0, crop: true },
  round: { label: 52, padding: 0, crop: false },
};

export function isMenuBoardPhotoRow(row: MenuBoardItemRow): boolean {
  return PHOTO_ROWS[row] !== undefined;
}

/** A section shown as a band of photos: its box and its number of items. */
type MenuBoardBand = Readonly<{ width: number; height: number; items: number }>;

export type MenuBoardBandGrid = Readonly<{
  /** The names stand at the left of the photos, not above them. */
  namesAtLeft: boolean;
  /** The cells of each band, in the order of the bands. */
  cells: readonly Readonly<{ columns: number; rows: number }>[];
  photo: Readonly<{ width: number; height: number }>;
  /** How well the photos show; a higher score is better. */
  score: number;
}>;

/**
 * One grid for all the bands of photos on a board that have the same item
 * row, so that their photos have one size and line up. It takes the width of
 * a cell that gives the largest photos. A band has as many rows as its box
 * holds, so a band with fewer items keeps empty cells.
 */
export function menuBoardBandGrid(row: MenuBoardItemRow, bands: readonly MenuBoardBand[]): MenuBoardBandGrid {
  const namesAtLeft = bandNamesAtLeft(row, bands);
  const boxes = bands.map((band) => ({
    width: namesAtLeft
      ? band.width - Math.min(MENU_BOARD_BAND.nameColumn, band.width * MENU_BOARD_BAND.nameShare) - MENU_BOARD_BAND.nameGap
      : band.width,
    height: namesAtLeft ? band.height : band.height - MENU_BOARD_BAND.title,
    items: Math.max(1, band.items),
  }));
  let best: MenuBoardBandGrid | null = null;
  for (const box of boxes)
    for (let count = 1; count <= box.items; count++) {
      const width = (box.width - (count - 1) * MENU_BOARD_BAND.cellGap) / count;
      if (width <= 0) break;
      // A band that is narrower than a cell would cut its photos off.
      if (boxes.some((other) => other.width < width - 1)) continue;
      const grid = bandGridOf(row, boxes, width, namesAtLeft);
      if (best === null || grid.score > best.score) best = grid;
    }
  return best ?? { namesAtLeft, cells: [], photo: { width: 0, height: 0 }, score: 0 };
}

/**
 * A gallery and a leaflet put the names at the left of the photos when each
 * band is wide and has a shelf for itself.
 */
function bandNamesAtLeft(row: MenuBoardItemRow, bands: readonly MenuBoardBand[]): boolean {
  const width = bands[0]?.width ?? 0;
  return (row === "round" || row === "gallery") && width > MENU_BOARD_BAND.nameLeft &&
    bands.every((band) => Math.abs(band.width - width) < 1);
}

function bandGridOf(
  row: MenuBoardItemRow,
  boxes: readonly MenuBoardBand[],
  cellWidth: number,
  namesAtLeft: boolean,
): MenuBoardBandGrid {
  const { cellGap, rowGap, cellMin } = MENU_BOARD_BAND;
  // How many cells of one side, with their gaps, a length holds.
  const held = (length: number, side: number, gap: number): number =>
    Math.max(1, Math.floor((length + gap + 1) / (side + gap)));
  const columns = boxes.map((box) => held(box.width, cellWidth, cellGap));
  const cellHeight = Math.min(...boxes.map((box, index) => {
    const rows = Math.ceil(box.items / (columns[index] ?? 1));
    return (box.height - (rows - 1) * rowGap) / rows;
  }));
  const { label, padding, crop } = PHOTO_ROWS[row] ?? { label: 0, padding: 0, crop: true };
  const photo = { width: cellWidth - padding, height: cellHeight - label - padding / 2 };
  return {
    namesAtLeft,
    cells: boxes.map((box, index) => ({
      columns: columns[index] ?? 1,
      rows: cellHeight <= 0
        ? Math.ceil(box.items / (columns[index] ?? 1))
        : held(box.height, cellHeight, rowGap),
    })),
    photo,
    score: photoScore(photo, crop) * Math.min(1, cellWidth / cellMin) ** 3,
  };
}

/**
 * A whole photo counts by its shorter side. A cropped photo counts by its
 * area, less a share for a cell much wider than 1.6 : 1, and with no part
 * above 1.3 : 1, which would crop a product's sides.
 */
function photoScore(photo: Readonly<{ width: number; height: number }>, crop: boolean): number {
  if (photo.width <= 0 || photo.height <= 0) return 0;
  if (!crop) return Math.min(photo.width, photo.height) ** 2;
  const height = Math.min(photo.height, photo.width * 1.3);
  const wide = photo.width / height;
  return photo.width * height * (wide > 1.6 ? (1.6 / wide) ** 2 : 1);
}

export function isMenuBoardItemRow(value: unknown): value is MenuBoardItemRow {
  return (
    typeof value === "string" &&
    (MENU_BOARD_ITEM_ROWS as readonly string[]).includes(value)
  );
}

/**
 * Props that an element may leave out. An element from before phase 5 has
 * none, and the document reads it as before.
 */
export const MENU_BOARD_OPTIONAL_PROPS: Readonly<
  Record<MenuBoardElementKind, readonly string[]>
> = {
  heading: [],
  section: ["row"],
  featured: ["look"],
  order_qr: [],
  pickup_codes: [],
  text: [],
  image: ["opacity", "radius"],
  stack: [],
};

/** Whether `value` is a valid value of an optional prop. */
export function isMenuBoardOptionalValue(key: string, value: unknown): boolean {
  return (key === "row" && isMenuBoardItemRow(value)) ||
    (key === "look" && isMenuBoardProductLook(value)) ||
    (key === "opacity" &&
      isWholeText(value, MENU_BOARD_IMAGE_OPACITY_LIMITS.min, MENU_BOARD_IMAGE_OPACITY_LIMITS.max)) ||
    (key === "radius" && isWholeText(value, 0, MENU_BOARD_IMAGE_RADIUS_LIMIT));
}

/**
 * The looks of a product on a board (Plan 40B, the Products panel). Each
 * shows the product's name and its live price and sold-out mark.
 */
export const MENU_BOARD_PRODUCT_LOOKS = ["card", "row", "tile", "price"] as const;
export type MenuBoardProductLook = (typeof MENU_BOARD_PRODUCT_LOOKS)[number];

export function isMenuBoardProductLook(value: unknown): value is MenuBoardProductLook {
  return typeof value === "string" && (MENU_BOARD_PRODUCT_LOOKS as readonly string[]).includes(value);
}

export function isMenuBoardLayout(value: unknown): value is MenuBoardLayout {
  return typeof value === "string" && Object.hasOwn(MENU_BOARD_LAYOUTS, value);
}

export function isMenuBoardFrameId(value: unknown): value is MenuBoardFrameId {
  return (
    value === "header" ||
    value === "column_1" ||
    value === "column_2" ||
    value === "column_3" ||
    value === "footer" ||
    value === "canvas"
  );
}

export function isMenuBoardHorizontalConstraint(
  value: unknown,
): value is MenuBoardHorizontalConstraint {
  return (
    value === "left" ||
    value === "right" ||
    value === "center" ||
    value === "stretch" ||
    value === "scale"
  );
}

export function isMenuBoardVerticalConstraint(
  value: unknown,
): value is MenuBoardVerticalConstraint {
  return (
    value === "top" ||
    value === "bottom" ||
    value === "center" ||
    value === "stretch" ||
    value === "scale"
  );
}

function isCoordinate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= -MENU_BOARD_MAX_COORDINATE &&
    value <= MENU_BOARD_MAX_COORDINATE
  );
}

function isSide(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= MENU_BOARD_MIN_SIDE &&
    value <= MENU_BOARD_MAX_COORDINATE
  );
}

export function isMenuBoardRect(value: unknown): value is MenuBoardRect {
  return (
    isRecord(value) &&
    Object.keys(value).length === 4 &&
    isCoordinate(value.x) &&
    isCoordinate(value.y) &&
    isSide(value.width) &&
    isSide(value.height)
  );
}

function isMenuBoardConstraints(
  value: unknown,
): value is MenuBoardConstraints {
  return (
    isRecord(value) &&
    Object.keys(value).length === 2 &&
    isMenuBoardHorizontalConstraint(value.horizontal) &&
    isMenuBoardVerticalConstraint(value.vertical)
  );
}

/** A placement from untrusted JSON, with exact keys for each kind. */
export function parseMenuBoardPlacement(
  value: unknown,
): MenuBoardPlacement | null {
  if (!isRecord(value) || !isMenuBoardOrder(value.order)) return null;
  if (value.frameId === "stack")
    return Object.keys(value).length === 4 &&
      isMenuBoardId(value.stackId) &&
      isRecord(value.size) &&
      Object.keys(value.size).length === 2 &&
      isSide(value.size.width) &&
      isSide(value.size.height)
      ? {
          frameId: "stack",
          stackId: value.stackId,
          order: value.order,
          size: { width: value.size.width, height: value.size.height },
        }
      : null;
  if (value.frameId === "canvas")
    return Object.keys(value).length === 4 &&
      isMenuBoardRect(value.rect) &&
      isMenuBoardConstraints(value.constraints)
      ? {
          frameId: "canvas",
          order: value.order,
          rect: {
            x: value.rect.x,
            y: value.rect.y,
            width: value.rect.width,
            height: value.rect.height,
          },
          constraints: {
            horizontal: value.constraints.horizontal,
            vertical: value.constraints.vertical,
          },
        }
      : null;
  return Object.keys(value).length === 2 &&
    isMenuBoardFrameId(value.frameId) &&
    value.frameId !== "canvas"
    ? { frameId: value.frameId, order: value.order }
    : null;
}

/**
 * Whether a placement fits a layout: a frame of a fixed layout, or the
 * canvas of a free canvas.
 */
export function placementFitsLayout(
  layout: MenuBoardLayout,
  placement: MenuBoardPlacement,
): boolean {
  return placement.frameId === "stack"
    ? MENU_BOARD_LAYOUTS[layout].canvas
    : layoutHasFrame(layout, placement.frameId);
}

/**
 * Where every element of a free canvas sits on a board of `size` (Plan 40B
 * phase 5, slice 8). A canvas element keeps its rect, or follows its
 * constraints on a screen of another size. A stack then places its
 * elements one after another inside its rect, less its padding: each keeps
 * its size along the stack's direction and takes its place across it by
 * the stack's alignment. An element that a stack cannot hold runs past its
 * end, as a fixed-size frame does in Figma.
 */
export function menuBoardCanvasRects(
  elements: readonly MenuBoardElement[],
  design: Readonly<{ width: number; height: number }>,
  size: Readonly<{ width: number; height: number }>,
): Map<string, MenuBoardRect> {
  const rects = new Map<string, MenuBoardRect>();
  const same = design.width === size.width && design.height === size.height;
  for (const element of elements) {
    if (element.placement.frameId !== "canvas") continue;
    rects.set(
      element.id,
      same
        ? element.placement.rect
        : resolveCanvasRect(
            element.placement.rect,
            element.placement.constraints,
            design,
            size,
          ),
    );
  }
  for (const stack of elements) {
    const box = rects.get(stack.id);
    if (stack.kind !== "stack" || box === undefined) continue;
    const padding = Number(stack.padding);
    const gap = Number(stack.gap);
    const vertical = stack.direction === "vertical";
    const children = elements
      .filter(
        (element) =>
          element.placement.frameId === "stack" &&
          element.placement.stackId === stack.id &&
          element.kind !== "stack",
      )
      .sort(compareMenuBoardElements);
    const crossStart = vertical ? box.x + padding : box.y + padding;
    const crossSize = Math.max(
      MENU_BOARD_MIN_SIDE,
      (vertical ? box.width : box.height) - 2 * padding,
    );
    let cursor = (vertical ? box.y : box.x) + padding;
    for (const child of children) {
      if (child.placement.frameId !== "stack") continue;
      const own = child.placement.size;
      const main = vertical ? own.height : own.width;
      const across =
        stack.align === "stretch"
          ? crossSize
          : Math.min(crossSize, vertical ? own.width : own.height);
      const offset =
        stack.align === "center"
          ? Math.round((crossSize - across) / 2)
          : stack.align === "end"
            ? crossSize - across
            : 0;
      rects.set(
        child.id,
        vertical
          ? { x: crossStart + offset, y: cursor, width: across, height: main }
          : { x: cursor, y: crossStart + offset, width: main, height: across },
      );
      cursor += main + gap;
    }
  }
  return rects;
}

/**
 * Where an element sits when a canvas board plays on a screen of another
 * size. Each constraint keeps a distance to an edge, keeps the centre,
 * stretches with the screen, or scales with it.
 */
export function resolveCanvasRect(
  rect: MenuBoardRect,
  constraints: MenuBoardConstraints,
  from: Readonly<{ width: number; height: number }>,
  to: Readonly<{ width: number; height: number }>,
): MenuBoardRect {
  const [x, width] = resolveAxis(
    rect.x,
    rect.width,
    from.width,
    to.width,
    constraints.horizontal === "left"
      ? "start"
      : constraints.horizontal === "right"
        ? "end"
        : constraints.horizontal,
  );
  const [y, height] = resolveAxis(
    rect.y,
    rect.height,
    from.height,
    to.height,
    constraints.vertical === "top"
      ? "start"
      : constraints.vertical === "bottom"
        ? "end"
        : constraints.vertical,
  );
  return {
    x: inside(x, width, to.width),
    y: inside(y, height, to.height),
    width,
    height,
  };
}

/**
 * A start that keeps the element on the screen when it fits, so that a
 * screen of another shape never cuts an element off at its edge.
 */
function inside(start: number, size: number, length: number): number {
  if (size >= length) return Math.min(0, Math.max(length - size, start));
  return Math.min(Math.max(0, start), length - size);
}

function resolveAxis(
  start: number,
  size: number,
  from: number,
  to: number,
  rule: "start" | "end" | "center" | "stretch" | "scale",
): readonly [number, number] {
  const delta = to - from;
  switch (rule) {
    case "start":
      return [start, size];
    case "end":
      return [start + delta, size];
    case "center":
      return [Math.round(start + delta / 2), size];
    case "stretch":
      return [start, Math.max(MENU_BOARD_MIN_SIDE, size + delta)];
    case "scale": {
      const ratio = from === 0 ? 1 : to / from;
      return [
        Math.round(start * ratio),
        Math.max(MENU_BOARD_MIN_SIDE, Math.round(size * ratio)),
      ];
    }
    default:
      return rule satisfies never;
  }
}

export function isMenuBoardElementKind(
  value: unknown,
): value is MenuBoardElementKind {
  return (
    value === "heading" ||
    value === "section" ||
    value === "featured" ||
    value === "order_qr" ||
    value === "pickup_codes" ||
    value === "text" ||
    value === "image" ||
    value === "stack"
  );
}

export function isMenuBoardPickupStage(
  value: unknown,
): value is MenuBoardPickupStage {
  return value === "preparing" || value === "ready";
}

export function isMenuBoardId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:-]{1,128}$/u.test(value);
}

/** Plain text with no lone surrogate and no carriage return. */
export function isMenuBoardText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MENU_BOARD_TEXT_LIMIT &&
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
      value,
    ) &&
    !value.includes("\r")
  );
}

export function isMenuBoardOrder(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 1_000_000
  );
}

/** Whether a frame belongs to a layout. */
export function layoutHasFrame(
  layout: MenuBoardLayout,
  frameId: MenuBoardFrameId,
): boolean {
  return MENU_BOARD_LAYOUTS[layout].frames.includes(frameId);
}

/** The elements of one frame, in display order. */
export function frameElements(
  snapshot: Pick<MenuBoardSnapshot, "elements">,
  frameId: MenuBoardFrameId,
): readonly MenuBoardElement[] {
  return snapshot.elements.filter(
    (element) => element.placement.frameId === frameId,
  );
}

export function compareMenuBoardElements(
  first: MenuBoardElement,
  second: MenuBoardElement,
): number {
  return (
    first.placement.frameId.localeCompare(second.placement.frameId) ||
    first.placement.order - second.placement.order ||
    first.id.localeCompare(second.id)
  );
}

/** The props of an element, without its ID and placement. */
export function menuBoardElementProps(
  element: MenuBoardElement,
): MenuBoardElementProps {
  switch (element.kind) {
    case "heading":
      return {
        kind: element.kind,
        eyebrow: element.eyebrow,
        title: element.title,
        detail: element.detail,
      };
    case "section":
      return {
        kind: element.kind,
        sectionId: element.sectionId,
        note: element.note,
        ...(element.row === undefined ? {} : { row: element.row }),
      };
    case "featured":
      return {
        kind: element.kind,
        itemId: element.itemId,
        label: element.label,
        note: element.note,
        ...(element.look === undefined ? {} : { look: element.look }),
      };
    case "order_qr":
      return {
        kind: element.kind,
        title: element.title,
        detail: element.detail,
      };
    case "pickup_codes":
      return { kind: element.kind, stage: element.stage, title: element.title };
    case "text":
      return { kind: element.kind, text: element.text };
    case "image":
      return {
        kind: element.kind,
        mediaId: element.mediaId,
        altText: element.altText,
        fit: element.fit,
        ...(element.opacity === undefined ? {} : { opacity: element.opacity }),
        ...(element.radius === undefined ? {} : { radius: element.radius }),
      };
    case "stack":
      return {
        kind: element.kind,
        direction: element.direction,
        gap: element.gap,
        padding: element.padding,
        align: element.align,
      };
    default:
      return element satisfies never;
  }
}

/** One element from untrusted JSON, such as a published release. */
export function parseMenuBoardElement(value: unknown): MenuBoardElement | null {
  if (!isRecord(value) || !isMenuBoardElementKind(value.kind)) return null;
  const placement = parseMenuBoardPlacement(value.placement);
  if (!isMenuBoardId(value.id) || placement === null) return null;
  const text = MENU_BOARD_TEXT_PROPS[value.kind];
  const ids = MENU_BOARD_ID_PROPS[value.kind];
  const optional = MENU_BOARD_OPTIONAL_PROPS[value.kind].filter((key) =>
    Object.hasOwn(value, key),
  );
  const translations = Object.hasOwn(value, "translations")
    ? parseMenuTranslationsJson(value.translations, text)
    : undefined;
  if (
    translations === null ||
    Object.keys(value).length !==
      3 +
        text.length +
        ids.length +
        optional.length +
        (translations === undefined ? 0 : 1)
  )
    return null;
  for (const key of text) if (!isMenuBoardText(value[key])) return null;
  for (const key of ids) if (!isMenuBoardId(value[key])) return null;
  for (const key of optional)
    if (!isMenuBoardOptionalValue(key, value[key])) return null;
  if (value.kind === "pickup_codes" && !isMenuBoardPickupStage(value.stage))
    return null;
  if (value.kind === "stack" && !isMenuBoardStackProps(value)) return null;
  if (value.kind === "image" && !isMenuBoardImageProps(value)) return null;
  return { ...value, placement } as MenuBoardElement;
}

/**
 * Style tokens of a board (Plan 40B phase 5): its colours, its two font
 * families and its type scale. Each token is optional; a board without a
 * token keeps the default look of the screens. Each token is one key in the
 * document, so two people who change two tokens both keep their change.
 */
export type MenuBoardFontFamily = "serif" | "sans" | "rounded" | "mono";

export const MENU_BOARD_TYPE_RATIOS = [
  "1.125",
  "1.2",
  "1.25",
  "1.333",
  "1.414",
  "1.5",
] as const;
export type MenuBoardTypeRatio = (typeof MENU_BOARD_TYPE_RATIOS)[number];

const MENU_BOARD_COLOR_TOKENS = [
  "background",
  "surface",
  "ink",
  "accent",
] as const;
export type MenuBoardColorToken = (typeof MENU_BOARD_COLOR_TOKENS)[number];

export const MENU_BOARD_STYLE_TOKENS = [
  ...MENU_BOARD_COLOR_TOKENS,
  "fontDisplay",
  "fontBody",
  "typeBase",
  "typeRatio",
  "itemRow",
] as const;
export type MenuBoardStyleToken = (typeof MENU_BOARD_STYLE_TOKENS)[number];

export type MenuBoardStyle = Readonly<{
  background?: string;
  surface?: string;
  ink?: string;
  accent?: string;
  fontDisplay?: MenuBoardFontFamily;
  fontBody?: MenuBoardFontFamily;
  /** The body text size in board units, from 12 to 32. */
  typeBase?: number;
  /** Each step of the type scale is this ratio times the step below it. */
  typeRatio?: MenuBoardTypeRatio;
  /** The board's default item-row variant; a section can choose another. */
  itemRow?: MenuBoardItemRow;
}>;

/** A new value of a token; null clears it back to the default. */
export type MenuBoardStyleChanges = Readonly<
  Partial<Record<MenuBoardStyleToken, string | number | null>>
>;

export const MENU_BOARD_TYPE_BASE_LIMITS = { min: 12, max: 32 } as const;

export function isMenuBoardStyleToken(
  value: unknown,
): value is MenuBoardStyleToken {
  return (
    typeof value === "string" &&
    (MENU_BOARD_STYLE_TOKENS as readonly string[]).includes(value)
  );
}

function isMenuBoardColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/u.test(value);
}

function isMenuBoardFontFamily(
  value: unknown,
): value is MenuBoardFontFamily {
  return (
    value === "serif" ||
    value === "sans" ||
    value === "rounded" ||
    value === "mono"
  );
}

/** Whether `value` is a valid value of `token`. */
export function isMenuBoardStyleValue(
  token: MenuBoardStyleToken,
  value: unknown,
): boolean {
  switch (token) {
    case "background":
    case "surface":
    case "ink":
    case "accent":
      return isMenuBoardColor(value);
    case "fontDisplay":
    case "fontBody":
      return isMenuBoardFontFamily(value);
    case "typeBase":
      return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= MENU_BOARD_TYPE_BASE_LIMITS.min &&
        value <= MENU_BOARD_TYPE_BASE_LIMITS.max
      );
    case "typeRatio":
      return (
        typeof value === "string" &&
        (MENU_BOARD_TYPE_RATIOS as readonly string[]).includes(value)
      );
    case "itemRow":
      return isMenuBoardItemRow(value);
    default:
      return token satisfies never;
  }
}

/** A style from untrusted JSON: known tokens with valid values only. */
export function parseMenuBoardStyle(value: unknown): MenuBoardStyle | null {
  if (!isRecord(value)) return null;
  const style: Record<string, unknown> = {};
  for (const [key, token] of Object.entries(value)) {
    if (!isMenuBoardStyleToken(key) || !isMenuBoardStyleValue(key, token))
      return null;
    style[key] = token;
  }
  return style as MenuBoardStyle;
}

/** Ready-made sets of tokens that a person starts from. Paper is the look of a board with no token. */
export const MENU_BOARD_STYLE_PRESETS: Readonly<
  Record<
    "paper" | "espresso" | "studio" | "linen" | "gallery" | "newsprint" | "white" | "night_market",
    Readonly<{ name: string; style: Required<Omit<MenuBoardStyle, "itemRow">> }>
  >
> = {
  paper: {
    name: "Paper",
    style: {
      background: "#f3ead9",
      surface: "#e9dcc5",
      ink: "#2a2219",
      accent: "#96481b",
      fontDisplay: "serif",
      fontBody: "sans",
      typeBase: 18,
      typeRatio: "1.25",
    },
  },
  espresso: {
    name: "Espresso",
    style: {
      background: "#17140f",
      surface: "#221e18",
      ink: "#f2ebdd",
      accent: "#d2b07a",
      fontDisplay: "serif",
      fontBody: "sans",
      typeBase: 18,
      typeRatio: "1.25",
    },
  },
  studio: {
    name: "Studio",
    style: {
      background: "#f6f5f3",
      surface: "#ffffff",
      ink: "#2a2927",
      accent: "#2a2927",
      fontDisplay: "sans",
      fontBody: "sans",
      typeBase: 18,
      typeRatio: "1.2",
    },
  },
  linen: {
    name: "Linen",
    style: {
      background: "#e9e8e4",
      surface: "#e9e8e4",
      ink: "#262522",
      accent: "#262522",
      fontDisplay: "sans",
      fontBody: "sans",
      typeBase: 16,
      typeRatio: "1.25",
    },
  },
  gallery: {
    name: "Gallery",
    style: {
      background: "#e5e5e3",
      surface: "#e5e5e3",
      ink: "#2f2f2e",
      accent: "#646461",
      fontDisplay: "sans",
      fontBody: "sans",
      typeBase: 17,
      typeRatio: "1.25",
    },
  },
  newsprint: {
    name: "Newsprint",
    style: {
      background: "#f3f3f2",
      surface: "#ffffff",
      ink: "#3b3b3a",
      accent: "#3b3b3a",
      fontDisplay: "sans",
      fontBody: "sans",
      typeBase: 16,
      typeRatio: "1.25",
    },
  },
  white: {
    name: "White",
    style: {
      background: "#ffffff",
      surface: "#ffffff",
      ink: "#222221",
      accent: "#6e6e6c",
      fontDisplay: "sans",
      fontBody: "sans",
      typeBase: 17,
      typeRatio: "1.25",
    },
  },
  night_market: {
    name: "Night market",
    style: {
      background: "#0f1020",
      surface: "#1b1c34",
      ink: "#f5f3ff",
      accent: "#f59e0b",
      fontDisplay: "sans",
      fontBody: "sans",
      typeBase: 20,
      typeRatio: "1.333",
    },
  },
};

/** The look of a board with no token: each token that a board does not set has this value. */
export const MENU_BOARD_DEFAULT_STYLE = MENU_BOARD_STYLE_PRESETS.paper.style;

/** WCAG AA for normal text; a menu read from across a shop needs at least this. */
export const READABLE_CONTRAST = 4.5;

/** The WCAG contrast ratio of two colours, from 1 to 21. */
export function contrastRatio(first: string, second: string): number {
  const light = Math.max(luminance(first), luminance(second));
  const dark = Math.min(luminance(first), luminance(second));
  return (light + 0.05) / (dark + 0.05);
}

function luminance(color: string): number {
  const channel = (offset: number): number => {
    const value = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/**
 * How a new board starts (Plan 40B, the start screen): the layout's own
 * template, a blank free canvas, or a designed menu. A designed menu is a
 * free canvas board with a style preset and an item row, filled from the
 * shop's menu.
 */
export const MENU_BOARD_STARTS = [
  "template",
  "blank",
  "poster",
  "catalogue",
  "gallery",
  "price_list",
  "leaflet",
  "night_market",
] as const;
export type MenuBoardStart = (typeof MENU_BOARD_STARTS)[number];
export type MenuBoardDesign = Exclude<MenuBoardStart, "template" | "blank">;

export function isMenuBoardStart(value: unknown): value is MenuBoardStart {
  return typeof value === "string" && (MENU_BOARD_STARTS as readonly string[]).includes(value);
}

export const MENU_BOARD_DESIGNS: Readonly<
  Record<
    MenuBoardDesign,
    Readonly<{
      name: string;
      detail: string;
      preset: keyof typeof MENU_BOARD_STYLE_PRESETS;
      itemRow: MenuBoardItemRow;
      /**
       * How the board lays out the menu: one band of photos across the board
       * for each section, the sections in columns, bands of photos over
       * lists in columns (a leaflet), or the order codes of a pickup board.
       */
      arrangement: "bands" | "columns" | "leaflet" | "pickup";
    }>
  >
> = {
  poster: { name: "Poster", detail: "One photo on each card", preset: "studio", itemRow: "poster", arrangement: "bands" },
  catalogue: { name: "Catalogue", detail: "Photos with a number and notes", preset: "linen", itemRow: "catalogue", arrangement: "bands" },
  gallery: { name: "Gallery", detail: "Rows of photos by section", preset: "gallery", itemRow: "gallery", arrangement: "bands" },
  price_list: { name: "Price list", detail: "Columns with small photos", preset: "newsprint", itemRow: "thumbnail", arrangement: "columns" },
  leaflet: { name: "Leaflet", detail: "Round photos, then lists", preset: "white", itemRow: "round", arrangement: "leaflet" },
  night_market: { name: "Night market", detail: "Pickup codes and the QR code", preset: "night_market", itemRow: "line", arrangement: "pickup" },
};

/** A start other than the template needs a free canvas layout. */
export function menuBoardStartFits(start: MenuBoardStart, layout: MenuBoardLayout): boolean {
  return start === "template" || MENU_BOARD_LAYOUTS[layout].canvas;
}

/** The style tokens that a start sets on a new board, or null for none. */
export function menuBoardStartStyle(start: MenuBoardStart): MenuBoardStyleChanges | null {
  if (start === "template" || start === "blank") return null;
  const design = MENU_BOARD_DESIGNS[start];
  return { ...MENU_BOARD_STYLE_PRESETS[design.preset].style, itemRow: design.itemRow };
}
