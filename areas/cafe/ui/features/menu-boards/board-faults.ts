import type { MenuBoardFault } from "@kiji-kinetics/cafe-control-api";
import {
  READABLE_CONTRAST,
  contrastRatio,
} from "@kiji-kinetics/menu-board-crdt/board";
import { assertNever } from "@kiji-kinetics/std";

/**
 * What a guest cannot read on a drawn board, measured in the page: a text
 * that a box or the edge of the board hides, a text behind another element,
 * a text in a colour close to its background, and an image that did not
 * load. The screenshot shows the rest, such as an empty corner. It also
 * names a font of the board that did not load: the letters of the picture
 * then differ from those of a screen.
 */

/** The texts that a fault names; its count tells of the others. */
const NAMED_TEXTS = 4;
const TEXT_LIMIT = 60;
/**
 * The part of the text size that a box may hide with no fault: the line of a
 * large title is lower than its letters, so the letters leave the line.
 */
const HIDDEN_PART = 0.3;
/** WCAG AA asks less contrast of a text of this size, in pixels. */
const LARGE_TEXT = 24;
const LARGE_TEXT_CONTRAST = 3;

/** One text on the board, with the lines that it takes on the screen. */
type BoardText = Readonly<{
  words: string;
  parent: HTMLElement;
  element: Element | null;
  lines: readonly DOMRect[];
}>;

type TextFault = Exclude<
  MenuBoardFault,
  { kind: "image_missing" | "font_missing" }
>;

export function boardFaults(page: Document): MenuBoardFault[] {
  const board = page.querySelector<HTMLElement>(".menu-board");
  if (board === null) throw new Error("The page has no board");
  const texts = boardTexts(page, board);
  const contrastOf = contrastReader(page, board);
  const found = texts.flatMap((text) => [
    ...(cutOff(board, text) ?? covered(page, texts, text) ?? []),
    ...(lowContrast(page, contrastOf, text) ?? []),
  ]);
  return [
    ...byElement(found),
    ...missingImages(board),
    ...missingFonts(page, texts.some(isLatin)),
  ];
}

function boardTexts(page: Document, board: HTMLElement): readonly BoardText[] {
  const texts: BoardText[] = [];
  const walker = page.createTreeWalker(board, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    const words = (node.textContent ?? "").trim();
    if (
      parent === null ||
      words.length === 0 ||
      getComputedStyle(parent).visibility === "hidden"
    )
      continue;
    const range = page.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter(
      (line) => line.width > 0 && line.height > 0,
    );
    if (lines.length > 0)
      texts.push({
        words:
          words.length > TEXT_LIMIT ? `${words.slice(0, TEXT_LIMIT)}…` : words,
        parent,
        element: parent.closest("[data-element-id]"),
        lines,
      });
  }
  return texts;
}

/** One fault for each element and kind, with the worst value of its texts. */
function byElement(faults: readonly TextFault[]): readonly TextFault[] {
  const groups = new Map<string, TextFault>();
  for (const fault of faults) {
    const cover = fault.kind === "text_covered" ? fault.coveredBy : "";
    const key = [fault.kind, fault.elementId, cover].join(" ");
    const group = groups.get(key);
    groups.set(key, group === undefined ? fault : worseOf(group, fault));
  }
  return [...groups.values()];
}

function worseOf(group: TextFault, fault: TextFault): TextFault {
  const texts = {
    texts: [...group.texts, ...fault.texts].slice(0, NAMED_TEXTS),
    count: group.count + fault.count,
  };
  switch (group.kind) {
    case "text_cut_off":
      return fault.kind !== "text_cut_off"
        ? group
        : {
            ...group,
            ...texts,
            hiddenWidth: Math.max(group.hiddenWidth, fault.hiddenWidth),
            hiddenHeight: Math.max(group.hiddenHeight, fault.hiddenHeight),
          };
    case "text_covered":
      return { ...group, ...texts };
    case "low_contrast":
      return fault.kind !== "low_contrast"
        ? group
        : { ...(fault.contrast < group.contrast ? fault : group), ...texts };
    default:
      return assertNever(group);
  }
}

function named(text: BoardText) {
  return {
    elementId: elementIdOf(text.element),
    texts: [text.words],
    count: 1,
  };
}

/** The fault of a text that a box or the board hides in part, or null. */
function cutOff(board: HTMLElement, text: BoardText): TextFault[] | null {
  const scale = board.getBoundingClientRect().width / board.offsetWidth;
  const style = getComputedStyle(text.parent);
  const allowed = Number.parseFloat(style.fontSize) * HIDDEN_PART;
  const all = union(text.lines);
  const shown = visibleArea(board, text.parent);
  const past = (...sides: readonly number[]): number => {
    const units = Math.max(...sides) / scale;
    return units > allowed ? Math.ceil(units) : 0;
  };
  const hiddenHeight = past(shown.top - all.top, all.bottom - shown.bottom);
  const hiddenWidth = Math.max(
    past(shown.left - all.left, all.right - shown.right),
    // A name that ends in "…" is cut off, also by one letter.
    style.textOverflow === "ellipsis"
      ? text.parent.scrollWidth - text.parent.clientWidth
      : 0,
  );
  return hiddenWidth === 0 && hiddenHeight === 0
    ? null
    : [{ kind: "text_cut_off", ...named(text), hiddenWidth, hiddenHeight }];
}

type Area = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

/** The part of the screen where `node` can show: inside each box that clips. */
function visibleArea(board: HTMLElement, node: HTMLElement): Area {
  let area: Area = board.getBoundingClientRect();
  for (
    let box: HTMLElement | null = node;
    box !== null && box !== board;
    box = box.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(box);
    const rect = box.getBoundingClientRect();
    area = {
      left:
        overflowX === "visible" ? area.left : Math.max(area.left, rect.left),
      right:
        overflowX === "visible" ? area.right : Math.min(area.right, rect.right),
      top: overflowY === "visible" ? area.top : Math.max(area.top, rect.top),
      bottom:
        overflowY === "visible"
          ? area.bottom
          : Math.min(area.bottom, rect.bottom),
    };
  }
  return area;
}

function union(rects: readonly DOMRect[]): Area {
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    top: Math.min(...rects.map((rect) => rect.top)),
    right: Math.max(...rects.map((rect) => rect.right)),
    bottom: Math.max(...rects.map((rect) => rect.bottom)),
  };
}

/** The fault of a text with another element in front of it, or null. */
function covered(
  page: Document,
  texts: readonly BoardText[],
  text: BoardText,
): TextFault[] | null {
  for (const line of text.lines)
    for (const part of [0.1, 0.5, 0.9])
      for (const top of behind(page, line, part)) {
        const other = top.closest("[data-element-id]");
        if (other === text.element) break;
        if (other !== null && hides(texts, top, other, line))
          return [
            {
              kind: "text_covered",
              ...named(text),
              coveredBy: elementIdOf(other),
            },
          ];
      }
  return null;
}

/** What the page draws at one part of a line, from the front to the back. */
function behind(
  page: Document,
  line: DOMRect,
  part: number,
): readonly Element[] {
  return page.elementsFromPoint(
    line.left + line.width * part,
    line.top + line.height / 2,
  );
}

/** Whether `top`, a part of the element `other`, hides a line behind it. */
function hides(
  texts: readonly BoardText[],
  top: Element,
  other: Element,
  line: DOMRect,
): boolean {
  return (
    isImage(top) ||
    hasBackground(top) ||
    texts.some(
      (text) =>
        text.element === other &&
        text.lines.some(
          (own) =>
            Math.min(own.right, line.right) - Math.max(own.left, line.left) >
              2 &&
            Math.min(own.bottom, line.bottom) - Math.max(own.top, line.top) >
              line.height * HIDDEN_PART,
        ),
    )
  );
}

function isImage(element: Element): boolean {
  return element instanceof HTMLImageElement || element instanceof SVGElement;
}

function hasBackground(element: Element): boolean {
  return getComputedStyle(element).backgroundColor !== "rgba(0, 0, 0, 0)";
}

/**
 * The fault of a text whose colour is close to its background, or null. The
 * name of a sold-out item is grey on purpose, and no one colour stands
 * behind a text on an image.
 */
function lowContrast(
  page: Document,
  contrastOf: ContrastReader,
  text: BoardText,
): TextFault[] | null {
  if (text.parent.closest('[data-sold-out="true"]') !== null) return null;
  const [line] = text.lines;
  const ground =
    line === undefined
      ? undefined
      : behind(page, line, 0.5).find(
          (part) => isImage(part) || hasBackground(part),
        );
  if (ground === undefined || isImage(ground)) return null;
  const { contrast, needed } = contrastOf(text.parent, ground);
  return contrast >= needed
    ? null
    : [
        {
          kind: "low_contrast",
          ...named(text),
          contrast: Math.floor(contrast * 10) / 10,
          needed,
        },
      ];
}

type ContrastReader = (
  text: Element,
  ground: Element,
) => Readonly<{ contrast: number; needed: number }>;

/**
 * Reads the contrast of a text and what it needs. The style of a board sets
 * the ink and the accent. The renderer mixes its quieter colours from them, so
 * a change of the style hardly moves these: they need the lower contrast.
 */
function contrastReader(page: Document, board: Element): ContrastReader {
  const hexOf = colorReader(page);
  const style = getComputedStyle(board);
  const own = ["--board-ink", "--board-accent"].map((name) =>
    hexOf(style.getPropertyValue(name)),
  );
  return (text, ground) => {
    const { color, fontSize } = getComputedStyle(text);
    const ink = hexOf(color);
    return {
      contrast: contrastRatio(
        ink,
        hexOf(getComputedStyle(ground).backgroundColor),
      ),
      needed:
        own.includes(ink) && Number.parseFloat(fontSize) < LARGE_TEXT
          ? READABLE_CONTRAST
          : LARGE_TEXT_CONTRAST,
    };
  };
}

/** Reads any CSS colour as #rrggbb: a style may give a mix of two colours. */
function colorReader(page: Document): (color: string) => string {
  const canvas = page.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("The page draws no canvas");
  return (color) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(
      0,
      0,
      1,
      1,
    ).data;
    return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
  };
}

function missingImages(board: HTMLElement): readonly MenuBoardFault[] {
  const failed = [...board.querySelectorAll("img")]
    .filter((image) => !image.complete || image.naturalWidth === 0)
    .map((image) => ({ box: image, altText: image.alt }));
  const absent = [...board.querySelectorAll(".menu-board-image-missing")].map(
    (box) => ({ box, altText: box.getAttribute("aria-label") ?? "" }),
  );
  return [...failed, ...absent].map(({ box, altText }) => ({
    kind: "image_missing",
    elementId: elementIdOf(box.closest("[data-element-id]")),
    altText,
  }));
}

/** Whether a text has a Latin letter or a digit: each family of a board holds them. */
function isLatin(text: BoardText): boolean {
  return /[0-9A-Za-z]/u.test(text.words);
}

/**
 * The fonts that the texts of the page asked for and did not get. A board
 * with a Latin text (`latin`) sets it in a font of the Portal: when no font
 * at all is there, the page did not get to the Portal's fonts, and the fault
 * names no family.
 */
function missingFonts(
  page: Document,
  latin: boolean,
): readonly MenuBoardFault[] {
  const families = new Set<string>();
  let loaded = 0;
  page.fonts.forEach((font) => {
    if (font.status === "loaded") loaded += 1;
    else if (font.status === "error" || font.status === "loading")
      families.add(font.family.replaceAll(/^["']|["']$/gu, ""));
  });
  return families.size > 0 || (latin && loaded === 0)
    ? [{ kind: "font_missing", families: [...families].sort() }]
    : [];
}

function elementIdOf(element: Element | null): string {
  return element?.getAttribute("data-element-id") ?? "";
}
