import { MENU_BOARD_BAND } from "@kiji-kinetics/menu-board-crdt/board";

type ListLook = Readonly<{
  notes: boolean;
  text: number;
  gap: number;
  columns: number;
}>;

type Fit = Readonly<{
  able: Boxes;
  look: ListLook;
  smallest: ListLook;
}>;

const FULL_SIZE: ListLook = { notes: true, text: 100, gap: 100, columns: 1 };
const SMALLEST_GAP = 15;
const SMALLEST_TEXT = 12;
const MOST_COLUMNS = 3;
const COLUMN_WIDTH = 220;
const SMALL_TEXT = 60;
const PHOTO_WITH_NOTES = { part: 0.7, limit: 115 } as const;
const PHOTO_ALONE = { part: 0.5, limit: 88 } as const;

const LABEL = ".menu-board-item-label";
const SECTION_NAME = ".menu-board-section-title";
const NAME_ROOM = MENU_BOARD_BAND.title - 8;
const ITEM_NAME = ".menu-board-item-name";
const ITEM_NOTES = ".menu-board-item-description";

type Boxes = readonly HTMLElement[];

const CODE_SCALES = [1, 0.8, 0.64, 0.5, 0.4];

function fitCodes(board: HTMLElement): void {
  for (const list of board.querySelectorAll<HTMLElement>(".menu-board-pickup"))
    for (const scale of CODE_SCALES) {
      list.style.setProperty("--code-scale", String(scale));
      if (holdsCodes(list)) break;
    }
}

function holdsCodes(list: HTMLElement): boolean {
  const { bottom } = list.getBoundingClientRect();
  return [...list.children].every(
    (part) =>
      part.getBoundingClientRect().bottom <= bottom + 0.5 &&
      part.scrollWidth <= part.clientWidth,
  );
}

export function fitLists(board: HTMLElement): void {
  fitCodes(board);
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

const columnLimits = new WeakMap<HTMLElement, number>();

function fitBoxes(boxes: Boxes): number {
  for (const box of boxes) columnLimits.set(box, mostColumns(box));
  const widest = Math.max(1, ...boxes.map(columnLimit));
  let best = fitInColumns(boxes, 1);
  let shown = best;
  for (let columns = 2; columns <= widest && isSmall(best, boxes); columns++) {
    shown = fitInColumns(boxes, columns);
    if (isBetter(shown, best)) best = shown;
  }
  if (shown !== best) {
    show(boxes, best.smallest);
    show(best.able, best.look);
  }
  return best.look.text;
}

function isSmall(fit: Fit, boxes: Boxes): boolean {
  return fit.able.length < boxes.length || fit.look.text < SMALL_TEXT;
}

function isBetter(next: Fit, best: Fit): boolean {
  if (next.able.length !== best.able.length)
    return next.able.length > best.able.length;
  if (next.able.length === 0) return true;
  if (next.look.notes !== best.look.notes) return next.look.notes;
  return next.look.text > best.look.text;
}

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
    box.style.removeProperty("--list-columns");
  }
  const inColumns = boxes.filter(
    (box) => Math.min(look.columns, columnLimit(box)) > 1,
  );
  inColumns[0]?.getBoundingClientRect();
  for (const box of inColumns)
    box.style.setProperty(
      "--list-columns",
      String(Math.min(look.columns, columnLimit(box))),
    );
  shareHeights(boxes.filter(hasLabels));
}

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

function holds(box: HTMLElement): boolean {
  return (
    box.scrollHeight <= box.clientHeight + 1 &&
    [...box.querySelectorAll<HTMLElement>(`.menu-board-items, ${LABEL}`)].every(
      (part) => part.scrollWidth <= part.clientWidth + 1,
    ) &&
    photosShow(box)
  );
}

function hasLabels(box: HTMLElement): boolean {
  return box.querySelector(LABEL) !== null;
}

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
