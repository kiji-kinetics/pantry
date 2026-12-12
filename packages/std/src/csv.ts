// A CSV file for people and their spreadsheets: CRLF line ends, a field in
// quotes only when it needs them, and UTF-8 with a byte order mark, so that
// a spreadsheet in Japan reads the file as UTF-8 and not as Shift-JIS.
//
// A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return
// gets a leading apostrophe, so that a spreadsheet shows the text and runs no
// formula. A number is a number: it gets no apostrophe, also when it is below
// zero.

/** One cell: text, a whole number, or empty. */
export type CsvCell = string | number | null;

const FORMULA_START = /^[=+\-@\t\r]/u;
const NEEDS_QUOTES = /[",\r\n]/u;

function csvField(cell: CsvCell): string {
  if (cell === null) return "";
  if (typeof cell === "number") {
    if (!Number.isFinite(cell)) throw new Error("csv_number_not_finite");
    return String(cell);
  }
  const text = FORMULA_START.test(cell) ? `'${cell}` : cell;
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The text of a CSV file with a header row, each line ended by CRLF. */
export function csvText(
  header: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): string {
  const lines = [header, ...rows].map((row) => {
    if (row.length !== header.length) throw new Error("csv_row_width");
    return `${row.map(csvField).join(",")}\r\n`;
  });
  return `﻿${lines.join("")}`;
}
