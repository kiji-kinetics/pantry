import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { defineCommerceTool } from "./services";
import { decodeWindow, windowInput } from "./window-input";

export const salesRead = defineCommerceTool({
  name: "sales_read",
  description:
    "Read the shop's sales of a time window, as staff see them on the Sales today and Busy hours cards of the Today page: how many orders the shop took and what they took, in total and for each half hour. ordersByChannel counts the orders at the counter, online, from a marketplace and placed by an agent, by the channel rule of the day close. " +
    "An order counts at the time the buyer placed it, and a cancelled order is no sale. buckets lists each half hour with a sale by its start as a UTC instant. " +
    "Give start and end as ISO 8601 timestamps with an offset, such as the start of the shop's day and now. The shop's day starts at midnight in the shop's time zone, which shop_hours_read gives; the day close and the books count the same day. To compare a day with the same weekday of the week before, or to find the busy hours of the last weeks, one call can read the whole window. " +
    "The window is at most 32 days: truncated says when the window held more orders than the read counts. It names no buyer and no product; payments_read lists the card payments.",
  input: windowInput,
  decode: (input) => decodeWindow("sales_read", input),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "sales read is unavailable",
  handler: ({ readSales }) =>
    readSales === undefined ? undefined : (request) => readSales(request),
});
