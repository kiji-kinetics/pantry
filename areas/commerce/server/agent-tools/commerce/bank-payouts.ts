import { Type } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { bankPayoutWindow } from "../../bank-payouts-read";
import { defineCommerceTool } from "./services";

const DAY = "^\\d{4}-\\d{2}-\\d{2}$";

export const bankPayoutsRead = defineCommerceTool({
  name: "bank_payouts_read",
  description:
    "Read the money that Stripe and Square send to the shop's bank, as staff see it on the Payouts page and on the Money card of the Today page: each payout with its provider, its amount, its status (on_its_way, arrived, failed, cancelled), the calendar day that it arrives at the bank and the first and last sale that it pays out. " +
    "summary adds the payouts that are on their way and the payouts that arrived, one total for each currency. sources says how the read went for each connected provider: a state other than read means that the payouts of that provider are missing, so say so. " +
    "Give start and end as calendar days, YYYY-MM-DD: the read lists the payouts that arrive from start up to the day before end. The window is at most 32 days, and the read lists at most 200 payouts: truncated says when there are more. " +
    "It reads the providers at the call. It names no bank account and no buyer, and it moves no money.",
  input: Type.Object(
    {
      start: Type.String({
        pattern: DAY,
        description: "The first arrival day, inclusive, as YYYY-MM-DD.",
      }),
      end: Type.String({
        pattern: DAY,
        description: "The day after the last arrival day, as YYYY-MM-DD.",
      }),
    },
    { additionalProperties: false },
  ),
  decode: (input) => {
    const window = bankPayoutWindow(input.start, input.end);
    if (window === null) {
      throw new ProposalArgumentError(
        "bank_payouts_read needs a start and an end as calendar days, YYYY-MM-DD, with the start first and a window of at most 32 days. Nothing was read. Ask the person for the period if you do not know it.",
      );
    }
    return window;
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "bank payouts read is unavailable",
  handler: ({ readBankPayouts }) =>
    readBankPayouts === undefined
      ? undefined
      : (request) => readBankPayouts(request),
});
