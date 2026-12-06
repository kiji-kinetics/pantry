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

export async function writeShopHours(
  organisationId: string,
  save: ShopHoursSave,
  idempotencyKey: string,
): Promise<ShopHoursView> {
  const view = parseShopHoursView(
    await controlMutation(
      shopHoursPath(organisationId),
      "PUT",
      save,
      undefined,
      {
        kind: "prepared",
        idempotencyKey,
      },
    ),
  );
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

export async function writeRoster(
  organisationId: string,
  save: StaffRosterSave,
  idempotencyKey: string,
): Promise<StaffRosterSaved> {
  const saved = parseStaffRosterSaved(
    await controlMutation(
      controlPath(organisationId, "roster"),
      "PUT",
      save,
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
  if (saved === null) throw new Error("The roster answer is not valid.");
  return saved;
}
