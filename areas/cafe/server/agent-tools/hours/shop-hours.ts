import { Type } from "typebox";
import { isShopDate } from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { DATE_PATTERN } from "./clock-text";
import { defineHoursTool, type ShopHoursReadRequest } from "./services";

/** The shop hours of the Hours & roster page for the Portal chat agent (Plan 102). */

export const shopHoursRead = defineHoursTool({
  name: "shop_hours_read",
  description:
    "Read when the shop is open, as the Hours & roster page shows it: the time zone, if the shop is open now and its next opening, the hours of each weekday, and the hours of each date from `from` (null for today) for `days` days (1 to 62). " +
    "A date with special true has its own hours, such as a holiday, with its reason. set false means that nobody saved the hours yet.",
  input: Type.Object(
    {
      from: Type.Union([Type.String({ pattern: DATE_PATTERN }), Type.Null()]),
      days: Type.Integer({ minimum: 1, maximum: 62 }),
    },
    { additionalProperties: false },
  ),
  decode: (input): ShopHoursReadRequest => {
    if (input.from !== null && !isShopDate(input.from))
      throw new ProposalArgumentError(
        "shop_hours_read needs from as a real date, such as 2026-12-24, or null for today.",
      );
    return input;
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: { kind: "capability", capability: CAPABILITY_KEYS.shopHoursRead },
  unavailable: "shop hours read is unavailable",
  handler: ({ readShopHours }) =>
    readShopHours === undefined
      ? undefined
      : (request) => readShopHours(request),
});
