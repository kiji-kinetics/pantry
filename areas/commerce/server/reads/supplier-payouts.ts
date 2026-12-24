import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { READ_WINDOW, readWindow } from "@kiji-kinetics/operations/read-window";
import type { Env } from "@kiji-kinetics/kernel/env";
import { Type, type Static } from "typebox";
import { readSupplierDestinationRevision } from "../data/supplier-payable-store";
import { listSupplierPayoutAttempts } from "../data/supplier-payout-attempt";
import {
  listSupplierPayoutExceptions,
  readSupplierPayoutAuditEvents,
} from "../data/supplier-payout-event-inbox";
import {
  listSupplierPayoutsForSupplier,
  listSupplierPayoutsInWindow,
  listUnresolvedSupplierPayouts,
  readSupplierPayout,
  type SupplierPayoutRow,
} from "../data/supplier-payout-store";
import { mayReadSupplierPayouts } from "../payouts/supplier-payout-access";

const PAYOUTS = 50;
const EVENTS = 40;
const ATTEMPTS = 20;

/** The page shows the figures only to a person with a payout read grant. */
const NO_GRANT = {
  kind: "closed",
  capability: CAPABILITY_KEYS.commerceSupplierPayoutRead,
} as const;

const PAYOUT = {
  payoutId: RECORD_ID,
  supplierId: RECORD_ID,
  /** What the shop owes, which this payout pays. */
  payableId: RECORD_ID,
  /** The bank service that sends the money. */
  rail: oneOf(["gmo_aozora_private", "wise_enterprise_payouts"]),
  currency: CODE_WORD,
  amountMinor: Type.Integer(),
  feeCeilingMinor: Type.Integer(),
  state: CODE_WORD,
  approved: Type.Boolean(),
};

const EVENT = Type.Object({
  /** What the bank service reported. */
  reported: CODE_WORD,
  status: oneOf(["pending", "applied", "conflict"]),
  rail: PAYOUT.rail,
  amountMinor: Type.Integer(),
  currency: CODE_WORD,
  occurredAt: ISO_TIME,
  receivedAt: ISO_TIME,
});

/** The payouts to suppliers, as the Payouts page lists them. */
export const supplierPayoutsRead = defineRead({
  id: "supplier_payouts.read",
  title: { en: "Payouts to suppliers", ja: "仕入先への支払い" },
  description:
    "Read the payouts that the shop sends to its suppliers. With supplierId and window null, it lists the payouts whose outcome is not yet known, the oldest first. Give supplierId for the payouts of one supplier (supplier_read gives the ids), or window for the payouts that moved in a time window; not both. exceptions are reports of the bank service that match no payout and wait for a person. Amounts are in minor units of the currency.",
  words: {
    en: "did we pay the supplier, supplier payment, transfer to the mill, money we sent, unpaid supplier, stuck transfer, payout exceptions, bank transfer to a vendor",
    ja: "仕入先への支払い、業者に払いましたか、振込、送金、未払い、止まっている振込、仕入れ代金、取引先への入金",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    {
      supplierId: orNull(RECORD_ID),
      window: orNull(Type.Object(READ_WINDOW, { additionalProperties: false })),
    },
    { additionalProperties: false },
  ),
  subject: ({ supplierId }) => ({ type: "supplier_payouts", id: supplierId }),
  view: Type.Object({
    ...boundedList("payouts", Type.Object(PAYOUT), PAYOUTS),
    exceptions: Type.Object(boundedList("events", EVENT, EVENTS)),
  }),
  run: async (context: ReadContext<Env>, { supplierId, window }) => {
    if (supplierId !== null && window !== null)
      return {
        kind: "invalid",
        detail: "Give supplierId or window, not both",
      };
    const range = window === null ? null : readWindow(window, 32);
    if (range?.kind === "invalid") return range;
    if (!(await mayReadSupplierPayouts(readerOf(context)))) return NO_GRANT;
    const { database, organisationId } = context.scope;
    const [payouts, exceptions] = await Promise.all([
      range !== null
        ? listSupplierPayoutsInWindow(database, organisationId, {
            from: range.start,
            to: range.end,
          })
        : listed(
            supplierId === null
              ? listUnresolvedSupplierPayouts(database, organisationId)
              : listSupplierPayoutsForSupplier(
                  database,
                  organisationId,
                  supplierId,
                ),
          ),
      listSupplierPayoutExceptions(database, organisationId, 0),
    ]);
    return {
      kind: "found",
      view: {
        payouts: payouts.payouts.map(payoutOf),
        more: payouts.truncated,
        exceptions: {
          events: exceptions.events.map(eventOf),
          more: exceptions.nextCursor !== null,
        },
      },
    };
  },
});

/** One payout with the record that its page shows and exports. */
export const supplierPayoutRead = defineRead({
  id: "supplier_payout.read",
  title: { en: "One payout to a supplier", ja: "仕入先への支払いの詳細" },
  description:
    "Read one payout to a supplier: its state, the masked bank account that gets the money, each time that Pantry sent it to the bank service, and what the bank service reported. Give the payoutId of supplier_payouts_read, and after 0 for the first reports. If next is not null, call again with it as after.",
  words: {
    en: "what happened to the transfer, payout history, audit of a payout, when was the supplier paid, was the transfer returned, why did the payment fail, did the bank send our money to the supplier, did the mill get the money in the end",
    ja: "振込の状況、振込は届きましたか、業者への振込、支払いの履歴、いつ支払いましたか、振込が戻った、組戻し、支払いが失敗した理由、送金の記録",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    { payoutId: RECORD_ID, after: Type.Integer({ minimum: 0 }) },
    { additionalProperties: false },
  ),
  subject: ({ payoutId }) => ({ type: "supplier_payouts", id: payoutId }),
  view: Type.Object({
    payout: Type.Object(PAYOUT),
    /** Only the last characters of the account. */
    maskedDestination: orNull(writtenText("member", 120)),
    sent: Type.Object(
      boundedList(
        "attempts",
        Type.Object({ attemptId: RECORD_ID, dispatchedAt: ISO_TIME }),
        ATTEMPTS,
      ),
    ),
    ...boundedList("events", EVENT, 100),
    next: orNull(Type.Integer()),
  }),
  run: async (context: ReadContext<Env>, { payoutId, after }) => {
    if (!(await mayReadSupplierPayouts(readerOf(context)))) return NO_GRANT;
    const { database, organisationId } = context.scope;
    const payout = await readSupplierPayout(database, organisationId, payoutId);
    if (payout === undefined) return { kind: "missing" };
    const [destination, attempts, evidence] = await Promise.all([
      readSupplierDestinationRevision(
        database,
        organisationId,
        payout.destinationRevisionId,
      ),
      listSupplierPayoutAttempts(database, organisationId, payoutId),
      readSupplierPayoutAuditEvents(database, organisationId, payoutId, after),
    ]);
    return {
      kind: "found",
      view: {
        payout: payoutOf(payout),
        maskedDestination: destination?.maskedSummary ?? null,
        sent: {
          attempts: attempts.map(({ attemptId, dispatchedAt }) => ({
            attemptId,
            dispatchedAt: isoTime(dispatchedAt),
          })),
          more: false,
        },
        events: evidence.events.map(eventOf),
        more: evidence.nextCursor !== null,
        next: evidence.nextCursor,
      },
    };
  },
});

async function listed(rows: Promise<readonly SupplierPayoutRow[]>) {
  return { payouts: await rows, truncated: false };
}

function payoutOf(payout: SupplierPayoutRow) {
  return {
    payoutId: payout.payoutId,
    supplierId: payout.supplierId,
    payableId: payout.payableId,
    rail: payout.rail,
    currency: payout.currency,
    amountMinor: payout.recipientAmountMinor,
    feeCeilingMinor: payout.feeCeilingMinor,
    state: payout.stateKind,
    approved: payout.approvalDigest !== null,
  };
}

function eventOf(
  event: Awaited<
    ReturnType<typeof listSupplierPayoutExceptions>
  >["events"][number],
): Static<typeof EVENT> {
  return {
    reported: event.observation.kind,
    status: event.status,
    rail: event.rail,
    amountMinor: event.amountMinor,
    currency: event.currency,
    occurredAt: isoTime(event.occurredAt),
    receivedAt: isoTime(event.receivedAt),
  };
}
