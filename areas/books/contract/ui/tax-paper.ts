// The paper route of a return (Plan 113, design 5, route 1): the blank form
// of the tax office with the amounts of the return written into its boxes.
// A layout says where each box of a return form is on the blank PDF. The
// marks of a form are the text to draw, in PDF points; the page draws them
// on the blank form in the browser, and a journey checks that each box of a
// return has its place (proof 6). This file knows no PDF library.
//
// The blank forms are scans with no text layer and no form fields, so each
// position was measured on the page. A layout names the exact PDF and the
// day it was read; a new form of the tax office needs a new layout.
import type {
  BooksReturnBox,
  BooksReturnForm,
  BooksReturnView,
} from "./tax-return.ts";
import { CONSUMPTION_PAPER } from "./tax-paper-consumption.ts";
import { CORPORATE_PAPER } from "./tax-paper-corporate.ts";
import { SCHEDULE_PAPER } from "./tax-paper-schedules.ts";

/**
 * One place on the page. Each length is in PDF points; `x` and `y` are from
 * the bottom left of the page, as PDF draws. `page` is the index of the page
 * in the PDF, from 0.
 * - `cells`: the form prints one cell for each digit. `right` is the right
 *   edge of the last cell, `pitch` the width of one cell and `count` the
 *   number of cells. The digits fill the cells from the right.
 * - `line`: a free field. The text ends at `right`.
 */
export type BooksPaperPlace = Readonly<
  | {
      kind: "cells";
      page: number;
      right: number;
      baseline: number;
      pitch: number;
      count: number;
      size: number;
    }
  | {
      kind: "line";
      page: number;
      right: number;
      baseline: number;
      size: number;
    }
>;

/**
 * Where the value of one box goes.
 * - `amount`: the amount of the box. A negative amount gets the triangle (△)
 *   of the tax office before its digits, or a minus sign when the form asks
 *   for one (`negative: "minus"`, as the consumption tax return does).
 *   `zeros` is the count of the last digits that the form prints, such as
 *   the "000" of a base in thousands: those zeros are not drawn, so `place`
 *   ends before the printed digits. An amount that does not end with them
 *   goes to the boxes that the person writes by hand.
 * - `digits`: the `run`-th group of digits of the text of the box, from 0,
 *   such as the year, the month and the day of "令和8年4月1日".
 * - `text`: the text of the box when it is plain ASCII, such as "95.00".
 * - `hand`: the person writes the box by hand, for example a name in kanji.
 *   The page lists these boxes next to the button.
 */
export type BooksPaperField = Readonly<
  | {
      value: "amount";
      place: BooksPaperPlace;
      zeros?: number;
      negative?: "triangle" | "minus";
    }
  | { value: "digits"; run: number; place: BooksPaperPlace }
  | { value: "text"; place: BooksPaperPlace }
  | { value: "hand" }
>;

/** The method of a consumption tax return, for a form with a print for each. */
export type BooksPaperMethod = "standard" | "simplified";

export type BooksPaperLayout = Readonly<{
  /** The code of the form in the return view and the form list. */
  code: string;
  /**
   * Only for a form that the office prints once for each method of the
   * consumption tax (第一表 and 第二表): the method of this print.
   */
  method?: BooksPaperMethod;
  /** The blank form of the tax office: one PDF for one sheet of the form. */
  pdfUrl: string;
  /** The day the positions were measured on that PDF. */
  readOn: string;
  /** Each box of the form by its number in the return view. */
  boxes: Readonly<Record<string, readonly BooksPaperField[]>>;
}>;

/**
 * One mark to draw: text, or the triangle of a negative amount. A triangle
 * has the size of a digit: `x` is its centre and `y` the baseline of the
 * digits beside it.
 */
export type BooksPaperMark = Readonly<
  | {
      kind: "text";
      page: number;
      /** The left of the text, or the centre of its cell when `centred`. */
      x: number;
      y: number;
      size: number;
      text: string;
      /** True when `x` is the centre of a cell. */
      centred: boolean;
    }
  | { kind: "triangle"; page: number; x: number; y: number; size: number }
>;

/** The marks of a form, and what it cannot write. */
type BooksPaperMarks = Readonly<{
  marks: readonly BooksPaperMark[];
  /** Boxes with a value that the person writes by hand. */
  hand: readonly BooksReturnBox[];
  /** Boxes of the return with no place on the form: a gap of the layout. */
  missing: readonly string[];
}>;

const LAYOUTS: readonly BooksPaperLayout[] = [
  ...CONSUMPTION_PAPER,
  ...CORPORATE_PAPER,
  ...SCHEDULE_PAPER,
];

/**
 * The key of a layout in the paper route (`…/books/paper/<key>`): the code
 * of its form, and the method of a print of one method
 * (`consumption_1-simplified`).
 */
export function booksPaperKey(layout: BooksPaperLayout): string {
  return layout.method === undefined
    ? layout.code
    : `${layout.code}-${layout.method}`;
}

export function booksPaperLayout(key: string): BooksPaperLayout | undefined {
  return LAYOUTS.find((each) => booksPaperKey(each) === key);
}

/**
 * The layout of a form of a return. A form with a print for each method
 * takes the print of the return's method: a consumption tax return of the
 * simplified method is the one that holds 付表4-3.
 */
export function booksPaperLayoutOf(
  view: Pick<BooksReturnView, "forms">,
  form: Pick<BooksReturnForm, "code">,
): BooksPaperLayout | undefined {
  const method: BooksPaperMethod = view.forms.some(
    (each) => each.code === "consumption_schedule_4_3",
  )
    ? "simplified"
    : "standard";
  return LAYOUTS.find(
    (each) =>
      each.code === form.code &&
      (each.method === undefined || each.method === method),
  );
}

/** Each blank PDF that a layout names: the Worker fetches only these. */
export function booksPaperPdfUrls(): readonly string[] {
  return [...new Set(LAYOUTS.map((each) => each.pdfUrl))];
}

/** The widths of the Helvetica characters of a value, in ems, for text that ends at a point. */
const WIDTHS: Readonly<Record<string, number>> = {
  "-": 0.333,
  ".": 0.278,
  ",": 0.278,
  "%": 0.889,
  " ": 0.278,
};
const DIGIT_WIDTH = 0.556;

function textWidth(text: string, size: number): number {
  return [...text].reduce(
    (sum, character) => sum + (WIDTHS[character] ?? DIGIT_WIDTH) * size,
    0,
  );
}

function place(
  where: BooksPaperPlace,
  text: string,
  negative: "triangle" | "minus" | null,
): BooksPaperMark[] {
  const marks: BooksPaperMark[] = [];
  const signed = negative === "minus" ? `-${text}` : text;
  if (where.kind === "cells") {
    const characters = [...signed].slice(-where.count);
    characters.forEach((character, index) => {
      const cell = characters.length - 1 - index;
      marks.push({
        kind: "text",
        page: where.page,
        x: where.right - where.pitch * (cell + 0.5),
        y: where.baseline,
        size: where.size,
        text: character,
        centred: true,
      });
    });
    if (negative === "triangle")
      marks.push({
        kind: "triangle",
        page: where.page,
        x: where.right - where.pitch * (characters.length + 0.5),
        y: where.baseline,
        size: where.size,
      });
    return marks;
  }
  const width = textWidth(signed, where.size);
  marks.push({
    kind: "text",
    page: where.page,
    x: where.right - width,
    y: where.baseline,
    size: where.size,
    text: signed,
    centred: false,
  });
  if (negative === "triangle")
    marks.push({
      kind: "triangle",
      page: where.page,
      x: where.right - width - where.size * 0.5,
      y: where.baseline,
      size: where.size,
    });
  return marks;
}

/**
 * The digits of an amount without the zeros that the form prints, or null
 * when its last digits are not zeros: then the person writes the box.
 */
function amountDigits(amount: number, zeros: number): string | null {
  const digits = String(Math.abs(amount));
  if (zeros === 0) return digits;
  // The printed zeros of 0 say it all.
  if (amount === 0) return "";
  return digits.endsWith("0".repeat(zeros)) ? digits.slice(0, -zeros) : null;
}

const ASCII = /^[\x20-\x7e]*$/u;

/**
 * The marks of one form of a return on its blank PDF. A box with no value
 * draws nothing; a box with no place is `missing`.
 */
export function booksPaperMarks(
  layout: BooksPaperLayout,
  form: BooksReturnForm,
): BooksPaperMarks {
  const marks: BooksPaperMark[] = [];
  const hand: BooksReturnBox[] = [];
  const missing: string[] = [];
  for (const box of form.boxes) {
    const fields = layout.boxes[box.box];
    if (fields === undefined) {
      missing.push(box.box);
      continue;
    }
    for (const field of fields) {
      if (field.value === "hand") {
        if (box.amount !== null || (box.text ?? "") !== "") hand.push(box);
        continue;
      }
      if (field.value === "amount") {
        if (box.amount === null) continue;
        const digits = amountDigits(box.amount, field.zeros ?? 0);
        if (digits === null) hand.push(box);
        else if (digits !== "")
          marks.push(
            ...place(
              field.place,
              digits,
              box.amount < 0 ? (field.negative ?? "triangle") : null,
            ),
          );
        continue;
      }
      const text = box.text ?? (box.amount === null ? "" : String(box.amount));
      if (field.value === "digits") {
        const run = text.match(/[0-9]+/gu)?.[field.run];
        if (run !== undefined) marks.push(...place(field.place, run, null));
        continue;
      }
      if (text !== "" && ASCII.test(text))
        marks.push(...place(field.place, text, null));
      else if (text !== "") hand.push(box);
    }
  }
  return { marks, hand, missing };
}
