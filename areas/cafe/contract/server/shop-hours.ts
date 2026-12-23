import type { ShopHours } from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

/**
 * The shop hours (Plan 102) for the other areas. The Café area owns the
 * records, and the Worker registers the implementation (`worker-ports.ts`).
 * Only a read: the operation `shop_hours.change` changes the hours.
 */
export type ShopHoursPort = Readonly<{
  /** The week, and the special days from the date of `now` in the shop. */
  readAt: (
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    now: number,
  ) => Promise<ShopHours | null>;
}>;

export const shopHours = definePort<ShopHoursPort>("shop_hours");
