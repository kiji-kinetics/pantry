import {
  addShopDays,
  applyShopHoursChange,
  parseShopHours,
  parseShopHoursSave,
  shopLocalTime,
  shopWeekStart,
  type ShopHours,
  type ShopHoursChange,
  type ShopHoursSave,
  type ShopHoursView,
  type ShopSpecialDay,
  type ShopWeekdayHours,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";

/**
 * The opening hours of the shop of an Organisation (Plan 102): one row with
 * the time zone and the week, and one row for each special day. The device
 * alerts, the Hours page, the QR order page and the agent read them here, so
 * the shop has one set of hours.
 */

type SpecialDayRow = Readonly<{
  date: string;
  closed: number;
  opens_at_minute: number;
  closes_at_minute: number;
  reason: string;
}>;

function specialDayOf(row: SpecialDayRow): ShopSpecialDay {
  return {
    date: row.date,
    closed: row.closed === 1,
    opensAtMinute: row.opens_at_minute,
    closesAtMinute: row.closes_at_minute,
    reason: row.reason,
  };
}

function parseWeek(raw: string): readonly ShopWeekdayHours[] | null {
  try {
    const week: unknown = JSON.parse(raw);
    return (
      parseShopHours({ timeZone: "UTC", week, specialDays: [] })?.week ?? null
    );
  } catch {
    return null;
  }
}

async function readWeek(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<Pick<ShopHours, "timeZone" | "week"> | null> {
  const row = await db
    .prepare(
      "SELECT time_zone, week_json FROM shop_hours WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ time_zone: string; week_json: string }>();
  if (row === null) return null;
  const week = parseWeek(row.week_json);
  // A week that does not parse is a programmer error: only this module writes it.
  if (week === null) throw new Error("The stored shop week is not valid.");
  return { timeZone: row.time_zone, week: [...week] };
}

async function readSpecialDays(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  from: string,
): Promise<ShopSpecialDay[]> {
  const rows = await db
    .prepare(
      `SELECT date, closed, opens_at_minute, closes_at_minute, reason
         FROM shop_special_day
        WHERE organisation_id = ? AND date >= ?
        ORDER BY date`,
    )
    .bind(organisationId, from)
    .all<SpecialDayRow>();
  return rows.results.map(specialDayOf);
}

/**
 * The time zone of the shop hours, whose midnight starts the shop's day.
 * Null until a person saves the hours.
 */
export async function readShopTimeZone(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<string | null> {
  const row = await db
    .prepare("SELECT time_zone FROM shop_hours WHERE organisation_id = ?")
    .bind(organisationId)
    .first<{ time_zone: string }>();
  return row?.time_zone ?? null;
}

/**
 * The hours with the special days from a date on. Null until a person saves
 * the hours.
 */
export async function readShopHoursFrom(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  from: string,
): Promise<ShopHours | null> {
  const week = await readWeek(db, organisationId);
  return week === null
    ? null
    : {
        ...week,
        specialDays: await readSpecialDays(db, organisationId, from),
      };
}

/**
 * The hours that matter at an instant: the week, and the special days from
 * the date of that instant in the shop. `shopOpenState` reads them.
 */
export async function readShopHoursAt(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<ShopHours | null> {
  const week = await readWeek(db, organisationId);
  if (week === null) return null;
  const today = shopLocalTime(week.timeZone, now).date;
  return {
    ...week,
    specialDays: await readSpecialDays(db, organisationId, today),
  };
}

/** The date of now in the shop, or in UTC before a person saves the hours. */
function todayOf(
  stored: Pick<ShopHours, "timeZone"> | null,
  now: number,
): string {
  return shopLocalTime(stored?.timeZone ?? "UTC", now).date;
}

/** The date of now in the shop: an archived person loses the shifts from it on. */
export async function readShopToday(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<string> {
  return todayOf(await readWeek(db, organisationId), now);
}

/**
 * The hours of one week: the week, and the special days from its Monday on.
 * `week` is a date of the week, or null for this week in the shop. The
 * roster reads them for the gaps of its dates. `hours` is null until a person
 * saves the hours.
 */
export async function readShopHoursOfWeek(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  week: string | null,
  now: number,
): Promise<Readonly<{ weekStart: string; hours: ShopHours | null }>> {
  const stored = await readWeek(db, organisationId);
  const weekStart = shopWeekStart(week ?? todayOf(stored, now));
  return {
    weekStart,
    hours:
      stored === null
        ? null
        : {
            ...stored,
            specialDays: await readSpecialDays(db, organisationId, weekStart),
          },
  };
}

/**
 * What the Hours page shows: the hours with the special days from the start
 * of last week. A save replaces the special days from that date on, so an
 * older special day stays as it is.
 */
export async function readShopHoursView(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<ShopHoursView> {
  const week = await readWeek(db, organisationId);
  const today = shopLocalTime(week?.timeZone ?? "UTC", now).date;
  const specialDaysFrom = addShopDays(shopWeekStart(today), -7);
  return {
    ok: true,
    hours:
      week === null
        ? null
        : {
            ...week,
            specialDays: await readSpecialDays(
              db,
              organisationId,
              specialDaysFrom,
            ),
          },
    specialDaysFrom,
  };
}

export type ShopHoursSaveError = "shop_hours_invalid";

function sameDay(left: ShopSpecialDay, right: ShopSpecialDay): boolean {
  return (
    left.closed === right.closed &&
    left.opensAtMinute === right.opensAtMinute &&
    left.closesAtMinute === right.closesAtMinute &&
    left.reason === right.reason
  );
}

/**
 * Saves the week, the time zone and the special days from `specialDaysFrom`
 * on. It writes only the rows that change: a save of the stored hours writes
 * nothing. `changed` says if a row changed.
 */
export async function saveShopHours(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    save: unknown;
    userId: string | null;
    now: number;
  }>,
): Promise<
  Result<Readonly<{ hours: ShopHours; changed: boolean }>, ShopHoursSaveError>
> {
  const save = parseShopHoursSave(input.save);
  if (save === null) return { ok: false, error: "shop_hours_invalid" };
  const { organisationId } = input;
  const { hours, specialDaysFrom } = save;
  const stored = await readShopHoursFrom(db, organisationId, specialDaysFrom);
  const statements: D1PreparedStatement[] = [];
  const weekJson = JSON.stringify(hours.week);
  if (
    stored === null ||
    stored.timeZone !== hours.timeZone ||
    JSON.stringify(stored.week) !== weekJson
  )
    statements.push(
      db
        .prepare(
          `INSERT INTO shop_hours (
             organisation_id, time_zone, week_json, updated_by_user_id,
             updated_at
           ) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (organisation_id) DO UPDATE SET
             time_zone = excluded.time_zone,
             week_json = excluded.week_json,
             updated_by_user_id = excluded.updated_by_user_id,
             updated_at = excluded.updated_at`,
        )
        .bind(
          organisationId,
          hours.timeZone,
          weekJson,
          input.userId,
          input.now,
        ),
    );
  const before = new Map(
    (stored?.specialDays ?? []).map((day) => [day.date, day]),
  );
  for (const day of hours.specialDays) {
    const old = before.get(day.date);
    before.delete(day.date);
    if (old !== undefined && sameDay(old, day)) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO shop_special_day (
             organisation_id, date, closed, opens_at_minute, closes_at_minute,
             reason
           ) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (organisation_id, date) DO UPDATE SET
             closed = excluded.closed,
             opens_at_minute = excluded.opens_at_minute,
             closes_at_minute = excluded.closes_at_minute,
             reason = excluded.reason`,
        )
        .bind(
          organisationId,
          day.date,
          day.closed ? 1 : 0,
          day.opensAtMinute,
          day.closesAtMinute,
          day.reason,
        ),
    );
  }
  for (const date of before.keys())
    statements.push(
      db
        .prepare(
          "DELETE FROM shop_special_day WHERE organisation_id = ? AND date = ?",
        )
        .bind(organisationId, date),
    );
  if (statements.length > 0) await db.batch(statements);
  return { ok: true, value: { hours, changed: statements.length > 0 } };
}

/**
 * The save that one change makes: the stored hours with the change, and the
 * special days from the shop's today on. An agent's card saves it.
 */
export async function shopHoursSaveOf(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  change: ShopHoursChange,
  now: number,
): Promise<Result<ShopHoursSave, "shop_hours_not_set">> {
  const hours = await readShopHoursAt(db, organisationId, now);
  if (hours === null) return { ok: false, error: "shop_hours_not_set" };
  const today = shopLocalTime(hours.timeZone, now).date;
  const changed = applyShopHoursChange(hours, change);
  return {
    ok: true,
    value: {
      hours: {
        ...changed,
        specialDays: changed.specialDays.filter((day) => day.date >= today),
      },
      specialDaysFrom: today,
    },
  };
}
