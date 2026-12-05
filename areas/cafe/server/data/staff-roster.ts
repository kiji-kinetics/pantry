import {
  addShopDays,
  parseStaffRosterSave,
  rosterWeekDates,
  rosterWeekGaps,
  sameShiftTime,
  sameStaffDetails,
  STAFF_PERSON_LIMIT,
  type ShiftTime,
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

/**
 * The staff roster of the café (Plan 102 phase 2): `staff_person` and
 * `staff_shift`. The Hours & roster page and the agent read one week here and
 * change it here, so both see the same gaps and the same refusals. A save
 * writes only the rows that change: a save of the stored roster writes
 * nothing.
 */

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

/** The roster of one week, with the shop hours that its gaps come from. */
export type StaffRosterWeek = Readonly<{
  view: StaffRosterView;
  hours: ShopHours | null;
}>;

/**
 * The roster of the week of a date, or of this week in the shop: the active
 * people, each archived person with a shift in the week or the week before,
 * the shifts of both weeks and the gaps of the week.
 */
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
            AND (archived_at IS NULL OR staff_person_id IN (
                  SELECT staff_person_id FROM staff_shift
                   WHERE organisation_id = ? AND date BETWEEN ? AND ?))
          ORDER BY created_at, staff_person_id`,
      )
      .bind(organisationId, organisationId, from, to)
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

/**
 * Why a save changed nothing: the body is not a roster save, a record is no
 * longer what the writer read, a shift names a person that the shop does not
 * have or an archived one, or the shop would have more active people than
 * `STAFF_PERSON_LIMIT`.
 */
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

/**
 * Saves the changes of the staff list and of the shifts in one batch. Each
 * change names the value that the writer read: a record that is now that
 * value takes the change, a record that already holds the change writes
 * nothing, and any other record refuses the whole save.
 */
export async function saveStaffRoster(
  db: OrganisationDatabase,
  input: SaveInput & Readonly<{ save: unknown }>,
): Promise<Result<Readonly<{ changed: boolean }>, StaffRosterSaveError>> {
  const save = parseStaffRosterSave(input.save);
  if (save === null) return { ok: false, error: "staff_roster_invalid" };
  return applyRosterSave(db, input, save);
}

/** One shift as the agent sets it, or null to remove it. */
export type StaffShiftSet = Readonly<{
  personId: string;
  date: string;
  shift: ShiftTime | null;
}>;

/**
 * Sets one shift of one person, as a click on the page does. The stored
 * shift is the value that the change read.
 */
export async function setStaffShift(
  db: OrganisationDatabase,
  input: SaveInput & Readonly<{ set: StaffShiftSet }>,
): Promise<Result<Readonly<{ changed: boolean }>, StaffRosterSaveError>> {
  const { personId, date, shift } = input.set;
  const [stored] = await readShifts(db, input.organisationId, date, date).then(
    (shifts) => shifts.filter((each) => each.personId === personId),
  );
  return saveStaffRoster(db, {
    ...input,
    save: {
      people: [],
      shifts: [
        {
          personId,
          date,
          before:
            stored === undefined
              ? null
              : {
                  startsAtMinute: stored.startsAtMinute,
                  endsAtMinute: stored.endsAtMinute,
                },
          after: shift,
        },
      ],
    },
  });
}

async function applyRosterSave(
  db: OrganisationDatabase,
  input: SaveInput,
  save: StaffRosterSave,
): Promise<Result<Readonly<{ changed: boolean }>, StaffRosterSaveError>> {
  const { organisationId, userId, now } = input;
  const people = new Map(
    (
      await db
        .prepare(
          `SELECT staff_person_id, name, role, archived_at
             FROM staff_person WHERE organisation_id = ?`,
        )
        .bind(organisationId)
        .all<PersonRow>()
    ).results.map((row) => [row.staff_person_id, personOf(row)]),
  );
  const activeBefore = activeCount(people);
  const statements: D1PreparedStatement[] = [];
  // The people of one save keep the order of the save: the read lists the
  // people by the time when they joined.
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
    // An archived person keeps the past shifts and loses the shifts from the
    // shop's today on, also those of a week that the page did not show.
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
  const shifts = new Map(
    dates.length === 0
      ? []
      : (
          await readShifts(
            db,
            organisationId,
            dates[0] ?? "",
            dates.at(-1) ?? "",
          )
        ).map((shift) => [`${shift.personId}|${shift.date}`, shift]),
  );
  for (const change of save.shifts) {
    const stored = shifts.get(`${change.personId}|${change.date}`);
    const before = stored === undefined ? null : timeOf(stored);
    if (sameShiftTime(before, change.after)) continue;
    if (!sameShiftTime(before, change.before))
      return { ok: false, error: "staff_roster_changed" };
    const person = people.get(change.personId);
    if (person === undefined)
      return { ok: false, error: "staff_person_unknown" };
    if (change.after === null) {
      statements.push(
        db
          .prepare(
            `DELETE FROM staff_shift
              WHERE organisation_id = ? AND staff_person_id = ? AND date = ?`,
          )
          .bind(organisationId, change.personId, change.date),
      );
      continue;
    }
    if (person.archived) return { ok: false, error: "staff_person_archived" };
    statements.push(
      db
        .prepare(
          `INSERT INTO staff_shift (
             organisation_id, staff_person_id, date, starts_at_minute,
             ends_at_minute, updated_by_user_id, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (organisation_id, staff_person_id, date) DO UPDATE SET
             starts_at_minute = excluded.starts_at_minute,
             ends_at_minute = excluded.ends_at_minute,
             updated_by_user_id = excluded.updated_by_user_id,
             updated_at = excluded.updated_at`,
        )
        .bind(
          organisationId,
          change.personId,
          change.date,
          change.after.startsAtMinute,
          change.after.endsAtMinute,
          userId,
          now,
        ),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return { ok: true, value: { changed: statements.length > 0 } };
}

function detailsOf(person: StaffPerson): StaffDetails {
  return { name: person.name, role: person.role, archived: person.archived };
}

function timeOf(shift: StaffShift): ShiftTime {
  return {
    startsAtMinute: shift.startsAtMinute,
    endsAtMinute: shift.endsAtMinute,
  };
}

function activeCount(people: ReadonlyMap<string, StaffPerson>): number {
  let count = 0;
  for (const person of people.values()) if (!person.archived) count += 1;
  return count;
}
