// The shop's own clock (Plan 40B phase 3): the repeating time slots of a menu
// and the end of a "sold out today" mark. Commerce stores instants in UTC, so
// each rule names the IANA time zone that it reads the clock in.
import type { MenuValidity } from "@kiji-kinetics/commerce-contracts";
import { isKnownTimeZone } from "@kiji-kinetics/contract-schema/shop-hours";
import type { Variant } from "@kiji-kinetics/type-utils";
import { isKnownTimeZone } from "../../commerce-authority/local-order-window.ts";
export { isKnownTimeZone };

type MenuSchedule = Variant<MenuValidity, "schedule">;

const MAX_SLOTS = 28;
const START_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const MINUTE = 60_000;
const DAY_MINUTES = 1_440;

type LocalClock = Readonly<{ weekday: string; minutes: number }>;

/** A slot ends on the day it starts: a slot past midnight is two slots. */
export function menuScheduleIsValid(schedule: MenuSchedule): boolean {
  return (
    isKnownTimeZone(schedule.timeZone) &&
    schedule.slots.length > 0 &&
    schedule.slots.length <= MAX_SLOTS &&
    schedule.slots.every(
      (slot) =>
        slot.days.length > 0 &&
        new Set(slot.days).size === slot.days.length &&
        START_TIME.test(slot.startsAt) &&
        END_TIME.test(slot.endsAt) &&
        slot.startsAt < slot.endsAt,
    )
  );
}

export function menuScheduleIsOpen(
  schedule: MenuSchedule,
  instant: number,
): boolean {
  const clock = localClock(instant, schedule.timeZone);
  return schedule.slots.some(
    (slot) =>
      slot.days.some((day) => day === clock.weekday) &&
      clock.minutes >= clockMinutes(slot.startsAt) &&
      clock.minutes < clockMinutes(slot.endsAt),
  );
}

/** The next midnight on the shop's clock, also across a clock change. */
export function nextLocalMidnight(instant: number, timeZone: string): number {
  const wholeMinute = instant - (instant % MINUTE);
  const left = DAY_MINUTES - localClock(instant, timeZone).minutes;
  const estimate = wholeMinute + left * MINUTE;
  // A clock change that day moves the estimate away from midnight.
  return estimate - clockDrift(estimate, 0, timeZone) * MINUTE;
}

/** The start of the day on the shop's clock that holds the instant. */
export function localDayStart(instant: number, timeZone: string): number {
  const wholeMinute = instant - (instant % MINUTE);
  const estimate = wholeMinute - localClock(instant, timeZone).minutes * MINUTE;
  // A clock change earlier that day moves the estimate away from midnight.
  return estimate - clockDrift(estimate, 0, timeZone) * MINUTE;
}

/** The instant of a time of the day, on the day that starts at `dayStart`. */
export function localInstant(
  dayStart: number,
  minutes: number,
  timeZone: string,
): number {
  const estimate = dayStart + minutes * MINUTE;
  return estimate - clockDrift(estimate, minutes, timeZone) * MINUTE;
}

/** The date on the shop's clock, `2026-12-05`. */
export function localDate(instant: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/**
 * The serving times of one day of the shop, as minutes of the day. `noon` is
 * an instant in the middle of that day, so a clock change does not move it to
 * the day before or after.
 */
export function menuScheduleSlotsOn(
  schedule: MenuSchedule,
  noon: number,
): readonly Readonly<{ startsAt: number; endsAt: number }>[] {
  const { weekday } = localClock(noon, schedule.timeZone);
  return schedule.slots
    .filter((slot) => slot.days.some((day) => day === weekday))
    .map((slot) => ({
      startsAt: clockMinutes(slot.startsAt),
      endsAt: clockMinutes(slot.endsAt),
    }));
}

/** The next start of the serving hours after the instant, within a week. */
export function menuScheduleNextStart(
  schedule: MenuSchedule,
  instant: number,
): number | undefined {
  let dayStart = localDayStart(instant, schedule.timeZone);
  for (let day = 0; day <= 7; day += 1) {
    const starts = menuScheduleSlotsOn(
      schedule,
      dayStart + DAY_MINUTES * 30_000,
    )
      .map((slot) => localInstant(dayStart, slot.startsAt, schedule.timeZone))
      .filter((start) => start > instant)
      .sort((first, second) => first - second);
    if (starts[0] !== undefined) return starts[0];
    dayStart = nextLocalMidnight(dayStart, schedule.timeZone);
  }
  return undefined;
}

export function clockMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/** The minutes that the shop's clock at `instant` is past `minutes`. */
function clockDrift(
  instant: number,
  minutes: number,
  timeZone: string,
): number {
  const drift = (localClock(instant, timeZone).minutes - minutes) % DAY_MINUTES;
  if (drift > DAY_MINUTES / 2) return drift - DAY_MINUTES;
  return drift < -DAY_MINUTES / 2 ? drift + DAY_MINUTES : drift;
}

function localClock(instant: number, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return {
    weekday: part("weekday").toLowerCase(),
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}
