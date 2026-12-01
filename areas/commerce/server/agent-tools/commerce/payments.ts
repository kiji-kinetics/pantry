import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { defineCommerceTool } from "./services";
import { decodeWindow, windowInput } from "./window-input";

export const paymentsRead = defineCommerceTool({
  name: "payments_read",
  description:
    "Read the shop's card payments of a time window, as staff see them on the Payments page: each payment that the provider answered, paid or declined, with its amount, channel, lines, the provider's reason for a decline and the pickup code of the order that a paid payment placed. " +
    "A try that follows a declined payment names it in follows, so the steps of one buyer's tries form one run. summary counts the runs: paid on the first try, paid after a decline, and not recovered. " +
    "Give start and end as ISO 8601 timestamps with an offset, such as the start and end of the shop's day. The window is at most 32 days, and the read lists at most 500 runs: truncated says when there are more. " +
    "waiting lists the konbini vouchers and bank transfers that wait for the buyer's money now, each with its method and payBy, the provider's deadline. Each step names its method (card, konbini, paypay, …) when an online checkout took it. " +
    "It lists no refund. It names no buyer.",
  input: windowInput,
  decode: (input) => decodeWindow("payments_read", input),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "payments read is unavailable",
  handler: ({ readPayments }) =>
    readPayments === undefined ? undefined : (request) => readPayments(request),
});
