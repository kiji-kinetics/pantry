// The cells of a CSV file that a person gives, such as the export of a bank,
// a card or a payroll program: a date and an amount as Japanese files write
// them. The schedule of a loan, the statements and the payroll file read
// their cells here.

const DATE = /^([0-9]{4})[-/.年]([0-9]{1,2})[-/.月]([0-9]{1,2})日?$/u;
const COMPACT_DATE = /^([0-9]{4})([0-9]{2})([0-9]{2})$/u;

/** Full-width digits and signs as ASCII: ２０２６／１１ → 2026/11. */
function halfWidth(cell: string): string {
  return cell
    .trim()
    .replace(/[０-９．，／－＋]/gu, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0xfee0),
    );
}

/**
 * The date of a cell as YYYY-MM-DD: 2026-11-04, 2026/11/4, 2026.11.04,
 * 2026年11月4日 or 20261104. Null for any other cell or a day that does not
 * exist.
 */
export function csvDate(cell: string): string | null {
  const text = halfWidth(cell);
  const match = DATE.exec(text) ?? COMPACT_DATE.exec(text);
  if (match === null) return null;
  const [, year, month, day] = match;
  const date = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const instant = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(instant) &&
    new Date(instant).toISOString().slice(0, 10) === date
    ? date
    : null;
}

/** A whole amount: a sign or a pair of parentheses, and `.00` at most. */
const AMOUNT =
  /^(?:([-+△▲])?([0-9]{1,15})(?:\.0{1,2})?|\(([0-9]{1,15})(?:\.0{1,2})?\))$/u;

/**
 * The whole amount of a cell, with its sign: commas, `¥`, `円` and spaces
 * go; `+` keeps it; `-`, `△`, `▲` or a pair of parentheses make it
 * negative; `.0` and `.00` go. Zero for an empty cell; null for a cell that
 * is not a whole amount, such as `1000.50`, `(1000` or `1000)`.
 */
export function csvAmount(cell: string): number | null {
  const text = halfWidth(cell).replace(/[¥￥,\s円]/gu, "");
  if (text === "") return 0;
  const match = AMOUNT.exec(text);
  if (match === null) return null;
  const [, sign, digits, bracketed] = match;
  if (bracketed !== undefined) return -Number(bracketed);
  return sign === undefined || sign === "+" ? Number(digits) : -Number(digits);
}
