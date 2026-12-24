import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_DAY,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { dayInput } from "@kiji-kinetics/operations/read-window";
import { Type } from "typebox";
import { bankPayoutTotals, bankPayoutWindow } from "../bank-payouts-read";

const PAYOUTS = 200;

const AMOUNT = Type.Object({
  currency: CODE_WORD,
  amountMinor: Type.Integer(),
});
const TOTALS = Type.Array(AMOUNT, { maxItems: 10 });

/** The money that Square sends to the bank, as the Payouts page lists it. */
export const bankPayoutsRead = defineRead({
  id: "bank_payouts.read",
  title: { en: "Payouts to the shop's bank", ja: "銀行への入金" },
  description:
    "Read the money that Square sends to the shop's bank, as staff see it on the Payouts page and on the Money card of the Today page: each payout with its provider, its amount, its status (on_its_way, arrived, failed, cancelled), the calendar day that it arrives at the bank and the first and last sale that it pays out. " +
    "summary adds the payouts that are on their way and the payouts that arrived, one total for each currency. sources says how the read went for each connected provider: a state other than read means that the payouts of that provider are missing, so say so. " +
    "Give start and end as calendar days, YYYY-MM-DD: the read lists the payouts that arrive from start up to the day before end. The window is at most 32 days, and the read lists at most 200 payouts: more says that there are more. It reads the providers at the call. It names no bank account and no buyer, and it moves no money.",
  words: {
    en: "when does the money arrive, Square payout, bank deposit, money on its way, card sales paid out, transfer to our bank account, did Square pay us, settlement, missing deposit",
    ja: "入金はいつですか、スクエアの入金、銀行振込、振込予定、カード売上の入金、口座に入るお金、入金額、精算、まだ入金されていない",
  },
  role: "operator",
  readers: "every_member",
  outsideApps: "may_read",
  input: Type.Object(
    {
      start: dayInput("The first arrival day, inclusive, as YYYY-MM-DD."),
      end: dayInput("The day after the last arrival day, as YYYY-MM-DD."),
    },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "bank_payouts", id: null }),
  view: Type.Object({
    sources: Type.Array(
      Type.Object({ provider: oneOf(["square"]), state: CODE_WORD }),
      { maxItems: 10 },
    ),
    summary: Type.Object({
      onItsWay: TOTALS,
      arrived: TOTALS,
      more: Type.Boolean(),
    }),
    ...boundedList(
      "payouts",
      Type.Object({
        payoutId: RECORD_ID,
        provider: oneOf(["square"]),
        /** Below zero when the provider takes money back. */
        amount: AMOUNT,
        status: oneOf(["on_its_way", "arrived", "failed", "cancelled"]),
        arrivalDate: ISO_DAY,
        sentAt: ISO_TIME,
        sales: orNull(Type.Object({ from: ISO_TIME, to: ISO_TIME })),
      }),
      PAYOUTS,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const days = bankPayoutWindow(input.start, input.end);
    if (days === null)
      return {
        kind: "invalid",
        detail:
          "start and end must be calendar days, with the start first and a window of at most 32 days",
      };
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const read = await merchant.value.client.readBankPayouts(
      merchant.value.merchantId,
      days,
    );
    if (!read.ok) return { kind: "unavailable" };
    const { sources, truncated, payouts } = read.value;
    return {
      kind: "found",
      view: {
        sources: sources.map(({ provider, state }) => ({ provider, state })),
        summary: {
          onItsWay: bankPayoutTotals(payouts, "on_its_way"),
          arrived: bankPayoutTotals(payouts, "arrived"),
          more: false,
        },
        payouts: payouts.map((payout) => ({
          payoutId: payout.payoutId,
          provider: payout.provider,
          amount: {
            currency: payout.amount.currency,
            amountMinor: payout.amount.amountMinor,
          },
          status: payout.status,
          arrivalDate: payout.arrivalDate,
          sentAt: isoTime(Date.parse(payout.sentAt)),
          sales:
            payout.sales === null
              ? null
              : {
                  from: isoTime(Date.parse(payout.sales.from)),
                  to: isoTime(Date.parse(payout.sales.to)),
                },
        })),
        more: truncated,
      },
    };
  },
});
