import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { STOCK_MESSAGES } from "./stock-messages";

export function neededByDateInput(instant: Date): string {
  const year = String(instant.getFullYear()).padStart(4, "0");
  const month = String(instant.getMonth() + 1).padStart(2, "0");
  const day = String(instant.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function defaultNeededByDate(now: Date): string {
  return neededByDateInput(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  );
}

export function neededByTimestamp(date: string): string {
  const day = localDay(date);
  if (day === null)
    throw new Error(STOCK_MESSAGES[portalLanguage()].production.chooseDate);
  return day.start.toISOString();
}

export function expiryTimestamp(date: string): string {
  const day = localDay(date);
  if (day === null)
    throw new Error(STOCK_MESSAGES[portalLanguage()].receipt.enterExpiry);
  return new Date(day.end.getTime() - 1).toISOString();
}

function localDay(date: string): Readonly<{ start: Date; end: Date }> | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return null;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number);
  if (year === undefined || month === undefined || day === undefined)
    return null;
  const start = new Date(year, month - 1, day);
  return neededByDateInput(start) === date
    ? { start, end: new Date(year, month - 1, day + 1) }
    : null;
}

export function formatNeededBy(value: string): string {
  const instant = new Date(value);
  return instant.getHours() === 0 &&
    instant.getMinutes() === 0 &&
    instant.getSeconds() === 0
    ? instant.toLocaleDateString(portalLocale(), { dateStyle: "medium" })
    : instant.toLocaleString(portalLocale(), {
        dateStyle: "medium",
        timeStyle: "short",
      });
}
