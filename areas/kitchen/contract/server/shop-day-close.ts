// The close of the shop's day that the chat agent proposes and a person
// confirms on a card (Plan 110 phase 2, KIT-05). The card keeps the cash
// that the person counted and the day that the agent read when it staged the
// card; the confirmation closes the day through the port `shopDayClose`,
// which the Worker wires to the Close the day sheet's own close. The
// Organisation area imports this file, not a Kitchen server file.
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  parseShopDayCloseInput,
  type ShopDayCloseInput,
} from "@kiji-kinetics/kitchen-control-api";

/** Each refusal of a shop day read or close. */
export type ShopDayErrorCode =
  | "shop_day_changed"
  | "shop_day_float_fixed"
  | "shop_currency_unknown"
  | "shop_hours_not_set"
  | "day_already_closed"
  | "commerce_not_connected"
  | "commerce_unavailable";

/**
 * The refusals of a close that changed nothing. `commerce_unavailable` is
 * not one: then nobody knows if the day closed, and the card stays claimed
 * until a confirmation again finishes it under the same key.
 */
const CLOSE_REFUSALS = [
  "shop_day_changed",
  "shop_day_float_fixed",
  "shop_currency_unknown",
  "shop_hours_not_set",
  "day_already_closed",
  "commerce_not_connected",
] as const satisfies readonly ShopDayErrorCode[];

export type ShopDayCloseRefusalCode = (typeof CLOSE_REFUSALS)[number];

/** True for a refusal of a close that closed nothing. */
export function isShopDayCloseRefusal(
  code: string,
): code is ShopDayCloseRefusalCode {
  return CLOSE_REFUSALS.some((refusal) => refusal === code);
}

/**
 * A close of the day on a card: the cash step of the sheet, with the date
 * and the currency of the open day that the agent read.
 */
export type ShopDayCloseDraft = ShopDayCloseInput &
  Readonly<{ businessDate: string; currency: string }>;

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u;
const CURRENCY = /^[A-Z]{3}$/u;

/** The draft of a stored or a sent body, or null. */
export function parseShopDayCloseDraft(
  value: unknown,
): ShopDayCloseDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { businessDate, currency, ...cash } = value as Record<string, unknown>;
  const input = parseShopDayCloseInput(cash);
  return input === null ||
    typeof businessDate !== "string" ||
    !DATE.test(businessDate) ||
    typeof currency !== "string" ||
    !CURRENCY.test(currency)
    ? null
    : { ...input, businessDate, currency };
}

export type ShopDayEnv = Pick<
  Env,
  "COMMERCE" | "COMMERCE_BASE_URL" | "COMMERCE_SERVICE_TOKEN"
>;

export type ShopDayClosePort = Readonly<{
  /**
   * Closes the open day of the card's date with the card's cash, as the
   * Close the day sheet does. The engine records `actor`. A repeat under the
   * same key answers the same close. The error is the code of the refusal.
   */
  closeFromCard: (
    input: Readonly<{
      env: ShopDayEnv;
      database: OrganisationDatabase;
      organisationId: OrganisationId;
      actor: string;
      draft: ShopDayCloseDraft;
      idempotencyKey: string;
    }>,
  ) => Promise<Result<true, ShopDayErrorCode>>;
}>;

export const shopDayClose = definePort<ShopDayClosePort>("shop_day_close");
