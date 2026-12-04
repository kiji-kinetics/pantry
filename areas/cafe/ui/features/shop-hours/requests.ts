import {
  parseShopHoursView,
  type ShopHoursSave,
  type ShopHoursView,
} from "@kiji-kinetics/control-api";

import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

/** The Shop hours page's calls to the Platform (Plan 102). */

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
