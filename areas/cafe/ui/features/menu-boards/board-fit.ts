import { MENU_BOARD_BAND } from "@kiji-kinetics/menu-board-crdt/board";

/**
 * Sets the lists of a board in the largest text with which each list fits
 * its box. The lists of a board share one text size, so that they read as
 * one menu. The labels of the photos share another size and one height, so
 * that all photos have one size.
 *
 * A list that is small in one column takes two or three columns in its box,
 * when its box is wide enough and the columns give a larger text.
 *
 * It measures the drawn board, because the names, their languages and the
 * fonts of the screen set the room that a list needs. The board's CSS reads
 * the result from each box: `--list-scale` (the text), `--list-gap` (the room
 * between the items), `--list-columns`, `--label-height`, `--name-height` and
 * `data-notes`; and `--name-scale` (the names of the sections) from the board.
 */

/** How the lists of some boxes show; the text and the gap are in per cent of the style's. */
type ListLook = Readonly<{
  notes: boolean;
  text: number;
  gap: number;
  columns: number;
}>;

/** What one number of columns gives: the boxes that show their whole list, and the two looks. */
type Fit = Readonly<{
  /** The boxes that hold their list, in `look`. */
  able: Boxes;
  look: ListLook;
  /** The look of a box that is too small for its list. */
  smallest: ListLook;
}>;

const FULL_SIZE: ListLook = { notes: true, text: 100, gap: 100, columns: 1 };
/** A full list gives up the room between its items before it takes a smaller text. */
const SMALLEST_GAP = 15;
/** The smallest text of a list, in board units: about 14 pixels on a TV. */
const SMALLEST_TEXT = 12;
/** A list has at most this number of columns in its box. */
const MOST_COLUMNS = 3;
/**
 * The least width of one column of a list, in board units: a name of 25
 * letters and its price are one line in the smallest text.
 */
const COLUMN_WIDTH = 220;
/**
 * A list in one column with a text below this, in per cent of the style's,
 * is small from afar: it then takes more columns. A list above it stays one
 * column, because its names then break in fewer lines.
 */
const SMALL_TEXT = 60;
/** The least height of a photo: this part of its width, up to a limit in board units. */
const PHOTO_WITH_NOTES = { part: 0.7, limit: 115 } as const;
const PHOTO_ALONE = { part: 0.5, limit: 88 } as const;

/** The name, the price and the notes under a photo. */
const LABEL = ".menu-board-item-label";
const SECTION_NAME = ".menu-board-section-title";
/** The room of a name that the grid of the bands counts, without the margin below it. */
const NAME_ROOM = MENU_BOARD_BAND.title - 8;
const ITEM_NAME = ".menu-board-item-name";
const ITEM_NOTES = ".menu-board-item-description";

type Boxes = readonly HTMLElement[];

export function fitLists(board: HTMLElement): void {
  // A list is in a section on the canvas, or in a column of a fixed layout.
  const boxes = [
    ...board.querySelectorAll<HTMLElement>(
      ".menu-board-canvas-element.menu-board-element-section, .menu-board-column:has(.menu-board-element-section)",
    ),
  ];
  if (boxes.length === 0) return;
  board.style.removeProperty("--name-scale");
  const texts = [
    boxes.filter(hasLabels),
    boxes.filter((box) => !hasLabels(box)),
  ].map(fitBoxes);
  fitNames(board, Math.min(...texts) / 100);
  shareHeights(boxes.filter(hasLabels));
}

/** The names of the sections have one size on the whole board, with which the longest word fits. */
function fitNames(board: HTMLElement, scale: number): void {
  board.style.setProperty("--name-scale", String(scale));
  const parts = [
    ...board.querySelectorAll<HTMLElement>(
      `.menu-board-element-section > ${SECTION_NAME}`,
    ),
  ].map((name) => name.clientWidth / name.scrollWidth);
  const part = Math.min(1, ...parts);
  if (part < 1)
    board.style.setProperty(
      "--name-scale",
      String(Math.floor(scale * part * 100) / 100),
    );
}

/** The most columns of each box, measured one time for a fit. */
const columnLimits = new WeakMap<HTMLElement, number>();

/** Gives the boxes their shared look, and tells its text size. */
function fitBoxes(boxes: Boxes): number {
  for (const box of boxes) columnLimits.set(box, mostColumns(box));
  const widest = Math.max(1, ...boxes.map(columnLimit));
  let best = fitInColumns(boxes, 1);
  let shown = best;
  for (let columns = 2; columns <= widest && isSmall(best, boxes); columns++) {
    shown = fitInColumns(boxes, columns);
    if (isBetter(shown, best)) best = shown;
  }
  // The boxes show the last number of columns that was measured.
  if (shown !== best) {
    show(boxes, best.smallest);
    show(best.able, best.look);
  }
  return best.look.text;
}

/** Whether more columns can help: a list is cut off or has a small text. */
function isSmall(fit: Fit, boxes: Boxes): boolean {
  return fit.able.length < boxes.length || fit.look.text < SMALL_TEXT;
}

/**
 * Whether `next`, with one more column, shows the lists better than `best`:
 * more whole lists, then the notes, then a larger text. When no list is
 * whole in either, more columns cut off less.
 */
function isBetter(next: Fit, best: Fit): boolean {
  if (next.able.length !== best.able.length)
    return next.able.length > best.able.length;
  if (next.able.length === 0) return true;
  if (next.look.notes !== best.look.notes) return next.look.notes;
  return next.look.text > best.look.text;
}

/** The largest look of the boxes with their lists in `columns` columns; the boxes show it. */
function fitInColumns(boxes: Boxes, columns: number): Fit {
  const full = { ...FULL_SIZE, columns };
  if (holdAll(boxes, full)) return { able: boxes, look: full, smallest: full };
  const notesText = smallestText(boxes, [ITEM_NAME, ITEM_NOTES]);
  const smallest = {
    notes: false,
    text: smallestText(boxes, [ITEM_NAME]),
    gap: SMALLEST_GAP,
    columns,
  };
  show(boxes, smallest);
  // A box that is too small for any text keeps the smallest one, and does
  // not make the other lists small.
  const able = boxes.filter(holds);
  if (able.length === 0) return { able, look: smallest, smallest };
  const withNotes = { ...smallest, notes: true, text: notesText };
  const look = holdAll(able, withNotes) ? withNotes : smallest;
  const text = largest(look.text, 2, (size) =>
    holdAll(able, { ...look, text: size }),
  );
  const gap = largest(look.gap, 10, (size) =>
    holdAll(able, { ...look, text, gap: size }),
  );
  show(able, { ...look, text, gap });
  return { able, look: { ...look, text, gap }, smallest };
}

function columnLimit(box: HTMLElement): number {
  return columnLimits.get(box) ?? 1;
}

/**
 * The most columns that the lists of a box can take. A list whose row is a
 * grid of its own (tiles, the photo rows, the compact row) has one. The CSS
 * of the list sets the room between two columns.
 */
function mostColumns(box: HTMLElement): number {
  const lists = [...box.querySelectorAll<HTMLElement>(".menu-board-items")].map(
    (list) => getComputedStyle(list),
  );
  const [first] = lists;
  if (first === undefined || lists.some((list) => list.display !== "block"))
    return 1;
  const gap = Number.parseFloat(first.columnGap) || 0;
  const columns = Math.floor((box.clientWidth + gap) / (COLUMN_WIDTH + gap));
  return Math.max(1, Math.min(MOST_COLUMNS, columns));
}

/** The largest number from `low` to 100 that fits, to a `step`, when `low` fits. */
function largest(
  low: number,
  step: number,
  fits: (size: number) => boolean,
): number {
  if (fits(100)) return 100;
  let held = low;
  let over = 100;
  while (over - held > step) {
    const middle = Math.floor((held + over) / 2);
    if (fits(middle)) held = middle;
    else over = middle;
  }
  return held;
}

/** The size, in per cent, that brings the smallest of these texts to its limit; the lists show at full size now. */
function smallestText(boxes: Boxes, texts: readonly string[]): number {
  const sizes = boxes
    .flatMap((box) => [
      ...box.querySelectorAll<HTMLElement>(".menu-board-items"),
    ])
    .flatMap((list) =>
      texts.map((text) => list.querySelector<HTMLElement>(text)),
    )
    .flatMap((text) =>
      text === null || text.offsetParent === null
        ? []
        : [Number.parseFloat(getComputedStyle(text).fontSize)],
    );
  return Math.min(
    100,
    Math.ceil((100 * SMALLEST_TEXT) / Math.min(...sizes, 100)),
  );
}

function show(boxes: Boxes, look: ListLook): void {
  for (const box of boxes) {
    box.dataset["notes"] = look.notes ? "on" : "off";
    box.style.setProperty("--list-scale", String(look.text / 100));
    box.style.setProperty("--list-gap", String(look.gap / 100));
    // One column is the list as it is, with no column layout (the CSS).
    box.style.removeProperty("--list-columns");
  }
  const inColumns = boxes.filter(
    (box) => Math.min(look.columns, columnLimit(box)) > 1,
  );
  // Safari keeps the height of a column layout when its text gets another
  // size, and the list then seems too long for its box. So each list is laid
  // out with no columns first, and takes its columns anew.
  inColumns[0]?.getBoundingClientRect();
  for (const box of inColumns)
    box.style.setProperty(
      "--list-columns",
      String(Math.min(look.columns, columnLimit(box))),
    );
  shareHeights(boxes.filter(hasLabels));
}

/** Gives the names and the labels of the photo bands one height each, so that the photos of all bands line up. */
function shareHeights(bands: Boxes): void {
  const parts = [
    ["--name-height", SECTION_NAME, NAME_ROOM],
    ["--label-height", LABEL, 0],
  ] as const;
  for (const band of bands)
    for (const [variable] of parts) band.style.removeProperty(variable);
  const heights = parts.map(
    ([variable, part, least]) =>
      [
        variable,
        Math.max(
          least,
          ...bands
            .flatMap((band) => [...band.querySelectorAll<HTMLElement>(part)])
            .map((element) => element.offsetHeight),
        ),
      ] as const,
  );
  for (const band of bands)
    for (const [variable, height] of heights)
      band.style.setProperty(variable, `${height}px`);
}

function holdAll(boxes: Boxes, look: ListLook): boolean {
  show(boxes, look);
  return boxes.every(holds);
}

/** Whether a box shows its whole list, in layout sizes: the scale of the board on the screen does not count. */
function holds(box: HTMLElement): boolean {
  return (
    box.scrollHeight <= box.clientHeight + 1 &&
    [...box.querySelectorAll<HTMLElement>(`.menu-board-items, ${LABEL}`)].every(
      (part) => part.scrollWidth <= part.clientWidth + 1,
    ) &&
    photosShow(box)
  );
}

/** Whether a box holds photos with labels under them. */
function hasLabels(box: HTMLElement): boolean {
  return box.querySelector(LABEL) !== null;
}

/** Whether the photos of a band have room; all photos of a band have one size. */
function photosShow(box: HTMLElement): boolean {
  const photo = box.querySelector<HTMLElement>(
    `.menu-board-item:has(> ${LABEL}) > :is(.menu-board-photo, .menu-board-photo-frame)`,
  );
  const { part, limit } =
    box.dataset["notes"] === "on" ? PHOTO_WITH_NOTES : PHOTO_ALONE;
  return (
    photo === null ||
    photo.offsetHeight >= Math.min(limit, photo.offsetWidth * part)
  );
}
