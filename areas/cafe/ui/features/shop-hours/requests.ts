import {
  parseShopHoursView,
  parseStaffRosterSaved,
  parseStaffRosterView,
  type ShopHoursSave,
  type ShopHoursView,
  type StaffRosterSave,
  type StaffRosterSaved,
  type StaffRosterView,
} from "@kiji-kinetics/control-api";

import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

/** The Hours & roster page's calls to the Platform (Plan 102). */

function shopHoursPath(organisationId: string): string {
  return controlPath(organisationId, "shop-hours");
}

export async function readShopHours(
  organisationId: string,
  signal: AbortSignal,
): Promise<ShopHoursView> {
  const view = parseShopHoursView(
    await controlRead(shopHoursPath(organisationId), signal),
  );
  if (view === null) throw new Error("The shop hours answer is not valid.");
  return view;
}

/** Saves the whole week and the special days, and reads them again. */
export async function writeShopHours(
  organisationId: string,
  save: ShopHoursSave,
  idempotencyKey: string,
): Promise<ShopHoursView> {
  const { orderPage } = await requestOperation(
    organisationId,
    "shop_hours.change",
    { change: { kind: "all", save } },
    idempotencyKey,
  );
  const view = parseShopHoursView({
    ...(await readShopHours(organisationId, new AbortController().signal)),
    orderPage,
  });
  if (view === null) throw new Error("The shop hours answer is not valid.");
  return view;
}

/** The roster of the week that starts on `weekStart`. */
export async function readRoster(
  organisationId: string,
  weekStart: string,
  signal: AbortSignal,
): Promise<StaffRosterView> {
  const view = parseStaffRosterView(
    await controlRead(
      `${controlPath(organisationId, "roster")}?${new URLSearchParams({ week: weekStart }).toString()}`,
      signal,
    ),
  );
  if (view === null) throw new Error("The roster answer is not valid.");
  return view;
}

/**
 * Saves the people first, because a shift can name a new person, and then
 * all the shifts in one operation.
 */
export async function writeRoster(
  organisationId: string,
  save: StaffRosterSave,
  idempotencyKey: string,
): Promise<StaffRosterSaved> {
  let changed = false;
  if (save.people.length > 0) {
    const saved = parseStaffRosterSaved(
      await controlMutation(
        controlPath(organisationId, "roster"),
        "PUT",
        { people: save.people, shifts: [] },
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    );
    if (saved === null) throw new Error("The roster answer is not valid.");
    changed = saved.changed;
  }
  if (save.shifts.length > 0) {
    const outcome = await requestOperation(
      organisationId,
      "roster.shifts_set",
      {
        days: save.shifts.map(({ personId, date, before, after }) => ({
          personId,
          date,
          shifts: after,
          before,
        })),
      },
      idempotencyKey,
    );
    changed ||= outcome.changed === true;
  }
  return { ok: true, changed };
}
