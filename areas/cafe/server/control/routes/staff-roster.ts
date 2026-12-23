import { isShopDate } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { readStaffRosterWeek, saveStaffPeople } from "../../data/staff-roster";

/**
 * The staff roster of the café (Plan 102 phase 2). An operator, an admin and
 * the owner read and save it; a viewer reads the shop hours only (D5).
 *
 *   GET  …/roster?week=<date>   the people, the shifts and the gaps of the
 *                               week of the date (this week with no date)
 *   PUT  …/roster               the changes of the staff list, each with the
 *                               value that the page read
 *
 * A save of the stored roster writes nothing, so a repeat of a request is
 * safe. A save that meets a change made after the read writes nothing and
 * answers 409 `staff_roster_changed`. The shifts change only through the
 * operation `roster.shifts_set` (FND-12).
 */

export type StaffRosterControlRoute = Readonly<{
  kind: "staffRoster";
  organisationIdRaw: string;
}>;

const STAFF_ROSTER_PATH = /^\/v1\/control\/organisations\/([^/]+)\/roster$/u;

export function matchStaffRosterControlRoute(
  pathname: string,
): StaffRosterControlRoute | null {
  const match = STAFF_ROSTER_PATH.exec(pathname);
  return match?.[1] === undefined
    ? null
    : { kind: "staffRoster", organisationIdRaw: decodeURIComponent(match[1]) };
}

export async function handleStaffRosterControlRoute(
  request: Request,
  env: Env,
  route: StaffRosterControlRoute,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "PUT")
    return controlError("method_not_allowed", 405);
  const mutation = request.method === "PUT";
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    mutation,
  );
  if (!authorized.ok) return authorized.response;
  const db = authorized.executionScope.database;
  if (!mutation) {
    const week = new URL(request.url).searchParams.get("week");
    if (week !== null && !isShopDate(week))
      return controlError("staff_roster_invalid", 422);
    const read = await readStaffRosterWeek(
      db,
      authorized.organisationId,
      week,
      Date.now(),
    );
    return controlJson(read.view);
  }
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("staff_roster_invalid", 422);
  const saved = await saveStaffPeople(db, {
    organisationId: authorized.organisationId,
    save: body.value,
    userId: authorized.authenticated.session.userId,
    now: Date.now(),
  });
  if (!saved.ok)
    return controlError(
      saved.error,
      saved.error === "staff_roster_changed" ? 409 : 422,
    );
  return controlJson({ ok: true, changed: saved.value.changed });
}
