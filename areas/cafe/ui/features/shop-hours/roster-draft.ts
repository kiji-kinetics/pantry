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

export type ShownRoster = Readonly<{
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

export function shiftRoom(
  shifts: DayShifts,
  index: number,
): Readonly<{ min: number; max: number }> {
  return {
    min: shifts[index - 1]?.endsAtMinute ?? 0,
    max: shifts[index + 1]?.startsAtMinute ?? 24 * 60,
  };
}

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

const CLOSED_DAY_SHIFT = { startsAtMinute: 9 * 60, endsAtMinute: 17 * 60 };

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

export function canCopyLastWeek(shown: ShownRoster): boolean {
  return copyTargets(shown).length > 0;
}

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
