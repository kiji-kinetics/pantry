import type {
  ShopHours,
  ShopHoursChange,
  ShopHoursOrderPage,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * The shop hours (Plan 102) for the other areas. The Café area owns the
 * records, and the Worker registers the implementation (`worker-ports.ts`):
 * a configuration draft that a person confirms saves one change as the
 * Hours & roster page saves the hours, with the QR order page, and the
 * device alerts read the hours of now.
 */
export type ShopHoursChangeInput = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  change: ShopHoursChange;
  userId: string | null;
  now: number;
}>;

export type ShopHoursSaved = Readonly<{
  hours: ShopHours;
  /** True when a row of the Organisation changed. */
  changed: boolean;
  /**
   * The QR order page: the engine took the hours (`updated`), had them
   * already (`unchanged`), the Organisation has no shop (`no_shop`), or the
   * engine did not answer (`failed`; the saved hours stay, and a save again
   * tries again).
   */
  orderPage: ShopHoursOrderPage;
}>;

export type ShopHoursPort = Readonly<{
  /**
   * Saves one change: the stored hours with the change, and the special
   * days from the shop's today on. `shop_hours_not_set` until a person saves
   * the week on the page.
   */
  saveChange: (
    input: ShopHoursChangeInput,
  ) => Promise<
    Result<ShopHoursSaved, "shop_hours_invalid" | "shop_hours_not_set">
  >;
  /** The week, and the special days from the date of `now` in the shop. */
  readAt: (
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    now: number,
  ) => Promise<ShopHours | null>;
}>;

export const shopHours = definePort<ShopHoursPort>("shop_hours");
