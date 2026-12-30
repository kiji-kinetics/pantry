import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  parseShopDayCloseInput,
  type ShopDayCloseInput,
} from "@kiji-kinetics/kitchen-control-api";

export type ShopDayErrorCode =
  | "shop_day_changed"
  | "shop_day_float_fixed"
  | "shop_currency_unknown"
  | "shop_hours_not_set"
  | "day_already_closed"
  | "commerce_not_connected"
  | "commerce_unavailable";

const CLOSE_REFUSALS = [
  "shop_day_changed",
  "shop_day_float_fixed",
  "shop_currency_unknown",
  "shop_hours_not_set",
  "day_already_closed",
  "commerce_not_connected",
] as const satisfies readonly ShopDayErrorCode[];

export type ShopDayCloseRefusalCode = (typeof CLOSE_REFUSALS)[number];

export function isShopDayCloseRefusal(
  code: string,
): code is ShopDayCloseRefusalCode {
  return CLOSE_REFUSALS.some((refusal) => refusal === code);
}

export type ShopDayCloseDraft = ShopDayCloseInput &
  Readonly<{ businessDate: string; currency: string }>;

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u;
const CURRENCY = /^[A-Z]{3}$/u;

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
