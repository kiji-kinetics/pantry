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

export const LEDGER_FIXED_ENTRY_SOURCE = "fixed_entry";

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
  endMonth: Type.Optional(ledgerMonthSchema),
  documentIds: Type.Optional(Type.Array(documentIdSchema, { maxItems: 5 })),
  actor: ledgerActorSchema,
});
export type AddLedgerFixedEntry = Static<typeof addLedgerFixedEntrySchema>;
export const parseAddLedgerFixedEntry = recordParser(
  addLedgerFixedEntrySchema,
  "ledger.add_fixed_entry",
);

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

export function ledgerFixedEntrySource(fixedEntryId: string, month: string) {
  return { kind: LEDGER_FIXED_ENTRY_SOURCE, id: `${fixedEntryId}.${month}` };
}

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
