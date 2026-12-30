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

export const STAFF_PERSON_LIMIT = 100;

export const STAFF_SHIFTS_PER_DAY = 2;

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
  name: textLimit(Type.String({ minLength: 1, maxLength: 60 })),
  role: textLimit(Type.String({ maxLength: 40 })),
  archived: Type.Boolean(),
} as const;

export const staffDetailsSchema = Type.Object(staffDetails, strict);
export type StaffDetails = Static<typeof staffDetailsSchema>;

const staffPersonSchema = Type.Object(
  { personId: staffPersonIdSchema, ...staffDetails },
  strict,
);
export type StaffPerson = Static<typeof staffPersonSchema>;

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
    weekStart: dateSchema,
    people: Type.Array(staffPersonSchema, { maxItems: 1_000 }),
    shifts: Type.Array(staffShiftSchema, { maxItems: 14_000 }),
    previousWeek: Type.Array(staffShiftSchema, { maxItems: 14_000 }),
    gaps: Type.Array(rosterGapSchema, { maxItems: 1_000 }),
  },
  strict,
);
export type StaffRosterView = Static<typeof staffRosterViewSchema>;

const staffPersonChangeSchema = Type.Object(
  {
    personId: staffPersonIdSchema,
    before: Type.Union([staffDetailsSchema, Type.Null()]),
    after: staffDetailsSchema,
  },
  strict,
);

const dayShiftsSchema = Type.Array(shiftTimeSchema, {
  maxItems: STAFF_SHIFTS_PER_DAY,
});
export type DayShifts = readonly ShiftTime[];

const staffShiftChangeSchema = Type.Object(
  {
    personId: staffPersonIdSchema,
    date: dateSchema,
    before: dayShiftsSchema,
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

const staffPeopleSaveSchema = Type.Object(
  { people: staffRosterSaveSchema.properties.people },
  strict,
);

const staffRosterSavedSchema = Type.Object(
  {
    ok: Type.Literal(true),
    changed: Type.Boolean(),
  },
  strict,
);
export type StaffRosterSaved = Static<typeof staffRosterSavedSchema>;

export function parseStaffRosterView(raw: unknown): StaffRosterView | null {
  return Value.Check(staffRosterViewSchema, raw) ? raw : null;
}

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

export function rosterWeekDates(weekStart: string): readonly string[] {
  return Array.from({ length: 7 }, (_, index) => addShopDays(weekStart, index));
}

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

export function rosterMinutes(shifts: readonly MinuteSpan[]): number {
  return shifts.reduce(
    (total, shift) => total + shift.endsAtMinute - shift.startsAtMinute,
    0,
  );
}
