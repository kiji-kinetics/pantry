import type { ShopHours } from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type ShopHoursPort = Readonly<{
  readAt: (
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    now: number,
  ) => Promise<ShopHours | null>;
}>;

export const shopHours = definePort<ShopHoursPort>("shop_hours");
