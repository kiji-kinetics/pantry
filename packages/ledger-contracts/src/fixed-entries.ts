// The fixed entries of the books (Plan 110 phase 6; migration step 7). A
// fixed entry is a contract that posts the same entry each month: rent,
// insurance, a subscription, or a loan whose repayment schedule splits each
// payment into its principal and its interest. The engine knows no contract:
// a fixed entry names its accounts, its amount and its days, and the post of
// a month posts one entry for each fixed entry of that month, with the
// source `fixed_entry` and `<fixed entry id>.<month>`, so a second post of
// the month writes nothing.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

import { ledgerIsDate, ledgerLastDay } from "./local-date.ts";
import {
  JP_INVOICE_STATES,
  ledgerInvoiceStateCounts,
  ledgerPurchaseInvoiceState,
} from "./packs/jp-invoice-states.ts";
import type { LedgerLineInput } from "./requests.ts";
import {
  ledgerActorSchema,
  ledgerCodeSchema,
  ledgerCounterpartySchema,
  ledgerEntrySchema,
  ledgerFixedEntrySchema,
  ledgerMonthSchema,
  ledgerRegistrationNumberSchema,
  ledgerScheduleRowSchema,
  type LedgerScheduleRow,
} from "./records.ts";

/** The source kind of each entry that a fixed entry posts. */
export const LEDGER_FIXED_ENTRY_SOURCE = "fixed_entry";

/** A loan's schedule has at most this many rows: 40 years of months. */
const LEDGER_SCHEDULE_ROW_LIMIT = 480;

const memoSchema = textLimit(Type.String({ minLength: 1, maxLength: 200 }));
const requestKeySchema = textLimit(
  Type.String({
    minLength: 8,
    maxLength: 128,
    pattern: "^[A-Za-z0-9_.:-]+$",
  }),
);
export type LedgerFixedEntry = Static<typeof ledgerFixedEntrySchema>;
export type { LedgerScheduleRow };

const documentIdSchema = textLimit(
  Type.String({ minLength: 1, maxLength: 64 }),
);

export const parseLedgerFixedEntry = recordParser(
  ledgerFixedEntrySchema,
  "ledger.fixed_entry",
);

const ledgerFixedEntryListSchema = StrictObject({
  fixedEntries: Type.Array(ledgerFixedEntrySchema),
});
export type LedgerFixedEntryList = Static<typeof ledgerFixedEntryListSchema>;
export const parseLedgerFixedEntryList = recordParser(
  ledgerFixedEntryListSchema,
  "ledger.fixed_entries",
);

/**
 * A new fixed entry. It has an amount, or a schedule with the account of its
 * interest, not both. The key makes a repeat answer the first fixed entry;
 * a different request under the key is refused.
 */
const addLedgerFixedEntrySchema = StrictObject({
  requestKey: requestKeySchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: Type.Optional(ledgerRegistrationNumberSchema),
  debit: StrictObject({
    accountCode: ledgerCodeSchema,
    subAccountCode: Type.Optional(ledgerCodeSchema),
    taxCategory: Type.Optional(ledgerCodeSchema),
    invoiceState: Type.Optional(ledgerCodeSchema),
  }),
  credit: StrictObject({
    accountCode: ledgerCodeSchema,
    subAccountCode: Type.Optional(ledgerCodeSchema),
  }),
  amount: Type.Optional(PositiveInteger),
  interest: Type.Optional(
    StrictObject({
      accountCode: ledgerCodeSchema,
      subAccountCode: Type.Optional(ledgerCodeSchema),
    }),
  ),
  schedule: Type.Optional(
    Type.Array(ledgerScheduleRowSchema, {
      minItems: 1,
      maxItems: LEDGER_SCHEDULE_ROW_LIMIT,
    }),
  ),
  dayOfMonth: Type.Integer({ minimum: 1, maximum: 31 }),
  firstMonth: ledgerMonthSchema,
  /** The last month that posts; none for a contract with no end. */
  endMonth: Type.Optional(ledgerMonthSchema),
  documentIds: Type.Optional(Type.Array(documentIdSchema, { maxItems: 5 })),
  actor: ledgerActorSchema,
});
export type AddLedgerFixedEntry = Static<typeof addLedgerFixedEntrySchema>;
export const parseAddLedgerFixedEntry = recordParser(
  addLedgerFixedEntrySchema,
  "ledger.add_fixed_entry",
);

/** The end of a fixed entry: it posts nothing from `fromMonth` on. */
const endLedgerFixedEntrySchema = StrictObject({
  fromMonth: ledgerMonthSchema,
  actor: ledgerActorSchema,
});
export type EndLedgerFixedEntry = Static<typeof endLedgerFixedEntrySchema>;
export const parseEndLedgerFixedEntry = recordParser(
  endLedgerFixedEntrySchema,
  "ledger.end_fixed_entry",
);

const postLedgerFixedEntriesSchema = StrictObject({
  actor: ledgerActorSchema,
});
export type PostLedgerFixedEntries = Static<
  typeof postLedgerFixedEntriesSchema
>;
export const parsePostLedgerFixedEntries = recordParser(
  postLedgerFixedEntriesSchema,
  "ledger.post_fixed_entries",
);

/**
 * The post of a month: the entry of each fixed entry of the month, new or
 * posted before, and the count of the new ones (0 for a repeat).
 */
const ledgerFixedEntryPostSchema = StrictObject({
  month: ledgerMonthSchema,
  entries: Type.Array(
    StrictObject({ fixedEntryId: Type.String(), entry: ledgerEntrySchema }),
  ),
  posted: NonNegativeInteger,
});
export type LedgerFixedEntryPost = Static<typeof ledgerFixedEntryPostSchema>;
export const parseLedgerFixedEntryPost = recordParser(
  ledgerFixedEntryPostSchema,
  "ledger.fixed_entry_post",
);

/**
 * The fault of a repayment schedule, or undefined. The rows come in the
 * order of their dates, one in each month, and each payment pays something.
 * The principal of the rows after the first sums to the drop of the
 * balance, row by row: each balance is the one before it less the row's
 * principal. The engine and an app that reads a bank's CSV share this rule.
 */
export function ledgerScheduleFault(
  rows: readonly LedgerScheduleRow[],
): string | undefined {
  for (const [index, row] of rows.entries()) {
    const at = `Row ${index + 1}`;
    if (!ledgerIsDate(row.date)) return `${at}: ${row.date} is not a date`;
    if (row.principal + row.interest === 0) return `${at} pays nothing`;
    const before = rows[index - 1];
    if (before === undefined) continue;
    if (row.date.slice(0, 7) <= before.date.slice(0, 7))
      return `${at} is not in a month after row ${index}`;
    const drop = rows[0]!.balance - row.balance;
    const paid = rows
      .slice(1, index + 1)
      .reduce((sum, each) => sum + each.principal, 0);
    if (paid !== drop)
      return `${at}: the principal sums to ${paid}, but the balance dropped by ${drop}`;
  }
  return undefined;
}

/** The source of the entry of a fixed entry in a month. */
export function ledgerFixedEntrySource(fixedEntryId: string, month: string) {
  return { kind: LEDGER_FIXED_ENTRY_SOURCE, id: `${fixedEntryId}.${month}` };
}

/**
 * The date and the lines of the entry of a fixed entry in a month, or
 * undefined when it posts nothing in that month: before its first month,
 * after its end month, or in a month with no row of its schedule. A loan's
 * payment is the principal on the loan account and the interest on the
 * interest account, against the account that pays both. The engine posts
 * this entry, and an app shows it before the month close posts it.
 */
export function ledgerFixedEntryPlan(
  fixed: LedgerFixedEntry,
  month: string,
):
  | Readonly<{ bookDate: string; lines: readonly LedgerLineInput[] }>
  | undefined {
  if (month < fixed.firstMonth) return undefined;
  if (fixed.endMonth !== null && month > fixed.endMonth) return undefined;
  if (fixed.amount !== null) {
    const lastDay = ledgerLastDay(month);
    const day = Math.min(fixed.dayOfMonth, Number(lastDay.slice(8)));
    const bookDate = `${month}-${String(day).padStart(2, "0")}`;
    return {
      bookDate,
      lines: ledgerFixedEntryLines(stateOn(fixed, bookDate, fixed.amount), {
        principal: fixed.amount,
        interest: 0,
      }),
    };
  }
  const row = fixed.schedule.find((each) => each.date.slice(0, 7) === month);
  return row === undefined
    ? undefined
    : {
        bookDate: row.date,
        lines: ledgerFixedEntryLines(
          stateOn(fixed, row.date, row.principal),
          row,
        ),
      };
}

/**
 * The fixed entry with the invoice state of its debit on a date. The add
 * gives the state of the first month. A state whose last step of credit
 * ends before the date, such as 少額特例 after 30 September 2029, gives way
 * to the state of that date by the same rule as a purchase.
 */
function stateOn(
  fixed: LedgerFixedEntry,
  date: string,
  total: number,
): LedgerFixedEntry {
  const stored = fixed.debit.invoiceState;
  if (
    stored === null ||
    !JP_INVOICE_STATES.some((state) => state.code === stored) ||
    ledgerInvoiceStateCounts(JP_INVOICE_STATES, stored, date)
  )
    return fixed;
  const registrationNumber = fixed.registrationNumber;
  return {
    ...fixed,
    debit: {
      ...fixed.debit,
      invoiceState: ledgerPurchaseInvoiceState(JP_INVOICE_STATES, {
        bookDate: date,
        total,
        registrationNumber,
        hasPaper: fixed.documentIds.length > 0 || registrationNumber !== null,
      }),
    },
  };
}

/**
 * The lines of one payment: the debit (the expense, or the principal of a
 * loan), the interest when there is some, and the credit of the total. The
 * add checks the accounts with the lines of a payment of 1 and 1.
 */
export function ledgerFixedEntryLines(
  fixed: Pick<LedgerFixedEntry, "debit" | "credit" | "interest">,
  payment: Pick<LedgerScheduleRow, "principal" | "interest">,
): LedgerLineInput[] {
  const sub = (code: string | null) =>
    code === null ? {} : { subAccountCode: code };
  const lines: LedgerLineInput[] = [];
  if (payment.principal > 0)
    lines.push({
      accountCode: fixed.debit.accountCode,
      ...sub(fixed.debit.subAccountCode),
      side: "debit",
      amount: payment.principal,
      ...(fixed.debit.taxCategory === null
        ? {}
        : { taxCategory: fixed.debit.taxCategory }),
      ...(fixed.debit.invoiceState === null
        ? {}
        : { invoiceState: fixed.debit.invoiceState }),
    });
  if (payment.interest > 0 && fixed.interest !== null)
    lines.push({
      accountCode: fixed.interest.accountCode,
      ...sub(fixed.interest.subAccountCode),
      side: "debit",
      amount: payment.interest,
    });
  lines.push({
    accountCode: fixed.credit.accountCode,
    ...sub(fixed.credit.subAccountCode),
    side: "credit",
    amount: payment.principal + payment.interest,
  });
  return lines;
}
