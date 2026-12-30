import { isShopDate } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { readStaffRosterWeek } from "../../data/staff-roster";

/**
 * The staff roster of the café (Plan 102 phase 2). An operator, an admin and
 * the owner read it; a viewer reads the shop hours only (D5).
 *
 *   GET  …/roster?week=<date>   the people, the shifts and the gaps of the
 *                               week of the date (this week with no date)
 *
 * The people change through the operation `roster.people_set`, and the shifts
 * through `roster.shifts_set` (FND-12).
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
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const week = new URL(request.url).searchParams.get("week");
  if (week !== null && !isShopDate(week))
    return controlError("staff_roster_invalid", 422);
  const read = await readStaffRosterWeek(
    authorized.executionScope.database,
    authorized.organisationId,
    week,
    Date.now(),
  );
  return controlJson(read.view);
}
