import {
  addShopDays,
  newStaffPersonId,
  sameShiftTime,
  sameStaffDetails,
  type ShiftTime,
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
 * to the value that the page read is no change.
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
      before: ShiftTime | null;
      after: ShiftTime | null;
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

function timeOf(shift: StaffShift): ShiftTime {
  return {
    startsAtMinute: shift.startsAtMinute,
    endsAtMinute: shift.endsAtMinute,
  };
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
  const shifts = new Map(
    [...view.previousWeek, ...view.shifts].map((shift) => [
      shiftKey(shift.personId, shift.date),
      shift,
    ]),
  );
  for (const [key, change] of draft.shifts)
    if (change.after === null) shifts.delete(key);
    else
      shifts.set(key, {
        personId: change.personId,
        date: change.date,
        ...change.after,
      });
  const weekEnd = addShopDays(view.weekStart, 6);
  const previousStart = addShopDays(view.weekStart, -7);
  const all = [...shifts.values()];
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

/** Sets or removes the shift of a person on a date of the read. */
export function changeShift(
  draft: RosterDraft,
  view: StaffRosterView,
  personId: string,
  date: string,
  after: ShiftTime | null,
): RosterDraft {
  const key = shiftKey(personId, date);
  const read = [...view.previousWeek, ...view.shifts].find(
    (shift) => shift.personId === personId && shift.date === date,
  );
  const changed = draft.shifts.get(key);
  const before =
    changed === undefined
      ? read === undefined
        ? null
        : timeOf(read)
      : changed.before;
  const shifts = new Map(draft.shifts);
  if (sameShiftTime(before, after)) shifts.delete(key);
  else shifts.set(key, { personId, date, before, after });
  return { ...draft, shifts };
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
  const removed = [
    ...[...draft.shifts.values()].filter(
      (change) =>
        change.personId === personId && (added || change.date >= from),
    ),
    ...[...shown.previousWeek, ...shown.shifts].filter(
      (shift) => shift.personId === personId && shift.date >= from,
    ),
  ];
  return removed.reduce(
    (next, shift) => changeShift(next, view, personId, shift.date, null),
    changePerson(draft, view, personId, {
      ...detailsOf(person),
      archived: true,
    }),
  );
}

/**
 * Gives each shift of the week before to the same weekday of this week, for
 * each person who is not archived.
 */
export function copyLastWeek(
  draft: RosterDraft,
  view: StaffRosterView,
): RosterDraft {
  const shown = shownRoster(view, draft);
  const active = new Set(
    shown.people
      .filter((person) => !person.archived)
      .map((person) => person.personId),
  );
  return shown.previousWeek
    .filter((shift) => active.has(shift.personId))
    .reduce(
      (next, shift) =>
        changeShift(
          next,
          view,
          shift.personId,
          addShopDays(shift.date, 7),
          timeOf(shift),
        ),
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
    shifts: [...draft.shifts.values()],
  };
}
