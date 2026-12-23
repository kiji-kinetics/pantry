import { textLimit } from "@kiji-kinetics/contract-schema";
import { shopDateSchema } from "@kiji-kinetics/contract-schema/shop-hours";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { strict } from "./device-shapes.ts";
import {
  addShopDays,
  isShopDate,
  shopHoursOn,
  type ShopDay,
  type ShopHours,
} from "./shop-hours.ts";

/**
 * The staff roster of the café (Plan 102 phase 2): the people who work in the
 * shop, and the shift of each person on a date. A person of the roster is not
 * a member: most staff have no Portal account. A person has at most two shifts
 * on a date (a split shift, such as the early bake and the close of the shop),
 * and they do not overlap. A shift ends by 24:00, so no shift crosses midnight. The
 * Hours & roster page and the agent read one week, and both find the gaps
 * with `rosterGaps`: each period of a date when the shop is open and nobody
 * works.
 */

/** The active people of one shop. */
export const STAFF_PERSON_LIMIT = 100;

/** The shifts of one person on one date. */
export const STAFF_SHIFTS_PER_DAY = 2;

/** `staff_` and a UUID. */
export const STAFF_PERSON_ID_PATTERN =
  "^staff_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";

const staffPersonIdSchema = Type.String({ pattern: STAFF_PERSON_ID_PATTERN });

export function newStaffPersonId(): string {
  return `staff_${crypto.randomUUID()}`;
}

const dateSchema = shopDateSchema;
const startMinute = Type.Integer({ minimum: 0, maximum: 1439 });
const endMinute = Type.Integer({ minimum: 1, maximum: 1440 });

const staffDetails = {
  /** "Mei", as the shop calls the person. */
  name: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  /** What the person does, for example "Baker". It can be empty. */
  role: textLimit(Type.String({ maxLength: 40 })),
  /** An archived person gets no new shift and leaves the staff list. */
  archived: Type.Boolean(),
} as const;

const staffDetailsSchema = Type.Object(staffDetails, strict);
export type StaffDetails = Static<typeof staffDetailsSchema>;

const staffPersonSchema = Type.Object(
  { personId: staffPersonIdSchema, ...staffDetails },
  strict,
);
export type StaffPerson = Static<typeof staffPersonSchema>;

/** A period of one day, as minutes of the day in the shop's time zone. */
const minuteSpan = { startsAtMinute: startMinute, endsAtMinute: endMinute };
const shiftTimeSchema = Type.Object(minuteSpan, strict);
export type ShiftTime = Static<typeof shiftTimeSchema>;

const staffShiftSchema = Type.Object(
  { personId: staffPersonIdSchema, date: dateSchema, ...minuteSpan },
  strict,
);
export type StaffShift = Static<typeof staffShiftSchema>;

const rosterGapSchema = Type.Object(
  { date: dateSchema, ...minuteSpan },
  strict,
);
export type RosterGap = Static<typeof rosterGapSchema>;

const staffRosterViewSchema = Type.Object(
  {
    ok: Type.Literal(true),
    /** The Monday of the week. */
    weekStart: dateSchema,
    /**
     * The active people, then the archived people. The page shows an archived
     * person in a week where the person has a shift, and in its past staff.
     */
    people: Type.Array(staffPersonSchema, { maxItems: 1_000 }),
    /** The shifts of the seven dates. */
    shifts: Type.Array(staffShiftSchema, { maxItems: 14_000 }),
    /** The shifts of the week before, for **Copy last week**. */
    previousWeek: Type.Array(staffShiftSchema, { maxItems: 14_000 }),
    /** By the saved shop hours: none before a person saves them. */
    gaps: Type.Array(rosterGapSchema, { maxItems: 1_000 }),
  },
  strict,
);
export type StaffRosterView = Static<typeof staffRosterViewSchema>;

/**
 * One change of a person, or of the shifts of a person on a date, with the
 * value that the writer read
 * (`before`). A save refuses a change whose record is now neither `before`
 * nor `after`, so a save never overwrites a change that another person or
 * the agent made after the read. A record that is already `after` changes
 * nothing, so a repeat of a save writes nothing.
 */
const staffPersonChangeSchema = Type.Object(
  {
    personId: staffPersonIdSchema,
    /** Null for a new person. */
    before: Type.Union([staffDetailsSchema, Type.Null()]),
    after: staffDetailsSchema,
  },
  strict,
);

const dayShiftsSchema = Type.Array(shiftTimeSchema, {
  maxItems: STAFF_SHIFTS_PER_DAY,
});
/** The shifts of one person on one date, in the order of the day. */
export type DayShifts = readonly ShiftTime[];

const staffShiftChangeSchema = Type.Object(
  {
    personId: staffPersonIdSchema,
    date: dateSchema,
    /** Empty when the person had no shift on the date. */
    before: dayShiftsSchema,
    /** Empty removes each shift of the date. */
    after: dayShiftsSchema,
  },
  strict,
);

const staffRosterSaveSchema = Type.Object(
  {
    people: Type.Array(staffPersonChangeSchema, { maxItems: 200 }),
    shifts: Type.Array(staffShiftChangeSchema, { maxItems: 2_000 }),
  },
  strict,
);
export type StaffRosterSave = Static<typeof staffRosterSaveSchema>;

/** The page saves the people alone: the shifts are `roster.shifts_set`. */
const staffPeopleSaveSchema = Type.Object(
  { people: staffRosterSaveSchema.properties.people },
  strict,
);

const staffRosterSavedSchema = Type.Object(
  {
    ok: Type.Literal(true),
    /** False when the save found each record as it is: it wrote nothing. */
    changed: Type.Boolean(),
  },
  strict,
);
export type StaffRosterSaved = Static<typeof staffRosterSavedSchema>;

export function parseStaffRosterView(raw: unknown): StaffRosterView | null {
  return Value.Check(staffRosterViewSchema, raw) ? raw : null;
}

export function parseStaffRosterSaved(raw: unknown): StaffRosterSaved | null {
  return Value.Check(staffRosterSavedSchema, raw) ? raw : null;
}

/**
 * True when each shift starts before it ends, and each shift starts at or
 * after the end of the shift before it.
 */
function holdsDayShifts(shifts: DayShifts): boolean {
  let from = 0;
  for (const shift of shifts) {
    if (shift.startsAtMinute < from) return false;
    if (shift.startsAtMinute >= shift.endsAtMinute) return false;
    from = shift.endsAtMinute;
  }
  return shifts.length <= STAFF_SHIFTS_PER_DAY;
}

function holdsName(details: StaffDetails | null): boolean {
  return details === null || details.name.trim().length > 0;
}

/**
 * Null unless the shifts of a date are in the order of the day and do not
 * overlap, each date is real, each name has a letter that is not a space, and
 * each person and each date of a person is in the save one time.
 */
export function parseStaffRosterSave(raw: unknown): StaffRosterSave | null {
  if (!Value.Check(staffRosterSaveSchema, raw)) return null;
  const people = new Set(raw.people.map((change) => change.personId));
  const shifts = new Set(
    raw.shifts.map((change) => `${change.personId}|${change.date}`),
  );
  if (people.size !== raw.people.length || shifts.size !== raw.shifts.length)
    return null;
  if (
    !raw.people.every(
      (change) => holdsName(change.before) && holdsName(change.after),
    )
  )
    return null;
  return raw.shifts.every(
    (change) =>
      isShopDate(change.date) &&
      holdsDayShifts(change.before) &&
      holdsDayShifts(change.after),
  )
    ? raw
    : null;
}

/** Null for a body with another key, such as the shifts of an old page. */
export function parseStaffPeopleSave(raw: unknown): StaffRosterSave | null {
  return Value.Check(staffPeopleSaveSchema, raw)
    ? parseStaffRosterSave({ ...raw, shifts: [] })
    : null;
}

export function sameDayShifts(left: DayShifts, right: DayShifts): boolean {
  return (
    left.length === right.length &&
    left.every(
      (shift, index) =>
        shift.startsAtMinute === right[index]?.startsAtMinute &&
        shift.endsAtMinute === right[index]?.endsAtMinute,
    )
  );
}

/** The shifts in the order of the day, as times only. */
export function dayShiftsOf(shifts: DayShifts): ShiftTime[] {
  return shifts
    .map(({ startsAtMinute, endsAtMinute }) => ({
      startsAtMinute,
      endsAtMinute,
    }))
    .sort((left, right) => left.startsAtMinute - right.startsAtMinute);
}

export function sameStaffDetails(
  left: StaffDetails | null,
  right: StaffDetails | null,
): boolean {
  return left === null || right === null
    ? left === right
    : left.name === right.name &&
        left.role === right.role &&
        left.archived === right.archived;
}

type MinuteSpan = Readonly<{ startsAtMinute: number; endsAtMinute: number }>;

/**
 * The periods of a day when the shop is open and no shift covers it, in the
 * order of the day. A closed day has none.
 */
function rosterGaps(
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
  shifts: readonly MinuteSpan[],
): readonly MinuteSpan[] {
  if (day.closed) return [];
  const gaps: MinuteSpan[] = [];
  let from = day.opensAtMinute;
  const ordered = [...shifts].sort(
    (left, right) => left.startsAtMinute - right.startsAtMinute,
  );
  for (const shift of ordered) {
    if (
      from >= day.closesAtMinute ||
      shift.startsAtMinute >= day.closesAtMinute
    )
      break;
    if (shift.startsAtMinute > from)
      gaps.push({ startsAtMinute: from, endsAtMinute: shift.startsAtMinute });
    from = Math.max(from, shift.endsAtMinute);
  }
  if (from < day.closesAtMinute)
    gaps.push({ startsAtMinute: from, endsAtMinute: day.closesAtMinute });
  return gaps;
}

/** The seven dates of the week that starts on a Monday. */
export function rosterWeekDates(weekStart: string): readonly string[] {
  return Array.from({ length: 7 }, (_, index) => addShopDays(weekStart, index));
}

/**
 * The gaps of each date, by the shop hours of the date (its special day, or
 * else its weekday). A shop with no hours has no gap. The Hours & roster
 * page, the roster read and the agent find the gaps with this one function.
 */
export function rosterWeekGaps(
  hours: ShopHours | null,
  dates: readonly string[],
  shifts: readonly StaffShift[],
): readonly RosterGap[] {
  if (hours === null) return [];
  return dates.flatMap((date) =>
    rosterGaps(
      shopHoursOn(hours, date),
      shifts.filter((shift) => shift.date === date),
    ).map((gap) => ({ date, ...gap })),
  );
}

/** The minutes of the shifts, for example the hours of one person in a week. */
export function rosterMinutes(shifts: readonly MinuteSpan[]): number {
  return shifts.reduce(
    (total, shift) => total + shift.endsAtMinute - shift.startsAtMinute,
    0,
  );
}
