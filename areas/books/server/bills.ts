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
  LedgerEntry,
  LedgerLineInput,
  LedgerOpenItem,
  LedgerOpenItemList,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_PAYABLES_ACCOUNT,
  BOOKS_SUPPLIER_PREFIX,
  BOOKS_TRANSFER_FEE_LIMIT,
  type BooksBillLot,
  type BooksBillLots,
  type BooksBillPayRequest,
  type BooksBillRequest,
  type BooksSupplier,
  type BooksSupplierList,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { BILL_NOT_OPEN, postManualEntry } from "./books";
import { purchaseLines } from "./invoice-state";
import {
  allOpenItems,
  bankLine,
  boundLedger,
  ensureSubAccount,
  fromLedger,
  OPEN_ITEM_LINES,
  personActor,
  subAccountCodeOf,
  TOO_LARGE,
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

/** What the shop owes: the open bills of one supplier, or of nobody by name. */
type OpenBills = Readonly<{
  amount: number;
  bills: number;
  /** The date of the oldest open bill. */
  oldestOn: string | null;
}>;

/** The suppliers of the shop, each with its bills that nobody paid yet. */
export async function readBillSupplierBalances(reach: KitchenReach): Promise<
  BooksResult<
    Readonly<{
      suppliers: readonly (BooksSupplierList["suppliers"][number] &
        Readonly<{ open: OpenBills }>)[];
      /** The open bills that belong to no supplier of the list. */
      others: OpenBills;
      total: OpenBills;
    }>
  >
> {
  const bound = await boundLedger(reach);
  if (!bound.ok) return bound;
  const [listed, open] = await Promise.all([
    listBillSuppliers(reach),
    allOpenItems(bound.value.ledger, bound.value.booksId, {
      accountCode: BOOKS_PAYABLES_ACCOUNT,
    }),
  ]);
  if (!listed.ok) return listed;
  if (!open.ok) return open;
  if (open.value.length >= OPEN_ITEM_LINES)
    return { ok: false, error: TOO_LARGE };
  const { suppliers } = listed.value;
  const known = new Set(suppliers.map(({ subAccountCode }) => subAccountCode));
  return {
    ok: true,
    value: {
      suppliers: suppliers.map((supplier) => ({
        ...supplier,
        open: openBillsOf(
          open.value.filter(
            (item) => item.subAccountCode === supplier.subAccountCode,
          ),
        ),
      })),
      others: openBillsOf(
        open.value.filter((item) => !known.has(item.subAccountCode ?? "")),
      ),
      total: openBillsOf(open.value),
    },
  };
}

/** A credit line of 買掛金 is a bill; a debit line is money paid ahead. */
function openBillsOf(items: readonly LedgerOpenItem[]): OpenBills {
  const bills = items.filter(({ side }) => side === "credit");
  return {
    amount: items.reduce(
      (sum, { side, openAmount }) =>
        side === "credit" ? sum + openAmount : sum - openAmount,
      0,
    ),
    bills: bills.length,
    oldestOn: bills.reduce<string | null>(
      (oldest, { bookDate }) =>
        oldest === null || bookDate < oldest ? bookDate : oldest,
      null,
    ),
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
  const source = { kind: "bill", id: input.requestKey };
  const lines = await purchaseLines(ledger, booksId, state, {
    bookDate: request.bookDate,
    counterparty: payable.value.counterparty,
    registrationNumber: payable.value.registrationNumber,
    hasPaper: true,
    source,
    lines: [
      ...request.lines.map((line) => ({ ...line, side: "debit" as const })),
      { ...payable.value.line, side: "credit", amount: total },
    ],
  });
  if (!lines.ok) return lines;
  const posted = fromLedger(
    await ledger.post(booksId, {
      bookDate: request.bookDate,
      source,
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
 * The supplier of a bill, from the sub-account of 買掛金 of its credit line
 * (`booksBillSubAccount`): the supplier whose sub-account code it is.
 */
export async function supplierOfBill(
  reach: KitchenReach,
  code: string,
): Promise<BooksResult<BooksSupplier>> {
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

/** The 現金 lines that a payment can come from; a bank is `bankLine`. */
const PAID_FROM = {
  drawer: { accountCode: "cash", subAccountCode: "drawer" },
  safe: { accountCode: "cash", subAccountCode: "safe" },
} as const;

/**
 * **Pay** (Plan 110 phase 3): pays open bills of one supplier in full, from
 * the drawer, the safe or a bank account, with a transfer fee from a bank.
 * One entry posts, keyed by the request, and its 買掛金 line clears each
 * bill, so the open amount of each goes to 0. A bill named twice is paid
 * once. A bill is open today (a later payment counts, so a back-dated second
 * payment is refused) and booked on or before the payment. A repeat of the
 * request answers its entry when it is the same payment (else
 * `source_conflict`) and adds a link that the first call could not. A bank
 * line of the payment on a statement later matches this entry (rule 1 of
 * `statement-match.ts`) and posts nothing.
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
  const named = [
    ...new Map(
      request.bills.map((bill) => [`${bill.entryId}:${bill.lineNo}`, bill]),
    ).values(),
  ];
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const [read, open, earlier] = await Promise.all([
    ledger.readBooks(booksId),
    allOpenItems(ledger, booksId, {
      accountCode: BOOKS_PAYABLES_ACCOUNT,
      subAccountCode: request.subAccountCode,
    }),
    ledger.listEntries(booksId, {
      sourceKind: "manual",
      sourceId: input.requestKey,
    }),
  ]);
  if (!read.ok) return fromLedger(read);
  if (!open.ok) return open;
  if (!earlier.ok) return fromLedger(earlier);
  if (read.value.state !== "set_up")
    return { ok: false, error: { code: "books_not_set_up", status: 409 } };
  const paidFrom = paidFromLine(read.value, request.paidFrom);
  if (paidFrom === null) return invalid;
  const payables = read.value.accounts.find(
    (each) => each.code === BOOKS_PAYABLES_ACCOUNT,
  );
  const name =
    payables?.subAccounts.find((sub) => sub.code === request.subAccountCode)
      ?.nameJa ?? request.subAccountCode;
  const payment = (paid: number) => ({
    bookDate: request.bookDate,
    memo: `${request.paidFrom.kind === "bank" ? "振込" : "支払"} ${name}`,
    lines: [
      ...billPaymentLines(request.subAccountCode, {
        paid,
        bills: named.length,
        fee: request.fee,
      }),
      { ...paidFrom, side: "credit" as const, amount: paid + request.fee },
    ],
  });
  // A repeat: the same payment, whose 買掛金 line has no open amount, is
  // done; one whose links are missing links again below.
  const first = earlier.value.entries[0];
  if (first !== undefined) {
    const paidLine = first.lines[0];
    if (paidLine === undefined || !samePayment(first, payment(paidLine.amount)))
      return { ok: false, error: { code: "source_conflict", status: 409 } };
    const linked = !open.value.some(
      (item) =>
        item.entryId === first.entryId && item.lineNo === paidLine.lineNo,
    );
    if (linked) return { ok: true, value: first };
  }
  // A payment of no bill pays nothing: only a repeat names none.
  if (named.length === 0) return { ok: false, error: BILL_NOT_OPEN };
  const paying: LedgerOpenItem[] = [];
  for (const bill of named) {
    const item = open.value.find(
      (each) =>
        each.entryId === bill.entryId &&
        each.lineNo === bill.lineNo &&
        each.side === "credit" &&
        each.bookDate <= request.bookDate,
    );
    if (item === undefined) return { ok: false, error: BILL_NOT_OPEN };
    paying.push(item);
  }
  const paid = paying.reduce((sum, bill) => sum + bill.openAmount, 0);
  return postManualEntry(scope, {
    userId: input.userId,
    requestKey: input.requestKey,
    request: {
      ...payment(paid),
      clears: paying.map((bill) => ({
        entryId: bill.entryId,
        lineNo: bill.lineNo,
        amount: bill.openAmount,
      })),
    },
  });
}

/** Whether a posted entry is the payment that a request would post. */
function samePayment(
  entry: LedgerEntry,
  payment: Readonly<{
    bookDate: string;
    memo: string;
    lines: readonly LedgerLineInput[];
  }>,
): boolean {
  return (
    entry.bookDate === payment.bookDate &&
    entry.memo === payment.memo &&
    entry.lines.length === payment.lines.length &&
    payment.lines.every((line, index) => {
      const posted = entry.lines[index]!;
      return (
        posted.accountCode === line.accountCode &&
        posted.subAccountCode === (line.subAccountCode ?? null) &&
        posted.side === line.side &&
        posted.amount === line.amount
      );
    })
  );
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
  if (paidFrom.kind === "bank")
    return bankLine(state.accounts, paidFrom.subAccountCode);
  const line = PAID_FROM[paidFrom.kind];
  const cash = state.accounts.find((each) => each.code === line.accountCode);
  return cash?.subAccounts.some((sub) => sub.code === line.subAccountCode)
    ? line
    : null;
}
