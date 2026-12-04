import type { ShopHours, ShopHoursOrderPage } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * One save of the shop hours (Plan 102), as `PUT …/shop-hours` makes it: the
 * Organisation's rows, then the hours on the QR order page. The Café area
 * owns the save, and the Worker registers the implementation
 * (`worker-ports.ts`), so that a configuration draft that a person confirms
 * saves the hours in the same way.
 */
export type ShopHoursSaveInput = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  /** The body of the save: `ShopHoursSave` of `@kiji-kinetics/control-api`. */
  save: unknown;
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

export type ShopHoursSavePort = Readonly<{
  save: (
    input: ShopHoursSaveInput,
  ) => Promise<Result<ShopHoursSaved, "shop_hours_invalid">>;
}>;

export const shopHoursSave = definePort<ShopHoursSavePort>("shop_hours_save");
