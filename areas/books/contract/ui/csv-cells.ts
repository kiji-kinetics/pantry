import { ledgerIsDate } from "@kiji-kinetics/ledger-contracts";

const DATE = /^([0-9]{4})[-/.年]([0-9]{1,2})[-/.月]([0-9]{1,2})日?$/u;
const COMPACT_DATE = /^([0-9]{4})([0-9]{2})([0-9]{2})$/u;

function halfWidth(cell: string): string {
  return cell
    .trim()
    .replace(/[０-９．，／－＋]/gu, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0xfee0),
    );
}

export function csvDate(cell: string): string | null {
  const text = halfWidth(cell);
  const match = DATE.exec(text) ?? COMPACT_DATE.exec(text);
  if (match === null) return null;
  const [, year, month, day] = match;
  const date = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  return ledgerIsDate(date) ? date : null;
}

const AMOUNT =
  /^(?:([-+△▲])?([0-9]{1,15})(?:\.0{1,2})?|\(([0-9]{1,15})(?:\.0{1,2})?\))$/u;

export function csvAmount(cell: string): number | null {
  const text = halfWidth(cell).replace(/[¥￥,\s円]/gu, "");
  if (text === "") return 0;
  const match = AMOUNT.exec(text);
  if (match === null) return null;
  const [, sign, digits, bracketed] = match;
  if (bracketed !== undefined) return -Number(bracketed);
  return sign === undefined || sign === "+" ? Number(digits) : -Number(digits);
}
