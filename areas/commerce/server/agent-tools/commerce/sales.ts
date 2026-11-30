import { CAPABILITY_KEYS } from "@purin-labs/authority/authorization/capability-catalogue";
import { defineCommerceTool } from "./services";
import { decodeWindow, windowInput } from "./window-input";

export const salesRead = defineCommerceTool({
  name: "sales_read",
  description:
    "Read the shop's sales of a time window, as staff see them on the Sales today card of the Today page: how many orders the shop took and what they took, in total and for each hour, at the counter and online. " +
    "An order counts at the time the buyer placed it, and a cancelled order is no sale: summary counts the cancelled orders apart. hours lists each hour with a sale by its start as a UTC instant. " +
    "Give start and end as ISO 8601 timestamps with an offset, such as the start of the shop's day and now. To compare a day with the same weekday of the week before, read each day with one call, up to the same time of day. " +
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
