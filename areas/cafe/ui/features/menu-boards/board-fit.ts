import { MENU_BOARD_BAND } from "@kiji-kinetics/menu-board-crdt/board";

/**
 * Sets the lists of a board in the largest text with which each list fits
 * its box. The lists of a board share one text size, so that they read as
 * one menu. The labels of the photos share another size and one height, so
 * that all photos have one size.
 *
 * It measures the drawn board, because the names, their languages and the
 * fonts of the screen set the room that a list needs. The board's CSS reads
 * the result from each box: `--list-scale` (the text), `--list-gap` (the room
 * between the items), `--label-height`, `--name-height` and `data-notes`; and
 * `--name-scale` (the names of the sections) from the board.
 */

/** How the lists of some boxes show; the text and the gap are in per cent of the style's. */
type ListLook = Readonly<{ notes: boolean; text: number; gap: number }>;

const FULL_SIZE: ListLook = { notes: true, text: 100, gap: 100 };
/** A full list gives up the room between its items before it takes a smaller text. */
const SMALLEST_GAP = 15;
/** The smallest text of a list, in board units: about 14 pixels on a TV. */
const SMALLEST_TEXT = 12;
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

/** Gives the boxes their shared look, and tells its text size. */
function fitBoxes(boxes: Boxes): number {
  if (holdAll(boxes, FULL_SIZE)) return FULL_SIZE.text;
  const notesText = smallestText(boxes, [ITEM_NAME, ITEM_NOTES]);
  const smallest = {
    notes: false,
    text: smallestText(boxes, [ITEM_NAME]),
    gap: SMALLEST_GAP,
  };
  show(boxes, smallest);
  // A box that is too small for any text keeps the smallest one, and does
  // not make the other lists small.
  const able = boxes.filter(holds);
  if (able.length === 0) return smallest.text;
  const withNotes = { notes: true, text: notesText, gap: SMALLEST_GAP };
  const look = holdAll(able, withNotes) ? withNotes : smallest;
  const text = largest(look.text, 2, (size) =>
    holdAll(able, { ...look, text: size }),
  );
  const gap = largest(look.gap, 10, (size) =>
    holdAll(able, { ...look, text, gap: size }),
  );
  show(able, { ...look, text, gap });
  return text;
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
  }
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
