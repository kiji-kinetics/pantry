import {
  ledgerPurchaseInvoiceState,
  type LedgerFixedEntry,
  type LedgerScheduleRow,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_FIXED_ENTRY_ACCOUNT,
  BOOKS_FIXED_ENTRY_INTEREST,
  parseScheduleCsv,
  type BooksFixedEntriesPostResult,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";

import {
  bankLine,
  boundLedger,
  failure,
  personActor,
  type BooksFailure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState, type BooksReceiptFile } from "./receipts";

const REQUEST_INVALID: BooksFailure = {
  code: "books_request_invalid",
  status: 422,
};

export async function listFixedEntries(
  scope: BooksScope,
): Promise<BooksResult<Readonly<{ fixedEntries: LedgerFixedEntry[] }>>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const listed = await bound.value.ledger.listFixedEntries(bound.value.booksId);
  return listed.ok
    ? { ok: true, value: listed.value }
    : { ok: false, error: failure(listed) };
}

export async function addFixedEntry(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    requestKey: string;
    request: BooksFixedEntryRequest;
    contract: BooksReceiptFile | null;
  }>,
): Promise<BooksResult<LedgerFixedEntry>> {
  const { request } = input;
  const loan = request.kind === "loan";
  let schedule: LedgerScheduleRow[] | undefined;
  if (loan) {
    if (request.scheduleCsv === undefined || request.amount !== undefined)
      return { ok: false, error: REQUEST_INVALID };
    const parsed = parseScheduleCsv(request.scheduleCsv);
    if (!parsed.ok)
      return {
        ok: false,
        error: { code: "books_schedule_invalid", status: 422 },
      };
    schedule = parsed.rows;
  } else if (
    request.amount === undefined ||
    request.dayOfMonth === undefined ||
    request.scheduleCsv !== undefined
  )
    return { ok: false, error: REQUEST_INVALID };
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const actor = personActor(input.userId);
  const debitCode = BOOKS_FIXED_ENTRY_ACCOUNT[request.kind];
  const account = state.value.accounts.find((each) => each.code === debitCode);
  if (account === undefined)
    return { ok: false, error: { code: "books_account_missing", status: 409 } };
  const bank = bankLine(state.value.accounts, request.bankSubAccountCode);
  if (bank === null)
    return {
      ok: false,
      error:
        request.bankSubAccountCode === undefined
          ? { code: "books_bank_needed", status: 422 }
          : REQUEST_INVALID,
    };
  let documentIds: string[] = [];
  if (input.contract !== null) {
    const added = await ledger.addDocument(booksId, {
      ...input.contract,
      kind: "contract",
      actor,
    });
    if (!added.ok) return { ok: false, error: failure(added) };
    documentIds = [added.value.documentId];
  }
  const firstDay = schedule?.[0]?.date;
  const dayOfMonth = request.dayOfMonth ?? Number(firstDay!.slice(8));
  const registrationNumber = request.registrationNumber ?? null;
  const category = state.value.taxCategories.find(
    (each) => each.code === account.defaultTaxCategory,
  );
  const taxable =
    !loan &&
    category !== undefined &&
    category.group === "purchase" &&
    category.ratePercent > 0;
  const invoiceState = taxable
    ? ledgerPurchaseInvoiceState(state.value.invoiceStates, {
        bookDate: `${request.firstMonth}-${String(Math.min(dayOfMonth, 28)).padStart(2, "0")}`,
        total: request.amount ?? 0,
        registrationNumber,
        hasPaper: input.contract !== null || registrationNumber !== null,
      })
    : null;
  const added = await ledger.addFixedEntry(booksId, {
    requestKey: input.requestKey,
    memo: request.memo,
    ...(request.counterparty === undefined || request.counterparty === ""
      ? {}
      : { counterparty: request.counterparty }),
    ...(registrationNumber === null ? {} : { registrationNumber }),
    debit: {
      accountCode: debitCode,
      ...(invoiceState === null ? {} : { invoiceState }),
    },
    credit: bank,
    ...(schedule === undefined
      ? { amount: request.amount! }
      : { schedule, interest: { accountCode: BOOKS_FIXED_ENTRY_INTEREST } }),
    dayOfMonth,
    firstMonth: request.firstMonth,
    ...(request.endMonth === undefined ? {} : { endMonth: request.endMonth }),
    ...(documentIds.length === 0 ? {} : { documentIds }),
    actor,
  });
  return added.ok
    ? { ok: true, value: added.value }
    : { ok: false, error: failure(added) };
}

export async function endFixedEntry(
  scope: BooksScope,
  input: Readonly<{ userId: string; fixedEntryId: string; fromMonth: string }>,
): Promise<BooksResult<LedgerFixedEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const ended = await bound.value.ledger.endFixedEntry(
    bound.value.booksId,
    input.fixedEntryId,
    { fromMonth: input.fromMonth, actor: personActor(input.userId) },
  );
  return ended.ok
    ? { ok: true, value: ended.value }
    : { ok: false, error: failure(ended) };
}

export async function postMonthFixedEntries(
  scope: BooksScope,
  input: Readonly<{ userId: string; month: string }>,
): Promise<BooksResult<BooksFixedEntriesPostResult>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const posted = await bound.value.ledger.postFixedEntries(
    bound.value.booksId,
    input.month,
    { actor: personActor(input.userId) },
  );
  if (!posted.ok) return { ok: false, error: failure(posted) };
  return {
    ok: true,
    value: {
      month: input.month,
      posted: posted.value.posted,
      inBooks: posted.value.entries.length - posted.value.posted,
    },
  };
}
