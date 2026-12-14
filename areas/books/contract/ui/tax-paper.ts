// The paper route of a return (Plan 113, design 5, route 1): the blank form
// of the tax office with the amounts of the return written into its boxes.
// A layout says where each box of a return form is on the blank PDF. The
// marks of a form are the text to draw, in PDF points; the page draws them
// on the blank form in the browser, and a journey checks that each box of a
// return has its place (proof 6). This file knows no PDF library.
//
// The blank forms are scans with no text layer and no form fields, so each
// position was measured on the page. A layout names the exact PDF, its
// SHA-256 and the day it was read, and the tax periods of the form; a new
// form of the tax office needs a new layout. A form never shows a part of a
// value: a value that its place cannot hold goes to the boxes that the
// person writes by hand, with no mark.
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
 *   number of cells. The digits fill the cells from the right; a value with
 *   more characters than cells is not drawn.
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
 *   for one (`negative: "minus"`, as the consumption tax return does). With
 *   `negative: "printed"` the form prints the triangle itself: the box holds
 *   a negative amount or zero, as its digits with no sign, and a positive
 *   amount goes to the boxes that the person writes by hand, because the
 *   printed triangle would make it negative.
 *   `zeros` is the count of the last digits that the form prints, such as
 *   the "000" of a base in thousands: those zeros are not drawn, so `place`
 *   ends before the printed digits. An amount that does not end with them
 *   goes to the boxes that the person writes by hand.
 * - `digits`: the `run`-th group of digits of the text of the box, from 0,
 *   such as the year, the month and the day of "令和8年4月1日". A box with
 *   such fields draws each group of its text, or goes to the hand list.
 * - `text`: the text of the box when it is plain ASCII, such as "95.00".
 * - `hand`: the person writes the box by hand, for example a name in kanji.
 *   The page lists these boxes next to the button.
 * An empty list of fields means that the form prints the value itself.
 */
export type BooksPaperField = Readonly<
  | {
      value: "amount";
      place: BooksPaperPlace;
      zeros?: number;
      negative?: "triangle" | "minus" | "printed";
    }
  | { value: "digits"; run: number; place: BooksPaperPlace }
  | { value: "text"; place: BooksPaperPlace }
  | { value: "hand" }
>;

/** The method of a consumption tax return, for a form with a print for each. */
export type BooksPaperMethod = "standard" | "simplified";

/**
 * The tax periods that the office gives a print of a form for: a period
 * that ends on or after `endsFrom` and, when the office has a new print for
 * later periods, starts before `startsBefore`. Dates are YYYY-MM-DD.
 */
type BooksPaperPeriods = Readonly<{ endsFrom: string; startsBefore?: string }>;

/** The tax period of a return: its first and its last day, YYYY-MM-DD. */
export type BooksPaperPeriod = Readonly<{ firstDay: string; lastDay: string }>;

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
  /**
   * The SHA-256 of that PDF in hex, as it was measured. The Worker refuses a
   * blank with another hash: the positions fit only the measured file.
   */
  pdfSha256: string;
  /** The day the positions were measured on that PDF. */
  readOn: string;
  /**
   * The tax periods of the print, as the office names them. Absent when the
   * office names none (第六号様式 of Tokyo, 適用額明細書): the hash keeps the
   * layout to the measured file.
   */
  forPeriods?: BooksPaperPeriods;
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
 * The layout of a form of a return of the tax period `period`. A form with a
 * print for each method takes the print of the return's method: a
 * consumption tax return of the simplified method is the one that holds
 * 付表4-3. A period outside the periods of each print gets no layout, so the
 * page fills no form of another period.
 */
export function booksPaperLayoutOf(
  view: Pick<BooksReturnView, "forms">,
  form: Pick<BooksReturnForm, "code">,
  period: BooksPaperPeriod,
): BooksPaperLayout | undefined {
  const method: BooksPaperMethod = view.forms.some(
    (each) => each.code === "consumption_schedule_4_3",
  )
    ? "simplified"
    : "standard";
  return LAYOUTS.find(
    (each) =>
      each.code === form.code &&
      (each.method === undefined || each.method === method) &&
      forPeriod(each, period),
  );
}

function forPeriod(layout: BooksPaperLayout, period: BooksPaperPeriod) {
  const periods = layout.forPeriods;
  return (
    periods === undefined ||
    (period.lastDay >= periods.endsFrom &&
      (periods.startsBefore === undefined ||
        period.firstDay < periods.startsBefore))
  );
}

/**
 * Each blank PDF that a layout names, with its SHA-256: the Worker fetches
 * only these, and answers only these files.
 */
export function booksPaperBlanks(): readonly Readonly<{
  url: string;
  sha256: string;
}>[] {
  return LAYOUTS.map((each) => ({ url: each.pdfUrl, sha256: each.pdfSha256 }));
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

/**
 * The marks of a text at its place, or null when its cells cannot hold it
 * whole: the triangle of a negative amount takes the cell before the digits.
 */
function place(
  where: BooksPaperPlace,
  text: string,
  negative: "triangle" | "minus" | null,
): BooksPaperMark[] | null {
  const marks: BooksPaperMark[] = [];
  const signed = negative === "minus" ? `-${text}` : text;
  if (where.kind === "cells") {
    const characters = [...signed];
    const triangleCells = negative === "triangle" ? 1 : 0;
    if (characters.length + triangleCells > where.count) return null;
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

/** The text of a box: its text, or its amount; "" for a box with no value. */
function boxText(box: BooksReturnBox): string {
  return box.text ?? (box.amount === null ? "" : String(box.amount));
}

/**
 * The marks of one field of a box: "hand" when the person writes it, null
 * when the field cannot hold the value as it is.
 */
function fieldMarks(
  field: BooksPaperField,
  box: BooksReturnBox,
): BooksPaperMark[] | "hand" | null {
  const text = boxText(box);
  switch (field.value) {
    case "hand":
      return text === "" ? [] : "hand";
    case "amount": {
      if (box.amount === null) return [];
      // The printed triangle makes each amount of the box negative.
      const sign =
        field.negative === "printed" ? null : (field.negative ?? "triangle");
      if (sign === null && box.amount > 0) return null;
      const digits = amountDigits(box.amount, field.zeros ?? 0);
      if (digits === null) return null;
      if (digits === "") return [];
      return place(field.place, digits, box.amount < 0 ? sign : null);
    }
    case "digits": {
      if (text === "") return [];
      const run = text.match(/[0-9]+/gu)?.[field.run];
      return run === undefined ? null : place(field.place, run, null);
    }
    case "text":
      if (text === "") return [];
      return ASCII.test(text) ? place(field.place, text, null) : "hand";
  }
}

/**
 * The marks of one box, and whether the person also writes a part of it
 * (the era of a date); null when the form cannot hold its value as it is.
 * Then no field of the box draws, so the form shows no part of a value: a
 * value too long for its cells, a positive amount in a box that prints the
 * triangle, or a group of digits of its text that no field draws.
 */
function boxMarks(
  fields: readonly BooksPaperField[],
  box: BooksReturnBox,
): Readonly<{ marks: BooksPaperMark[]; byHand: boolean }> | null {
  const marks: BooksPaperMark[] = [];
  let byHand = false;
  for (const field of fields) {
    const drawn = fieldMarks(field, box);
    if (drawn === null) return null;
    if (drawn === "hand") byHand = true;
    else marks.push(...drawn);
  }
  const runs = fields.flatMap((field) =>
    field.value === "digits" ? [field.run] : [],
  );
  const groups = boxText(box).match(/[0-9]+/gu)?.length ?? 0;
  const lost = runs.length > 0 && !byHand && groups > new Set(runs).size;
  return lost ? null : { marks, byHand };
}

/**
 * The marks of one form of a return on its blank PDF. A box with no value
 * draws nothing; a box with no place is `missing`; a box that the form
 * cannot hold whole draws nothing and is in `hand`.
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
    const drawn = boxMarks(fields, box);
    if (drawn !== null) marks.push(...drawn.marks);
    if (drawn === null || drawn.byHand) hand.push(box);
  }
  return { marks, hand, missing };
}
