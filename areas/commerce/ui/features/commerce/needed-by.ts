import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { STOCK_MESSAGES } from "./stock-messages";

/**
 * A production request is needed by a date in the operator's local zone. The
 * request stores the start of that day (00:00 local), so the batch is ready
 * when the shop opens on that date. Older requests can hold another time.
 * A lot expires by a date too, and the record stores the end of that day.
 */

/** The local `YYYY-MM-DD` value of a date input for an instant. */
export function neededByDateInput(instant: Date): string {
  const year = String(instant.getFullYear()).padStart(4, "0");
  const month = String(instant.getMonth() + 1).padStart(2, "0");
  const day = String(instant.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Tomorrow in the local zone: the default date of a new request. */
export function defaultNeededByDate(now: Date): string {
  return neededByDateInput(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  );
}

/** The ISO timestamp for the start of a local `YYYY-MM-DD` date. */
export function neededByTimestamp(date: string): string {
  const day = localDay(date);
  if (day === null)
    throw new Error(STOCK_MESSAGES[portalLanguage()].production.chooseDate);
  return day.start.toISOString();
}

/** The last moment of a local `YYYY-MM-DD` date: stock is good on its day. */
export function expiryTimestamp(date: string): string {
  const day = localDay(date);
  if (day === null)
    throw new Error(STOCK_MESSAGES[portalLanguage()].receipt.enterExpiry);
  return new Date(day.end.getTime() - 1).toISOString();
}

/** The start of a local date and of the date after it, or null for no date. */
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

/** The date alone at the start of a local day; else the date and time. */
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
