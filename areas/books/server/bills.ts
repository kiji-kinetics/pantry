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
  LedgerOpenItemList,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_PAYABLES_ACCOUNT,
  BOOKS_SUPPLIER_PREFIX,
  booksBillSubAccount,
  type BooksBillLot,
  type BooksBillLots,
  type BooksBillRequest,
  type BooksSupplier,
  type BooksSupplierList,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { purchaseInvoiceState } from "./invoice-state";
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
 * The lines of a bill with the invoice state of each purchase line on the
 * bill's date: 適格 with the supplier's T-number, else 少額特例 under
 * ¥10,000 with tax for the whole bill, else 経過措置 by the date. A line
 * that already names a state keeps it.
 */
export function withBillInvoiceStates(
  state: SetUpState,
  bill: Readonly<{
    bookDate: string;
    registrationNumber: string | null;
    lines: readonly LedgerLineInput[];
  }>,
): LedgerLineInput[] {
  const total = bill.lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
  const invoiceState = purchaseInvoiceState(state.invoiceStates, {
    bookDate: bill.bookDate,
    total,
    registrationNumber: bill.registrationNumber,
    hasPaper: true,
  });
  return bill.lines.map((line) => {
    if (line.invoiceState !== undefined || invoiceState === null) return line;
    const account = state.accounts.find(
      (each) => each.code === line.accountCode,
    );
    const code = line.taxCategory ?? account?.defaultTaxCategory;
    const category = state.taxCategories.find((each) => each.code === code);
    return category?.group === "purchase" ? { ...line, invoiceState } : line;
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
  const lines = withBillInvoiceStates(state, {
    bookDate: request.bookDate,
    registrationNumber: payable.value.registrationNumber,
    lines: [
      ...request.lines.map((line) => ({ ...line, side: "debit" as const })),
      { ...payable.value.line, side: "credit", amount: total },
    ],
  });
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
      lines,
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
