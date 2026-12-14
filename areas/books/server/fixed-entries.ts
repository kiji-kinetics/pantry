// The fixed entries of the books (Plan 110 phase 6). An admin enters a
// contract one time: rent, insurance, a subscription, or a loan with the
// repayment schedule of its bank. The engine keeps it (migration step 7) and
// posts one entry for each fixed entry of a month, with the fixed entry and
// the month as its source, so a second post writes nothing. Books chooses
// the accounts from the kind:
// The credit is 普通預金 of the bank account that the person names, else of
// the shop's one bank account; a shop with two or more names one
// (`books_bank_needed`), so the bank check of the month close holds.
//   rent           地代家賃      against 普通預金, 課税仕入 10%
//   insurance      保険料        against 普通預金, 非課税仕入
//   subscription   通信費        against 普通預金, 課税仕入 10%
//   loan           借入金 and 支払利息 against 普通預金, split by the row
//                  of the month
// A taxable purchase gets the invoice state of its first month by the one
// rule of `invoice-state.ts`: 適格 with a T-number. The contract file is a
// document of the kind `contract`, linked to each entry that it proves.
// The month close of phase 7 calls `postMonthFixedEntries`.
import type {
  LedgerFixedEntry,
  LedgerScheduleRow,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_FIXED_ENTRY_ACCOUNT,
  BOOKS_FIXED_ENTRY_INTEREST,
  parseScheduleCsv,
  type BooksFixedEntriesPostResult,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";

import { purchaseInvoiceState } from "./invoice-state";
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

/** Each fixed entry of the books, ended ones too, in the order of their add. */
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

/**
 * Adds a fixed entry for the person, with its contract file when there is
 * one. The key is the form (`form:<key>`) or the card (`card:<draft id>`):
 * a repeat answers the first fixed entry. A loan's CSV whose principal does
 * not sum to the drop of its balance is refused (`books_schedule_invalid`).
 */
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
  // An invoice state goes only on a taxable purchase: rent and a service.
  const category = state.value.taxCategories.find(
    (each) => each.code === account.defaultTaxCategory,
  );
  const taxable =
    !loan &&
    category !== undefined &&
    category.group === "purchase" &&
    category.ratePercent > 0;
  const invoiceState = taxable
    ? purchaseInvoiceState(state.value.invoiceStates, {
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

/** Ends a fixed entry from a month on. A repeat answers the same end. */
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

/**
 * Posts the entry of each fixed entry of a month that has ended, for the
 * person who asked: on the Books page, on the agent's card, and from the
 * month close of phase 7. A fixed entry in the books already writes
 * nothing; a closed month and a month that has not ended are refused.
 */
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
