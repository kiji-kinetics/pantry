import {
  addShopDays,
  parseStaffPeopleSave,
  parseStaffRosterSave,
  rosterWeekDates,
  rosterWeekGaps,
  dayShiftsOf,
  sameDayShifts,
  sameStaffDetails,
  STAFF_PERSON_LIMIT,
  type DayShifts,
  type ShopHours,
  type StaffDetails,
  type StaffPerson,
  type StaffRosterSave,
  type StaffRosterView,
  type StaffShift,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readShopHoursOfWeek, readShopToday } from "./shop-hours";

type PersonRow = Readonly<{
  staff_person_id: string;
  name: string;
  role: string;
  archived_at: number | null;
}>;

type ShiftRow = Readonly<{
  staff_person_id: string;
  date: string;
  starts_at_minute: number;
  ends_at_minute: number;
}>;

function personOf(row: PersonRow): StaffPerson {
  return {
    personId: row.staff_person_id,
    name: row.name,
    role: row.role,
    archived: row.archived_at !== null,
  };
}

function shiftOf(row: ShiftRow): StaffShift {
  return {
    personId: row.staff_person_id,
    date: row.date,
    startsAtMinute: row.starts_at_minute,
    endsAtMinute: row.ends_at_minute,
  };
}

async function readShifts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  from: string,
  to: string,
): Promise<StaffShift[]> {
  const rows = await db
    .prepare(
      `SELECT staff_person_id, date, starts_at_minute, ends_at_minute
         FROM staff_shift
        WHERE organisation_id = ? AND date BETWEEN ? AND ?
        ORDER BY date, starts_at_minute, staff_person_id`,
    )
    .bind(organisationId, from, to)
    .all<ShiftRow>();
  return rows.results.map(shiftOf);
}

export type StaffRosterWeek = Readonly<{
  view: StaffRosterView;
  hours: ShopHours | null;
}>;

export async function readStaffRosterWeek(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  week: string | null,
  now: number,
): Promise<StaffRosterWeek> {
  const { weekStart, hours } = await readShopHoursOfWeek(
    db,
    organisationId,
    week,
    now,
  );
  const from = addShopDays(weekStart, -7);
  const to = addShopDays(weekStart, 6);
  const [people, shifts] = await Promise.all([
    db
      .prepare(
        `SELECT staff_person_id, name, role, archived_at
           FROM staff_person
          WHERE organisation_id = ?
          ORDER BY archived_at IS NOT NULL, created_at, staff_person_id
          LIMIT 1000`,
      )
      .bind(organisationId)
      .all<PersonRow>(),
    readShifts(db, organisationId, from, to),
  ]);
  const thisWeek = shifts.filter((shift) => shift.date >= weekStart);
  return {
    hours,
    view: {
      ok: true,
      weekStart,
      people: people.results.map(personOf),
      shifts: thisWeek,
      previousWeek: shifts.filter((shift) => shift.date < weekStart),
      gaps: [...rosterWeekGaps(hours, rosterWeekDates(weekStart), thisWeek)],
    },
  };
}

export type StaffRosterSaveError =
  | "staff_roster_invalid"
  | "staff_roster_changed"
  | "staff_person_unknown"
  | "staff_person_archived"
  | "staff_person_limit";

type SaveInput = Readonly<{
  organisationId: OrganisationId;
  userId: string | null;
  now: number;
}>;

type StaffRosterSaved = Readonly<{
  changed: boolean;
  replaced: readonly DayShifts[];
}>;

export type StaffPersonSet = Readonly<{
  personId: string;
  before: StaffDetails | null;
  after: StaffDetails;
}>;

export async function setStaffPeople(
  db: OrganisationDatabase,
  input: SaveInput & Readonly<{ people: readonly StaffPersonSet[] }>,
): Promise<Result<StaffRosterSaved, StaffRosterSaveError>> {
  const { people, ...save } = input;
  const stored = people.some((change) => change.before === null)
    ? await readStaffPeople(db, input.organisationId)
    : new Map<string, StaffPerson>();
  return saveRoster(
    db,
    save,
    parseStaffPeopleSave({
      people: people.map(({ personId, before, after }) => {
        const person = stored.get(personId);
        return {
          personId,
          before: before ?? (person === undefined ? null : detailsOf(person)),
          after,
        };
      }),
    }),
  );
}

async function saveRoster(
  db: OrganisationDatabase,
  input: SaveInput,
  save: StaffRosterSave | null,
): Promise<Result<StaffRosterSaved, StaffRosterSaveError>> {
  return save === null
    ? { ok: false, error: "staff_roster_invalid" }
    : applyRosterSave(db, input, save);
}

type StaffDaySet = Readonly<{
  personId: string;
  date: string;
  shifts: DayShifts;
  before: DayShifts | null;
}>;

export async function setStaffShifts(
  db: OrganisationDatabase,
  input: SaveInput & Readonly<{ days: readonly StaffDaySet[] }>,
): Promise<Result<StaffRosterSaved, StaffRosterSaveError>> {
  const { days, ...save } = input;
  const dates = days.map((day) => day.date).sort();
  const stored = days.some((day) => day.before === null)
    ? await readShifts(
        db,
        input.organisationId,
        dates[0] ?? "",
        dates.at(-1) ?? "",
      )
    : [];
  return saveRoster(
    db,
    save,
    parseStaffRosterSave({
      people: [],
      shifts: days.map(({ personId, date, shifts, before }) => ({
        personId,
        date,
        before:
          before ??
          dayShiftsOf(
            stored.filter(
              (shift) => shift.personId === personId && shift.date === date,
            ),
          ),
        after: dayShiftsOf(shifts),
      })),
    }),
  );
}

export async function readStaffDays(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  days: readonly Pick<StaffDaySet, "personId" | "date">[],
): Promise<readonly Readonly<{ name: string | null; shifts: DayShifts }>[]> {
  const dates = days.map((day) => day.date).sort();
  const [people, stored] = await Promise.all([
    readStaffPeople(db, organisationId),
    readShifts(db, organisationId, dates[0] ?? "", dates.at(-1) ?? ""),
  ]);
  return days.map(({ personId, date }) => ({
    name: people.get(personId)?.name ?? null,
    shifts: dayShiftsOf(
      stored.filter(
        (shift) => shift.personId === personId && shift.date === date,
      ),
    ),
  }));
}

export async function readStaffPeople(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<Map<string, StaffPerson>> {
  const rows = await db
    .prepare(
      `SELECT staff_person_id, name, role, archived_at
         FROM staff_person WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .all<PersonRow>();
  return new Map(
    rows.results.map((row) => [row.staff_person_id, personOf(row)]),
  );
}

async function applyRosterSave(
  db: OrganisationDatabase,
  input: SaveInput,
  save: StaffRosterSave,
): Promise<Result<StaffRosterSaved, StaffRosterSaveError>> {
  const { organisationId, userId, now } = input;
  const people = await readStaffPeople(db, organisationId);
  const activeBefore = activeCount(people);
  const statements: D1PreparedStatement[] = [];
  let added = 0;
  let today: string | undefined;
  for (const change of save.people) {
    const stored = people.get(change.personId);
    const before = stored === undefined ? null : detailsOf(stored);
    if (sameStaffDetails(before, change.after)) continue;
    if (!sameStaffDetails(before, change.before))
      return { ok: false, error: "staff_roster_changed" };
    people.set(change.personId, { personId: change.personId, ...change.after });
    if (stored === undefined) added += 1;
    if (stored !== undefined && !stored.archived && change.after.archived)
      statements.push(
        db
          .prepare(
            `DELETE FROM staff_shift
              WHERE organisation_id = ? AND staff_person_id = ? AND date >= ?`,
          )
          .bind(
            organisationId,
            change.personId,
            (today ??= await readShopToday(db, organisationId, now)),
          ),
      );
    statements.push(
      db
        .prepare(
          `INSERT INTO staff_person (
             organisation_id, staff_person_id, name, role, archived_at,
             created_at, updated_by_user_id, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (organisation_id, staff_person_id) DO UPDATE SET
             name = excluded.name,
             role = excluded.role,
             archived_at = CASE
               WHEN excluded.archived_at IS NULL THEN NULL
               ELSE COALESCE(staff_person.archived_at, excluded.archived_at)
             END,
             updated_by_user_id = excluded.updated_by_user_id,
             updated_at = excluded.updated_at`,
        )
        .bind(
          organisationId,
          change.personId,
          change.after.name,
          change.after.role,
          change.after.archived ? now : null,
          now + added,
          userId,
          now,
        ),
    );
  }
  const activeAfter = activeCount(people);
  if (activeAfter > STAFF_PERSON_LIMIT && activeAfter > activeBefore)
    return { ok: false, error: "staff_person_limit" };
  const dates = save.shifts.map((change) => change.date).sort();
  const shifts = new Map<string, StaffShift[]>();
  if (dates.length > 0)
    for (const shift of await readShifts(
      db,
      organisationId,
      dates[0] ?? "",
      dates.at(-1) ?? "",
    )) {
      const key = `${shift.personId}|${shift.date}`;
      shifts.set(key, [...(shifts.get(key) ?? []), shift]);
    }
  const replaced: DayShifts[] = [];
  for (const change of save.shifts) {
    const before = dayShiftsOf(
      shifts.get(`${change.personId}|${change.date}`) ?? [],
    );
    replaced.push(before);
    if (sameDayShifts(before, change.after)) continue;
    if (!sameDayShifts(before, change.before))
      return { ok: false, error: "staff_roster_changed" };
    const person = people.get(change.personId);
    if (person === undefined)
      return { ok: false, error: "staff_person_unknown" };
    if (change.after.length > 0 && person.archived)
      return { ok: false, error: "staff_person_archived" };
    for (const stored of before) {
      if (
        change.after.some(
          (shift) => shift.startsAtMinute === stored.startsAtMinute,
        )
      )
        continue;
      statements.push(
        db
          .prepare(
            `DELETE FROM staff_shift
              WHERE organisation_id = ? AND staff_person_id = ? AND date = ?
                AND starts_at_minute = ?`,
          )
          .bind(
            organisationId,
            change.personId,
            change.date,
            stored.startsAtMinute,
          ),
      );
    }
    for (const shift of change.after) {
      if (
        before.some(
          (stored) =>
            stored.startsAtMinute === shift.startsAtMinute &&
            stored.endsAtMinute === shift.endsAtMinute,
        )
      )
        continue;
      statements.push(
        db
          .prepare(
            `INSERT INTO staff_shift (
               organisation_id, staff_person_id, date, starts_at_minute,
               ends_at_minute, updated_by_user_id, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (organisation_id, staff_person_id, date, starts_at_minute)
             DO UPDATE SET
               ends_at_minute = excluded.ends_at_minute,
               updated_by_user_id = excluded.updated_by_user_id,
               updated_at = excluded.updated_at`,
          )
          .bind(
            organisationId,
            change.personId,
            change.date,
            shift.startsAtMinute,
            shift.endsAtMinute,
            userId,
            now,
          ),
      );
    }
  }
  if (statements.length > 0) await db.batch(statements);
  return { ok: true, value: { changed: statements.length > 0, replaced } };
}

function detailsOf(person: StaffPerson): StaffDetails {
  return { name: person.name, role: person.role, archived: person.archived };
}

function activeCount(people: ReadonlyMap<string, StaffPerson>): number {
  let count = 0;
  for (const person of people.values()) if (!person.archived) count += 1;
  return count;
}
