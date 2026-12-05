// The comparison of a shop's Google profile with what Pantry has (Plan 105):
// the name, the hours of each weekday, the special days to come and the link
// of the QR order page. Pantry's hours are the shop's opening hours (Plan
// 102). Both sides become one week of opening periods first, so that the
// seven days of the shop and the periods on Google compare day by day.
import {
  MENU_HOUR_DAYS,
  type GoogleProfileDayHours,
  type GoogleProfileDifference,
  type GoogleProfileSnapshot,
  type GoogleProfileSpecialDay,
  type GoogleProfileWeekHours,
  type MenuHourDay,
} from "@kiji-kinetics/control-api";
import type { GoogleBusinessPeriod } from "../provider-adapters/google-business-profile";

type Period = GoogleProfileDayHours[number];
type MutableWeek = Record<MenuHourDay, Period[]>;

function emptyWeek(): MutableWeek {
  return { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
}

/** The periods of each day in order, with periods that touch joined. */
function tidyWeek(week: MutableWeek): GoogleProfileWeekHours {
  const tidy = emptyWeek();
  for (const day of MENU_HOUR_DAYS) {
    const sorted = [...week[day]].sort((first, second) =>
      first.opens.localeCompare(second.opens),
    );
    for (const period of sorted) {
      const last = tidy[day].at(-1);
      if (last !== undefined && period.opens <= last.closes) {
        if (period.closes > last.closes)
          tidy[day][tidy[day].length - 1] = {
            opens: last.opens,
            closes: period.closes,
          };
      } else if (period.closes > period.opens) tidy[day].push(period);
    }
  }
  return tidy;
}

/**
 * The regular hours of a Google profile as one week. A period that ends on
 * the next day is two periods: the evening, and the morning after it.
 */
export function weekOfGooglePeriods(
  periods: readonly GoogleBusinessPeriod[],
): GoogleProfileWeekHours {
  const week = emptyWeek();
  for (const period of periods) {
    if (period.openDay === period.closeDay && period.closes > period.opens) {
      week[period.openDay].push({ opens: period.opens, closes: period.closes });
      continue;
    }
    week[period.openDay].push({ opens: period.opens, closes: "24:00" });
    if (period.closes !== "00:00")
      week[period.closeDay].push({ opens: "00:00", closes: period.closes });
  }
  return tidyWeek(week);
}

function sameDay(
  first: GoogleProfileDayHours,
  second: GoogleProfileDayHours,
): boolean {
  return (
    first.length === second.length &&
    first.every(
      (period, index) =>
        period.opens === second[index]?.opens &&
        period.closes === second[index]?.closes,
    )
  );
}

/** One form for a name: no case, no width variant, single spaces. */
function nameKey(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

/** One form for a web address: no fragment and no final slash. */
function addressKey(address: string): string {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/u, "")}${url.search}`.toLowerCase();
  } catch {
    return address.trim().toLowerCase();
  }
}

function sameSpecialDay(
  first: GoogleProfileSpecialDay,
  second: GoogleProfileSpecialDay,
): boolean {
  return first.closed && second.closed
    ? true
    : first.closed === second.closed &&
        first.opens === second.opens &&
        first.closes === second.closes;
}

/** What Pantry has for the facts that the comparison reads. */
export type PantryShopFacts = Readonly<{
  name: string;
  /** Null: the shop has no saved hours, so no hours compare. */
  hours: GoogleProfileWeekHours | null;
  /** The special days of the shop from today on. */
  specialDays: readonly GoogleProfileSpecialDay[];
  /** Today on the shop's clock: an older special day does not compare. */
  today: string;
  orderPageUrl: string | null;
}>;

/**
 * Each difference between the profile and Pantry, in the order of the page:
 * the name, the days of the week, the special days, then the order link.
 */
export function googleProfileDifferences(
  pantry: PantryShopFacts,
  google: GoogleProfileSnapshot,
): readonly GoogleProfileDifference[] {
  const differences: GoogleProfileDifference[] = [];
  if (nameKey(pantry.name) !== nameKey(google.title))
    differences.push({
      field: "name",
      pantry: pantry.name,
      google: google.title,
    });
  if (pantry.hours !== null)
    for (const day of MENU_HOUR_DAYS) {
      const onGoogle = google.hours?.[day] ?? [];
      if (!sameDay(pantry.hours[day], onGoogle))
        differences.push({
          field: "hours",
          day,
          pantry: pantry.hours[day],
          google: onGoogle,
        });
    }
  if (pantry.hours !== null) {
    const ours = new Map(pantry.specialDays.map((day) => [day.date, day]));
    const theirs = new Map(
      google.specialDays
        .filter((day) => day.date >= pantry.today)
        .map((day) => [day.date, day]),
    );
    for (const date of [
      ...new Set([...ours.keys(), ...theirs.keys()]),
    ].sort()) {
      const mine = ours.get(date) ?? null;
      const onGoogle = theirs.get(date) ?? null;
      if (mine !== null && onGoogle !== null && sameSpecialDay(mine, onGoogle))
        continue;
      differences.push({
        field: "special_day",
        date,
        pantry: mine,
        google: onGoogle,
      });
    }
  }
  if (pantry.orderPageUrl !== null) {
    const links = [
      ...(google.websiteUri === null ? [] : [google.websiteUri]),
      ...google.orderLinks,
    ];
    const wanted = addressKey(pantry.orderPageUrl);
    if (!links.some((link) => addressKey(link) === wanted))
      differences.push({
        field: "order_link",
        pantry: pantry.orderPageUrl,
        google: links,
      });
  }
  return differences;
}
