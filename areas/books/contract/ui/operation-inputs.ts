import type { BooksAssetRequest } from "./assets.ts";
import type {
  BooksBillPayRequest,
  BooksBillRequest,
  BooksCorrectionRequest,
  BooksManualEntryRequest,
  BooksNoReceiptRequest,
} from "./books-view.ts";
import type { BooksFixedEntryRequest } from "./fixed-entries.ts";

/**
 * The input of each operation of the books (FND-12) from the request of the
 * Books page. An operation has no optional field, so a field that a request
 * leaves out is null there.
 */

/** The lines of an entry: a field that the books fill by themselves is null. */
function operationLines(lines: BooksManualEntryRequest["lines"]) {
  return lines.map((line) => ({
    accountCode: line.accountCode,
    subAccountCode: line.subAccountCode ?? null,
    side: line.side,
    amount: line.amount,
    taxCategory: line.taxCategory ?? null,
    taxAmount: line.taxAmount ?? null,
    invoiceState: line.invoiceState ?? null,
    memo: line.memo ?? null,
  }));
}

/** `ledger_entry.post`: a manual entry. */
export function manualEntryInput(request: BooksManualEntryRequest) {
  return {
    bookDate: request.bookDate,
    memo: request.memo,
    registrationNumber: request.registrationNumber ?? null,
    lines: operationLines(request.lines),
    clears: request.clears ?? null,
  };
}

/** `ledger_entry.correct`: an entry as the person edited it in place. */
export function correctionInput(
  entryId: string,
  request: BooksCorrectionRequest,
) {
  return {
    entryId,
    reason: request.reason,
    bookDate: request.bookDate,
    memo: request.memo,
    // Absent keeps the T-number of the entry; null clears a misread one.
    registrationNumber:
      request.registrationNumber === undefined
        ? "keep"
        : (request.registrationNumber ?? "clear"),
    lines: operationLines(request.lines),
    // The page sends each line as the person edited it.
    keepEntryTax: false,
  };
}

/** `books_bill.pay`: open bills of one supplier, paid in full. */
export function billPayInput(request: BooksBillPayRequest) {
  const { paidFrom } = request;
  return {
    bookDate: request.bookDate,
    subAccountCode: request.subAccountCode,
    bills: request.bills,
    paidFrom: paidFrom.kind,
    bankCode:
      paidFrom.kind === "bank" ? (paidFrom.subAccountCode ?? null) : null,
    fee: request.fee,
  };
}

/** `no_receipt_expense.post`: an expense with no document. */
export function noReceiptInput(request: BooksNoReceiptRequest) {
  return {
    bookDate: request.bookDate,
    payee: request.payee,
    purpose: request.purpose,
    amount: request.amount,
    accountCode: request.accountCode,
    taxCategory: request.taxCategory ?? null,
    paidBy: request.paidBy,
    cardCode: request.cardCode ?? null,
    statementLineId: request.statementLineId ?? null,
  };
}

/** `books_bill.post`: a supplier's bill with no file. */
export function billInput(request: BooksBillRequest) {
  return { ...request, lots: request.lots ?? null };
}

/** `books_fixed_entry.add`: a new fixed entry with no contract file. */
export function fixedEntryInput(request: BooksFixedEntryRequest) {
  return {
    kind: request.kind,
    memo: request.memo,
    counterparty: request.counterparty ?? null,
    registrationNumber: request.registrationNumber ?? null,
    amount: request.amount ?? null,
    dayOfMonth: request.dayOfMonth ?? null,
    firstMonth: request.firstMonth,
    endMonth: request.endMonth ?? null,
    scheduleCsv: request.scheduleCsv ?? null,
    bankSubAccountCode: request.bankSubAccountCode ?? null,
  };
}

/** `books_asset.add`: a new fixed asset with the rule that the person chose. */
export function assetInput(request: BooksAssetRequest) {
  return {
    ...request,
    sourceEntryId: request.sourceEntryId ?? null,
    fromAccountCode: request.fromAccountCode ?? null,
  };
}
