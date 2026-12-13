// The bills of the shop's suppliers (Plan 110 phase 3): a purchase paid
// later, on account (掛け). A bill posts one entry: a debit line for each
// account and tax rate, each with the invoice state of the supplier on the
// bill's date, and the credit of 買掛金 with the supplier's sub-account,
// name and T-number. A bill with a file is a row of Add a receipt that a
// person confirms; a bill with no file (the paper is the original) posts at
// once. Confirming a bill can also write the invoice cost of the supplier's
// lots in Kitchen, so a person enters a bill one time. The suppliers and the
// lots are Kitchen's records: the Worker wires their reads and the write to
// the ports of this file, so Books imports no Kitchen file.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import type {
  LedgerBooksState,
  LedgerDraft,
  LedgerEntry,
  LedgerLineInput,
  LedgerOpenItem,
  LedgerOpenItemList,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_PAYABLES_ACCOUNT,
  BOOKS_SUPPLIER_PREFIX,
  BOOKS_TRANSFER_FEE_LIMIT,
  booksBillSubAccount,
  type BooksBillLot,
  type BooksBillLots,
  type BooksBillPayRequest,
  type BooksBillRequest,
  type BooksSupplier,
  type BooksSupplierList,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { postManualEntry } from "./books";
import {
  withPurchaseInvoiceStates,
  withTransitionLimit,
} from "./invoice-state";
import {
  boundLedger,
  ensureSubAccount,
  fromLedger,
  personActor,
  subAccountCodeOf,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";

type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;

/** The bindings and the Organisation that the ports of Kitchen read. */
type KitchenReach = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

/**
 * The suppliers of the Supplier Directory, with their T-numbers. A shop with
 * no purchasing has none.
 */
type BooksSuppliersPort = Readonly<{
  list: (
    input: KitchenReach,
  ) => Promise<Result<readonly BooksSupplier[], "commerce_unavailable">>;
  read: (
    input: KitchenReach & Readonly<{ supplierId: string }>,
  ) => Promise<
    Result<BooksSupplier, "commerce_unavailable" | "supplier_not_found">
  >;
}>;

export const booksSuppliers = definePort<BooksSuppliersPort>("books_suppliers");

/**
 * The lots that a bill can pay for: the lots of the supplier's items with no
 * invoice cost; and the write of their invoice cost from a bill. A repeat of
 * the same write saves nothing new.
 */
export type BooksBillLotsPort = Readonly<{
  openLots: (
    input: KitchenReach,
  ) => Promise<
    Result<
      readonly (BooksBillLot & Readonly<{ supplierId: string }>)[],
      "commerce_unavailable"
    >
  >;
  writeCosts: (
    input: KitchenReach &
      Readonly<{
        userId: string;
        supplierId: string;
        currency: string;
        /** The entry of the bill, which the lot cost names. */
        invoiceReference: string;
        lots: BooksBillLots;
      }>,
  ) => Promise<
    Result<true, "commerce_unavailable" | "lot_not_open" | "lot_cost_changed">
  >;
}>;

export const booksBillLots = definePort<BooksBillLotsPort>("books_bill_lots");

/** The sub-account of a supplier under 買掛金: one for each supplier, for good. */
function supplierSubAccountCode(supplierId: string): string {
  return subAccountCodeOf(BOOKS_SUPPLIER_PREFIX, supplierId);
}

/** The suppliers of the shop, each with its lots that a bill can pay for. */
export async function listBillSuppliers(
  reach: KitchenReach,
): Promise<BooksResult<BooksSupplierList>> {
  const [suppliers, lots] = await Promise.all([
    booksSuppliers.use().list(reach),
    booksBillLots.use().openLots(reach),
  ]);
  if (!suppliers.ok || !lots.ok)
    return { ok: false, error: { code: "commerce_unavailable", status: 503 } };
  return {
    ok: true,
    value: {
      suppliers: suppliers.value.map((supplier) => ({
        ...supplier,
        subAccountCode: supplierSubAccountCode(supplier.supplierId),
        lots: lots.value
          .filter((lot) => lot.supplierId === supplier.supplierId)
          .map(({ supplierId: _supplier, ...lot }) => lot),
      })),
    },
  };
}

/** The supplier of an id, or `books_supplier_not_found`. */
export async function readBillSupplier(
  reach: KitchenReach,
  supplierId: string,
): Promise<BooksResult<BooksSupplier>> {
  const read = await booksSuppliers.use().read({ ...reach, supplierId });
  if (read.ok) return read;
  return {
    ok: false,
    error:
      read.error === "supplier_not_found"
        ? { code: "books_supplier_not_found", status: 404 }
        : { code: "commerce_unavailable", status: 503 },
  };
}

/**
 * The credit line of a bill on account: 買掛金 with the supplier's
 * sub-account, which the first bill adds, and the supplier's name and
 * T-number for the entry.
 */
export async function supplierPayable(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  supplier: BooksSupplier,
): Promise<
  BooksResult<
    Readonly<{
      line: Readonly<{ accountCode: string; subAccountCode: string }>;
      counterparty: string;
      registrationNumber: string | null;
    }>
  >
> {
  const payables = state.accounts.find(
    (each) => each.code === BOOKS_PAYABLES_ACCOUNT,
  );
  if (payables === undefined)
    return { ok: false, error: { code: "books_account_missing", status: 409 } };
  const code = supplierSubAccountCode(supplier.supplierId);
  const name = supplier.displayName.trim().slice(0, 80) || supplier.supplierId;
  const added = await ensureSubAccount(ledger, booksId, payables, {
    code,
    nameJa: name,
    nameEn: name,
    role: "supplier",
  });
  if (!added.ok) return added;
  return {
    ok: true,
    value: {
      line: { accountCode: payables.code, subAccountCode: code },
      counterparty: supplier.displayName.slice(0, 120),
      registrationNumber: supplier.invoiceRegistrationNumber,
    },
  };
}

/**
/**
 * The lines of a bill with the invoice state of each purchase line on the
 * bill's date (`withPurchaseInvoiceStates`, with its paper), up to the yearly
 * limit of 経過措置 for the supplier (`withTransitionLimit`). A line that
 * already names a state keeps it.
 */
export async function billLinesWithInvoiceStates(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  bill: Readonly<{
    bookDate: string;
    counterparty: string | null;
    registrationNumber: string | null;
    lines: readonly LedgerLineInput[];
  }>,
): Promise<BooksResult<LedgerLineInput[]>> {
  return withTransitionLimit(ledger, booksId, state, {
    bookDate: bill.bookDate,
    counterparty: bill.counterparty,
    lines: withPurchaseInvoiceStates(state, {
      bookDate: bill.bookDate,
      registrationNumber: bill.registrationNumber,
      hasPaper: true,
      lines: bill.lines,
    }),
  });
}

/**
 * A bill with no file: it posts at once, keyed by the request, so a second
 * send posts nothing. Then it writes the cost of the lots that it names.
 */
export async function postBill(
  scope: BooksScope,
  input: Readonly<{
    reach: KitchenReach;
    userId: string;
    requestKey: string;
    request: BooksBillRequest;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const read = await ledger.readBooks(booksId);
  if (!read.ok) return fromLedger(read);
  if (read.value.state !== "set_up")
    return { ok: false, error: { code: "books_not_set_up", status: 409 } };
  const state = read.value;
  const { request } = input;
  const supplier = await readBillSupplier(input.reach, request.supplierId);
  if (!supplier.ok) return supplier;
  const payable = await supplierPayable(ledger, booksId, state, supplier.value);
  if (!payable.ok) return payable;
  const total = request.lines.reduce((sum, line) => sum + line.amount, 0);
  const lines = await billLinesWithInvoiceStates(ledger, booksId, state, {
    bookDate: request.bookDate,
    counterparty: payable.value.counterparty,
    registrationNumber: payable.value.registrationNumber,
    lines: [
      ...request.lines.map((line) => ({ ...line, side: "debit" as const })),
      { ...payable.value.line, side: "credit", amount: total },
    ],
  });
  if (!lines.ok) return lines;
  const posted = fromLedger(
    await ledger.post(booksId, {
      bookDate: request.bookDate,
      source: { kind: "bill", id: input.requestKey },
      memo: request.memo || payable.value.counterparty,
      counterparty: payable.value.counterparty,
      ...(payable.value.registrationNumber === null
        ? {}
        : { registrationNumber: payable.value.registrationNumber }),
      actor: personActor(input.userId),
      lines: lines.value,
    }),
  );
  if (!posted.ok || request.lots === undefined) return posted;
  const written = await writeBillLots(input.reach, {
    userId: input.userId,
    supplierId: request.supplierId,
    currency: state.books.currency,
    entryId: posted.value.entryId,
    lots: request.lots,
  });
  return written.ok ? posted : written;
}

/**
 * Writes the invoice cost of the lots that a posted bill names. A failure
 * leaves the entry posted; a repeat of the same request posts nothing new
 * and writes the lots again, so it finishes them.
 */
export async function writeBillLots(
  reach: KitchenReach,
  input: Readonly<{
    userId: string;
    supplierId: string;
    currency: string;
    entryId: string;
    lots: BooksBillLots;
  }>,
): Promise<BooksResult<true>> {
  const written = await booksBillLots.use().writeCosts({
    ...reach,
    userId: input.userId,
    supplierId: input.supplierId,
    currency: input.currency,
    invoiceReference: input.entryId,
    lots: input.lots,
  });
  if (written.ok) return written;
  return {
    ok: false,
    error:
      written.error === "commerce_unavailable"
        ? { code: "commerce_unavailable", status: 503 }
        : { code: `books_${written.error}`, status: 409 },
  };
}

/**
 * The supplier of a bill row, from the sub-account of its credit line: the
 * supplier whose sub-account code it is.
 */
export async function supplierOfBill(
  reach: KitchenReach,
  draft: LedgerDraft,
): Promise<BooksResult<BooksSupplier>> {
  const code = booksBillSubAccount(draft.lines);
  const listed = await booksSuppliers.use().list(reach);
  if (!listed.ok)
    return { ok: false, error: { code: "commerce_unavailable", status: 503 } };
  const supplier = listed.value.find(
    (each) => supplierSubAccountCode(each.supplierId) === code,
  );
  return supplier === undefined
    ? { ok: false, error: { code: "books_supplier_not_found", status: 404 } }
    : { ok: true, value: supplier };
}

/**
 * The lines of an account with an open amount at a date (the open items):
 * by default 買掛金, the bills not paid yet, by supplier.
 */
export async function readOpenItems(
  scope: BooksScope,
  query: Readonly<{
    accountCode?: string;
    subAccountCode?: string;
    date?: string;
  }>,
): Promise<BooksResult<LedgerOpenItemList>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.listOpenItems(bound.value.booksId, {
      accountCode: query.accountCode ?? BOOKS_PAYABLES_ACCOUNT,
      ...(query.subAccountCode === undefined
        ? {}
        : { subAccountCode: query.subAccountCode }),
      ...(query.date === undefined ? {} : { date: query.date }),
    }),
  );
}

/**
 * The debit lines of a payment of a supplier's bills: 買掛金 of the supplier
 * for the bills that it pays, and the transfer fee (振込手数料) when it has
 * one. The 買掛金 line is the first line, which clears each bill.
 */
export function billPaymentLines(
  subAccountCode: string,
  payment: Readonly<{ paid: number; bills: number; fee: number }>,
): LedgerLineInput[] {
  return [
    {
      accountCode: BOOKS_PAYABLES_ACCOUNT,
      subAccountCode,
      side: "debit",
      amount: payment.paid,
      memo: `買掛金の支払 ${payment.bills}件`,
    },
    ...(payment.fee === 0
      ? []
      : [
          {
            accountCode: "fees",
            side: "debit" as const,
            amount: payment.fee,
            memo: "振込手数料",
          },
        ]),
  ];
}

/** The 現金 and 普通預金 lines that a payment can come from. */
const PAID_FROM = {
  drawer: { accountCode: "cash", subAccountCode: "drawer" },
  safe: { accountCode: "cash", subAccountCode: "safe" },
} as const;

/**
 * **Pay** (Plan 110 phase 3): pays open bills of one supplier in full, from
 * the drawer, the safe or a bank account, with a transfer fee from a bank.
 * One entry posts, keyed by the request, and its 買掛金 line clears each
 * bill, so the open amount of each goes to 0. A bank line of the payment on
 * a statement later matches this entry (rule 1 of `statement-match.ts`)
 * and posts nothing.
 */
export async function payBills(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    requestKey: string;
    request: BooksBillPayRequest;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const { request } = input;
  const invalid = {
    ok: false as const,
    error: { code: "books_request_invalid", status: 422 },
  };
  if (
    request.fee > BOOKS_TRANSFER_FEE_LIMIT ||
    (request.fee > 0 && request.paidFrom.kind !== "bank")
  )
    return invalid;
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  // A repeat of the request answers its entry: the bills are paid by now.
  const earlier = await ledger.listEntries(booksId, {
    sourceKind: "manual",
    sourceId: input.requestKey,
  });
  if (!earlier.ok) return fromLedger(earlier);
  const first = earlier.value.entries[0];
  if (first !== undefined) return { ok: true, value: first };
  const [read, open] = await Promise.all([
    ledger.readBooks(booksId),
    ledger.listOpenItems(booksId, {
      accountCode: BOOKS_PAYABLES_ACCOUNT,
      subAccountCode: request.subAccountCode,
      date: request.bookDate,
    }),
  ]);
  if (!read.ok) return fromLedger(read);
  if (!open.ok) return fromLedger(open);
  if (read.value.state !== "set_up")
    return { ok: false, error: { code: "books_not_set_up", status: 409 } };
  const paying: LedgerOpenItem[] = [];
  for (const bill of request.bills) {
    const item = open.value.items.find(
      (each) =>
        each.entryId === bill.entryId &&
        each.lineNo === bill.lineNo &&
        each.side === "credit" &&
        each.subAccountCode === request.subAccountCode,
    );
    if (item === undefined)
      return { ok: false, error: { code: "books_bill_not_open", status: 409 } };
    paying.push(item);
  }
  const paidFrom = paidFromLine(read.value, request.paidFrom);
  if (paidFrom === null) return invalid;
  const paid = paying.reduce((sum, bill) => sum + bill.openAmount, 0);
  const payables = read.value.accounts.find(
    (each) => each.code === BOOKS_PAYABLES_ACCOUNT,
  );
  const name =
    payables?.subAccounts.find((sub) => sub.code === request.subAccountCode)
      ?.nameJa ?? request.subAccountCode;
  return postManualEntry(scope, {
    userId: input.userId,
    requestKey: input.requestKey,
    request: {
      bookDate: request.bookDate,
      memo: `${request.paidFrom.kind === "bank" ? "振込" : "支払"} ${name}`,
      lines: [
        ...billPaymentLines(request.subAccountCode, {
          paid,
          bills: paying.length,
          fee: request.fee,
        }),
        { ...paidFrom, side: "credit", amount: paid + request.fee },
      ],
      clears: paying.map((bill) => ({
        entryId: bill.entryId,
        lineNo: bill.lineNo,
        amount: bill.openAmount,
      })),
    },
  });
}

/**
 * The line that the money of a payment leaves: 現金 (レジ), 現金 (金庫), or
 * 普通預金 of the named bank account, else of the shop's one bank account.
 * Null when the books have no such account.
 */
function paidFromLine(
  state: SetUpState,
  paidFrom: BooksBillPayRequest["paidFrom"],
): Readonly<{ accountCode: string; subAccountCode?: string }> | null {
  if (paidFrom.kind !== "bank") {
    const line = PAID_FROM[paidFrom.kind];
    const cash = state.accounts.find((each) => each.code === line.accountCode);
    return cash?.subAccounts.some((sub) => sub.code === line.subAccountCode)
      ? line
      : null;
  }
  const deposits = state.accounts.find(
    (each) => each.code === "ordinary_deposits",
  );
  if (deposits === undefined) return null;
  const banks = deposits.subAccounts.filter(
    (sub) => sub.role === "bank_account",
  );
  const bank =
    paidFrom.subAccountCode === undefined
      ? banks.length <= 1
        ? banks[0]
        : undefined
      : banks.find((sub) => sub.code === paidFrom.subAccountCode);
  if (paidFrom.subAccountCode !== undefined && bank === undefined) return null;
  if (bank === undefined && banks.length > 1) return null;
  return bank === undefined
    ? { accountCode: deposits.code }
    : { accountCode: deposits.code, subAccountCode: bank.code };
}
