import type { BooksAssetRequest } from "./assets.ts";
import type {
  BooksBillPayRequest,
  BooksBillRequest,
  BooksCorrectionRequest,
  BooksManualEntryRequest,
  BooksNoReceiptRequest,
} from "./books-view.ts";
import type { BooksFixedEntryRequest } from "./fixed-entries.ts";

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

export function manualEntryInput(request: BooksManualEntryRequest) {
  return {
    bookDate: request.bookDate,
    memo: request.memo,
    registrationNumber: request.registrationNumber ?? null,
    lines: operationLines(request.lines),
    clears: request.clears ?? null,
  };
}

export function correctionInput(
  entryId: string,
  request: BooksCorrectionRequest,
) {
  return {
    entryId,
    reason: request.reason,
    bookDate: request.bookDate,
    memo: request.memo,
    registrationNumber:
      request.registrationNumber === undefined
        ? "keep"
        : (request.registrationNumber ?? "clear"),
    lines: operationLines(request.lines),
    keepEntryTax: false,
  };
}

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

export function billInput(request: BooksBillRequest) {
  return { ...request, lots: request.lots ?? null };
}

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

export function assetInput(request: BooksAssetRequest) {
  return {
    ...request,
    sourceEntryId: request.sourceEntryId ?? null,
    fromAccountCode: request.fromAccountCode ?? null,
  };
}
