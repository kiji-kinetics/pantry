import type { ShopHoursChange } from "@kiji-kinetics/control-api";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";

/** The shop hours as the agent reads them (Plan 102). */
export type ShopHoursToolRead = Readonly<{
  /** False until a person saves the hours on the Hours & roster page. */
  set: boolean;
  timeZone: string | null;
  openNow: boolean | null;
  /** The next opening, in the shop's time zone, when the shop is closed now. */
  nextOpening: Readonly<{ date: string; time: string }> | null;
  week: readonly Readonly<{ weekday: string; hours: string }>[];
  days: readonly Readonly<{
    date: string;
    weekday: string;
    hours: string;
    special: boolean;
    reason: string;
  }>[];
}>;

export type ShopHoursReadRequest = Readonly<{
  /** The first date; null for the shop's today. */
  from: string | null;
  days: number;
}>;

/** A shop hours request that was refused, in words that the agent can act on. */
export class ShopHoursRequestError extends ToolRequestError {}

/** What a turn gives to the shop hours tools. */
export type HoursToolServices = {
  readonly readShopHours: (
    request: ShopHoursReadRequest,
  ) => Promise<ShopHoursToolRead>;
  readonly proposeShopHours: (change: ShopHoursChange) => Promise<unknown>;
};

export const defineHoursTool = defineToolFamily<HoursToolServices>()("hours");
