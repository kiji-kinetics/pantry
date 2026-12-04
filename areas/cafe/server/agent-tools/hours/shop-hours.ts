import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import {
  isShopDate,
  parseShopHoursChange,
  type ShopHoursChange,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { defineHoursTool, type ShopHoursReadRequest } from "./services";

/** The Shop hours page for the Portal chat agent (Plan 102). */

const DATE = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";
const TIME = "^([01][0-9]|2[0-3]):[0-5][0-9]$|^24:00$";

export const shopHoursRead = defineHoursTool({
  name: "shop_hours_read",
  description:
    "Read when the shop is open, as the Shop hours page shows it: the time zone, if the shop is open now and its next opening, the hours of each weekday, and the hours of each date from `from` (null for today) for `days` days (1 to 62). " +
    "A date with special true has its own hours, such as a holiday, with its reason. set false means that nobody saved the hours yet.",
  input: Type.Object(
    {
      from: Type.Union([Type.String({ pattern: DATE }), Type.Null()]),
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

export const shopHoursPropose = defineHoursTool({
  name: "shop_hours_propose",
  description:
    "Propose new shop hours. It changes nothing: the person who asked confirms the exact hours on a card in this chat. Then the Shop hours page, the QR order page and the device alerts use them. " +
    "kind date: the hours of one date, such as a holiday (give date and reason, reason can be empty). kind date_cleared: the date is no longer a special day, and its weekday's hours apply (give date). kind weekday: the hours of each week on one weekday, 0 is Monday (give weekday). " +
    "For date and weekday give closed, and opens and closes as HH:MM in the shop's time zone (24:00 is midnight); for a closed day send opens and closes null. Read shop_hours_read first. Only when the person asks.",
  input: Type.Object(
    {
      kind: Type.Union([
        Type.Literal("date"),
        Type.Literal("date_cleared"),
        Type.Literal("weekday"),
      ]),
      date: Type.Union([Type.String({ pattern: DATE }), Type.Null()]),
      weekday: Type.Union([
        Type.Integer({ minimum: 0, maximum: 6 }),
        Type.Null(),
      ]),
      closed: Type.Union([Type.Boolean(), Type.Null()]),
      opens: Type.Union([Type.String({ pattern: TIME }), Type.Null()]),
      closes: Type.Union([Type.String({ pattern: TIME }), Type.Null()]),
      reason: Type.Union([
        Type.Unsafe<string>(textLimit({ type: "string", maxLength: 80 })),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  decode: (input): ShopHoursChange => {
    const change = parseShopHoursChange(changeOf(input));
    if (change === null)
      throw new ProposalArgumentError(
        "shop_hours_propose needs: kind date with date, closed, opens, closes and reason; kind date_cleared with date; or kind weekday with weekday 0 (Monday) to 6, closed, opens and closes. An open day opens before it closes. Send null for each field that the kind does not use.",
      );
    return change;
  },
  // The proposal stages a card; the person's confirmation changes the hours.
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.shopHoursPropose,
  },
  directOnly: true,
  unavailable: "shop hours proposal is unavailable",
  handler: ({ proposeShopHours }) =>
    proposeShopHours === undefined
      ? undefined
      : (change) => proposeShopHours(change),
});

function minuteOf(text: string | null): number | null {
  if (text === null) return null;
  const [hours = "", minutes = ""] = text.split(":");
  return Number(hours) * 60 + Number(minutes);
}

/** The model's flat fields as a change; `parseShopHoursChange` checks it. */
function changeOf(
  input: Readonly<{
    kind: string;
    date: string | null;
    weekday: number | null;
    closed: boolean | null;
    opens: string | null;
    closes: string | null;
    reason: string | null;
  }>,
): unknown {
  if (input.kind === "date_cleared")
    return { kind: "date_cleared", date: input.date };
  const closed = input.closed === true;
  // A closed day keeps hours, so that opening it again shows a usual day.
  const day = {
    closed,
    opensAtMinute: minuteOf(input.opens) ?? (closed ? 10 * 60 : null),
    closesAtMinute: minuteOf(input.closes) ?? (closed ? 19 * 60 : null),
  };
  return input.kind === "weekday"
    ? { kind: "weekday", weekday: input.weekday, day }
    : { kind: "date", date: input.date, day, reason: input.reason ?? "" };
}
