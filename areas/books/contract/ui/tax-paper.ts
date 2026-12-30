import type {
  BooksReturnBox,
  BooksReturnForm,
  BooksReturnView,
} from "./tax-return.ts";
import { CONSUMPTION_PAPER } from "./tax-paper-consumption.ts";
import { CORPORATE_PAPER } from "./tax-paper-corporate.ts";
import { SCHEDULE_PAPER } from "./tax-paper-schedules.ts";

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

export type BooksPaperMethod = "standard" | "simplified";

type BooksPaperPeriods = Readonly<{ endsFrom: string; startsBefore?: string }>;

export type BooksPaperPeriod = Readonly<{ firstDay: string; lastDay: string }>;

export type BooksPaperLayout = Readonly<{
  code: string;
  method?: BooksPaperMethod;
  pdfUrl: string;
  pdfSha256: string;
  readOn: string;
  forPeriods?: BooksPaperPeriods;
  boxes: Readonly<Record<string, readonly BooksPaperField[]>>;
}>;

export type BooksPaperMark = Readonly<
  | {
      kind: "text";
      page: number;
      x: number;
      y: number;
      size: number;
      text: string;
      centred: boolean;
    }
  | { kind: "triangle"; page: number; x: number; y: number; size: number }
>;

type BooksPaperMarks = Readonly<{
  marks: readonly BooksPaperMark[];
  hand: readonly BooksReturnBox[];
  missing: readonly string[];
}>;

const LAYOUTS: readonly BooksPaperLayout[] = [
  ...CONSUMPTION_PAPER,
  ...CORPORATE_PAPER,
  ...SCHEDULE_PAPER,
];

export function booksPaperKey(layout: BooksPaperLayout): string {
  return layout.method === undefined
    ? layout.code
    : `${layout.code}-${layout.method}`;
}

export function booksPaperLayout(key: string): BooksPaperLayout | undefined {
  return LAYOUTS.find((each) => booksPaperKey(each) === key);
}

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

export function booksPaperBlanks(): readonly Readonly<{
  url: string;
  sha256: string;
}>[] {
  return LAYOUTS.map((each) => ({ url: each.pdfUrl, sha256: each.pdfSha256 }));
}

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

function amountDigits(amount: number, zeros: number): string | null {
  const digits = String(Math.abs(amount));
  if (zeros === 0) return digits;
  if (amount === 0) return "";
  return digits.endsWith("0".repeat(zeros)) ? digits.slice(0, -zeros) : null;
}

const ASCII = /^[\x20-\x7e]*$/u;

function boxText(box: BooksReturnBox): string {
  return box.text ?? (box.amount === null ? "" : String(box.amount));
}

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
