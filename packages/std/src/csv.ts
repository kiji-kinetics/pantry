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

/**
 * The rows of a CSV file that a person gives, such as a bank's export: each
 * row is a list of its cells as text. It takes CRLF or LF, a byte order mark,
 * fields in quotes with `""` for a quote, and it drops empty lines. Null
 * when a quote never closes.
 */
export function csvRows(text: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  const endRow = () => {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
    row = [];
    field = "";
  };
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") endRow();
    else if (char !== "\r") field += char;
  }
  if (quoted) return null;
  if (field !== "" || row.length > 0) endRow();
  return rows;
}
