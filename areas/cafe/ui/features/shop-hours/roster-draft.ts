import {
  addShopDays,
  dayShiftsOf,
  newStaffPersonId,
  sameDayShifts,
  sameStaffDetails,
  STAFF_SHIFTS_PER_DAY,
  type DayShifts,
  type ShiftTime,
  type ShopDay,
  type StaffDetails,
  type StaffPerson,
  type StaffRosterSave,
  type StaffRosterView,
  type StaffShift,
} from "@kiji-kinetics/control-api";

/**
 * The changes of the roster before a save (Plan 102 phase 2). Each change
 * keeps the value that the page read, so the save is refused when another
 * person or the agent changed the same record after the read. A change back
 * to the value that the page read is no change. A change of the shifts is
 * the list of the shifts of one person on one date: none, one, or two that do
 * not overlap (a split shift).
 */
export type RosterDraft = Readonly<{
  people: ReadonlyMap<
    string,
    Readonly<{ before: StaffDetails | null; after: StaffDetails }>
  >;
  shifts: ReadonlyMap<
    string,
    Readonly<{
      personId: string;
      date: string;
      before: DayShifts;
      after: DayShifts;
    }>
  >;
}>;

export const NO_ROSTER_CHANGE: RosterDraft = {
  people: new Map(),
  shifts: new Map(),
};

export function hasRosterChanges(draft: RosterDraft): boolean {
  return draft.people.size > 0 || draft.shifts.size > 0;
}

/** The roster that the page shows: the read with the changes on it. */
export type ShownRoster = Readonly<{
  /** The people of the read, then the people that the draft adds. */
  people: readonly StaffPerson[];
  shifts: readonly StaffShift[];
  previousWeek: readonly StaffShift[];
}>;

function shiftKey(personId: string, date: string): string {
  return `${personId}|${date}`;
}

export function shownRoster(
  view: StaffRosterView,
  draft: RosterDraft,
): ShownRoster {
  const people = new Map(
    view.people.map((person) => [person.personId, person]),
  );
  for (const [personId, change] of draft.people)
    people.set(personId, { personId, ...change.after });
  const changed = (shift: StaffShift): boolean =>
    draft.shifts.has(shiftKey(shift.personId, shift.date));
  const all: StaffShift[] = [
    ...[...view.previousWeek, ...view.shifts].filter(
      (shift) => !changed(shift),
    ),
    ...[...draft.shifts.values()].flatMap((change) =>
      change.after.map((shift) => ({
        personId: change.personId,
        date: change.date,
        ...shift,
      })),
    ),
  ];
  const weekEnd = addShopDays(view.weekStart, 6);
  const previousStart = addShopDays(view.weekStart, -7);
  return {
    people: [...people.values()],
    shifts: all.filter(
      (shift) => shift.date >= view.weekStart && shift.date <= weekEnd,
    ),
    previousWeek: all.filter(
      (shift) => shift.date >= previousStart && shift.date < view.weekStart,
    ),
  };
}

/** The shifts of a person on a date, in the order of the day. */
export function dayShifts(
  shifts: readonly StaffShift[],
  personId: string,
  date: string,
): ShiftTime[] {
  return dayShiftsOf(
    shifts.filter(
      (shift) => shift.personId === personId && shift.date === date,
    ),
  );
}

/** Sets the shifts of a person on a date of the read; an empty list removes them. */
export function changeShifts(
  draft: RosterDraft,
  view: StaffRosterView,
  personId: string,
  date: string,
  next: DayShifts,
): RosterDraft {
  const key = shiftKey(personId, date);
  const after = dayShiftsOf(next);
  const before =
    draft.shifts.get(key)?.before ??
    dayShifts([...view.previousWeek, ...view.shifts], personId, date);
  const shifts = new Map(draft.shifts);
  if (sameDayShifts(before, after)) shifts.delete(key);
  else shifts.set(key, { personId, date, before, after });
  return { ...draft, shifts };
}

/**
 * The earliest start and the latest end of a shift, beside the other shift
 * of the day: two shifts of a person do not overlap.
 */
export function shiftRoom(
  shifts: DayShifts,
  index: number,
): Readonly<{ min: number; max: number }> {
  return {
    min: shifts[index - 1]?.endsAtMinute ?? 0,
    max: shifts[index + 1]?.startsAtMinute ?? 24 * 60,
  };
}

/**
 * A second shift in the free part of the day: to the close of the shop, or
 * else from its opening, or else after the first shift. Null when the day has
 * two shifts or no room of two hours.
 */
export function secondShift(
  shifts: DayShifts,
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
): ShiftTime | null {
  const [first] = shifts;
  if (first === undefined || shifts.length >= STAFF_SHIFTS_PER_DAY) return null;
  if (!day.closed && day.closesAtMinute - first.endsAtMinute >= 120)
    return {
      startsAtMinute: Math.max(
        first.endsAtMinute + 60,
        day.closesAtMinute - 240,
      ),
      endsAtMinute: day.closesAtMinute,
    };
  if (!day.closed && first.startsAtMinute - day.opensAtMinute >= 120)
    return {
      startsAtMinute: day.opensAtMinute,
      endsAtMinute: Math.min(
        first.startsAtMinute - 60,
        day.opensAtMinute + 240,
      ),
    };
  if (first.endsAtMinute <= 24 * 60 - 120)
    return {
      startsAtMinute: first.endsAtMinute + 60,
      endsAtMinute: Math.min(24 * 60, first.endsAtMinute + 240),
    };
  return null;
}

/** The shift that a click on an empty cell of a closed day adds. */
const CLOSED_DAY_SHIFT = { startsAtMinute: 9 * 60, endsAtMinute: 17 * 60 };

/**
 * The shift that a click on an empty cell adds: the one shift that the person
 * works most often in the two weeks that the page read, or else the open
 * hours of the day.
 */
export function usualShift(
  shown: ShownRoster,
  personId: string,
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
): ShiftTime {
  const counts = new Map<string, { shift: ShiftTime; count: number }>();
  for (const shift of [...shown.previousWeek, ...shown.shifts]) {
    if (shift.personId !== personId) continue;
    const key = `${shift.startsAtMinute}-${shift.endsAtMinute}`;
    const entry = counts.get(key);
    if (entry === undefined)
      counts.set(key, {
        shift: {
          startsAtMinute: shift.startsAtMinute,
          endsAtMinute: shift.endsAtMinute,
        },
        count: 1,
      });
    else entry.count += 1;
  }
  let best: { shift: ShiftTime; count: number } | null = null;
  for (const entry of counts.values())
    if (best === null || entry.count > best.count) best = entry;
  if (best !== null) return best.shift;
  return day.closed
    ? CLOSED_DAY_SHIFT
    : { startsAtMinute: day.opensAtMinute, endsAtMinute: day.closesAtMinute };
}

function detailsOf(person: StaffPerson): StaffDetails {
  return { name: person.name, role: person.role, archived: person.archived };
}

/** Renames a person, changes the role, or archives the person. */
export function changePerson(
  draft: RosterDraft,
  view: StaffRosterView,
  personId: string,
  after: StaffDetails,
): RosterDraft {
  const read = view.people.find((person) => person.personId === personId);
  const changed = draft.people.get(personId);
  const before =
    changed === undefined
      ? read === undefined
        ? null
        : detailsOf(read)
      : changed.before;
  const people = new Map(draft.people);
  // A person that the draft added and archived again never existed.
  if (sameStaffDetails(before, after) || (before === null && after.archived))
    people.delete(personId);
  else people.set(personId, { before, after });
  return { ...draft, people };
}

export function addPerson(
  draft: RosterDraft,
  name: string,
  role: string,
): RosterDraft {
  const people = new Map(draft.people);
  people.set(newStaffPersonId(), {
    before: null,
    after: { name, role, archived: false },
  });
  return { ...draft, people };
}

/**
 * Archives a person, and removes the person's shifts from a date on: the
 * shifts that the page shows and the changed shifts of each week, so that
 * the gaps of those dates show at once and the save adds no shift to an
 * archived person. A person that the draft added loses each shift of the
 * draft, because the save adds no such person.
 */
export function archivePerson(
  draft: RosterDraft,
  view: StaffRosterView,
  person: StaffPerson,
  from: string,
): RosterDraft {
  const { personId } = person;
  const added = draft.people.get(personId)?.before === null;
  const shown = shownRoster(view, draft);
  const dates = new Set([
    ...[...draft.shifts.values()]
      .filter(
        (change) =>
          change.personId === personId && (added || change.date >= from),
      )
      .map((change) => change.date),
    ...[...shown.previousWeek, ...shown.shifts]
      .filter((shift) => shift.personId === personId && shift.date >= from)
      .map((shift) => shift.date),
  ]);
  return [...dates].reduce(
    (next, date) => changeShifts(next, view, personId, date, []),
    changePerson(draft, view, personId, {
      ...detailsOf(person),
      archived: true,
    }),
  );
}

/** Puts an archived person back on the roster. The past shifts stay. */
export function restorePerson(
  draft: RosterDraft,
  view: StaffRosterView,
  person: StaffPerson,
): RosterDraft {
  return changePerson(draft, view, person.personId, {
    ...detailsOf(person),
    archived: false,
  });
}

/** The cells of this week that **Copy last week** fills. */
function copyTargets(
  shown: ShownRoster,
): readonly Readonly<{
  personId: string;
  date: string;
  shifts: ShiftTime[];
}>[] {
  const targets = new Map<
    string,
    { personId: string; date: string; shifts: ShiftTime[] }
  >();
  const active = new Set(
    shown.people
      .filter((person) => !person.archived)
      .map((person) => person.personId),
  );
  for (const shift of shown.previousWeek) {
    if (!active.has(shift.personId)) continue;
    const date = addShopDays(shift.date, 7);
    if (
      shown.shifts.some(
        (each) => each.personId === shift.personId && each.date === date,
      )
    )
      continue;
    const key = shiftKey(shift.personId, date);
    targets.set(key, {
      personId: shift.personId,
      date,
      shifts: dayShifts(shown.previousWeek, shift.personId, shift.date),
    });
  }
  return [...targets.values()];
}

/** True when the week before has a shift for an empty cell of this week. */
export function canCopyLastWeek(shown: ShownRoster): boolean {
  return copyTargets(shown).length > 0;
}

/**
 * Gives the shifts of the week before to the same weekday of this week, for
 * each person who is not archived. A cell that has a shift keeps it.
 */
export function copyLastWeek(
  draft: RosterDraft,
  view: StaffRosterView,
): RosterDraft {
  return copyTargets(shownRoster(view, draft)).reduce(
    (next, target) =>
      changeShifts(next, view, target.personId, target.date, target.shifts),
    draft,
  );
}

/** Gives the shifts of a person on a date to each of the dates. */
export function copyShiftsToDates(
  draft: RosterDraft,
  view: StaffRosterView,
  personId: string,
  date: string,
  dates: readonly string[],
): RosterDraft {
  const shifts = dayShifts(shownRoster(view, draft).shifts, personId, date);
  return dates.reduce(
    (next, each) => changeShifts(next, view, personId, each, shifts),
    draft,
  );
}

/** True when each person of the draft has a name. */
export function rosterDraftValid(draft: RosterDraft): boolean {
  return [...draft.people.values()].every(
    (change) => change.after.name.trim().length > 0,
  );
}

export function rosterSaveOf(draft: RosterDraft): StaffRosterSave {
  return {
    people: [...draft.people].map(([personId, change]) => ({
      personId,
      before: change.before,
      after: {
        ...change.after,
        name: change.after.name.trim(),
        role: change.after.role.trim(),
      },
    })),
    shifts: [...draft.shifts.values()].map((change) => ({
      ...change,
      before: [...change.before],
      after: [...change.after],
    })),
  };
}
