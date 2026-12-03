import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { orderQueueMessages } from "./order-queue-messages";

/** What staff read about the time of one order, on the list and on a ticket. */
export type OrderTime = Readonly<{ label: string; late: boolean }>;

/**
 * The wait of an order since the buyer placed it, or the time that the buyer
 * chose. An order that staff still make is late after `lateAfterMs`, or after
 * its chosen time.
 */
export function orderTime(
  entry: OrderQueueEntry,
  now: number,
  lateAfterMs: number,
): OrderTime {
  const making = entry.stage === "preparing";
  if (making && entry.pickupChosen && entry.expectedBy !== null) {
    const chosen = Date.parse(entry.expectedBy);
    return {
      label: orderQueueMessages().time.chosen(chosenTime(chosen, now)),
      late: now > chosen,
    };
  }
  const waited = now - Date.parse(making ? entry.placedAt : entry.since);
  return { label: waitLabel(waited), late: making && waited >= lateAfterMs };
}

function waitLabel(waited: number): string {
  const words = orderQueueMessages().time;
  const minutes = Math.max(0, Math.floor(waited / 60_000));
  if (minutes === 0) return words.justNow;
  if (minutes < 60) return words.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? words.hours(hours) : words.days(Math.floor(hours / 24));
}

/** A time of today stands alone; a time of another day has its date. */
function chosenTime(at: number, now: number): string {
  const day = new Date(at);
  if (day.toDateString() === new Date(now).toDateString()) return clockTime(at);
  const date = day.toLocaleDateString(portalLocale(), {
    day: "numeric",
    month: "short",
  });
  return `${date}, ${clockTime(at)}`;
}

/** "15:00", on the clock of this device, in the Portal's language. */
export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString(portalLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}
