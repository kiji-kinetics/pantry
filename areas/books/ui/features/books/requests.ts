import {
  parseBooksAccountLedgerView,
  parseBooksArchiveView,
  parseBooksDocumentListView,
  parseBooksDocumentView,
  parseBooksDraftView,
  parseBooksMonthView,
  parseBooksPayoutsResult,
  parseBooksSupplierList,
  parseBooksView,
  type BooksAccountLedgerView,
  type BooksArchiveRelease,
  type BooksArchiveView,
  type BooksBillPayRequest,
  type BooksCorrectionRequest,
  type BooksDocumentListView,
  type BooksDocumentView,
  type BooksDraftConfirmRequest,
  type BooksDraftDismissRequest,
  type BooksManualEntryRequest,
  type BooksMonthView,
  type BooksNoReceiptRequest,
  type BooksPayer,
  type BooksPayoutsResult,
  type BooksSetupRequest,
  type BooksSupplierList,
  type BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { BooksOfficeRuleRequest } from "@kiji-kinetics/area-books-contract/ui/office-rule";
import {
  assetInput,
  billPayInput,
  correctionInput,
  fixedEntryInput,
  manualEntryInput,
  noReceiptInput,
} from "@kiji-kinetics/area-books-contract/ui/operation-inputs";
import {
  parseBooksFixedEntriesPostResult,
  type BooksFixedEntriesPostResult,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import {
  parseBooksMonthCloseView,
  type BooksMonthCloseRequest,
  type BooksMonthCloseResult,
  type BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  parseBooksPayrollResult,
  parseBooksStatementAccounts,
  parseBooksStatementUploadResult,
  parseBooksStatementView,
  type BooksPayrollRequest,
  type BooksPayrollResult,
  type BooksProviderFeeRequest,
  type BooksStatementAccountRequest,
  type BooksCardHolderRequest,
  type BooksPayoutBankRequest,
  type BooksStatementAccounts,
  type BooksStatementColumns,
  type BooksStatementUploadResult,
  type BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  parseBooksAssetsView,
  parseBooksWriteOffResult,
  type BooksAssetRequest,
  type BooksAssetsView,
  type BooksWriteOffResult,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import {
  parseBooksYearView,
  type BooksYearCloseRequest,
  type BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";
import {
  parseBooksTaxDatesView,
  type BooksTaxDatesView,
} from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import {
  booksPaperKey,
  type BooksPaperLayout,
} from "@kiji-kinetics/area-books-contract/ui/tax-paper";
import {
  parseBooksYearFilesView,
  type BooksYearFilesView,
} from "@kiji-kinetics/area-books-contract/ui/etax-csv";
import {
  parseBooksReturnView,
  parseBooksYearFactsView,
  type BooksReturnView,
  type BooksYearFacts,
  type BooksYearFactsView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import {
  ledgerMonthSchema,
  parseLedgerFixedEntry,
  parseLedgerFixedEntryList,
  parseLedgerOpenItemList,
  type LedgerDocumentQuery,
  type LedgerDraft,
  type LedgerFixedEntryList,
  type LedgerOpenItemList,
} from "@kiji-kinetics/ledger-contracts";
import {
  controlFile,
  controlRefusalCode,
  controlMutation,
  controlRead,
  controlUpload,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { StrictObject, recordParser } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";

/** The Books page's calls to the Platform (Plan 110). */

function booksPath(organisationId: string, ...rest: string[]): string {
  return controlPath(
    organisationId,
    ["books", ...rest.map(encodeURIComponent)].join("/"),
  );
}

function valid<T>(
  parsed: { ok: true; value: T } | { ok: false },
  what: string,
): T {
  if (!parsed.ok) throw new Error(`The ${what} answer is not valid.`);
  return parsed.value;
}

/**
 * A change under the Books path. The key makes a repeat answer the first
 * result. The caller parses the answer.
 */
function postBooks(
  organisationId: string,
  path: readonly string[],
  body: object,
  idempotencyKey: string,
): Promise<unknown> {
  return controlMutation(
    booksPath(organisationId, ...path),
    "POST",
    body,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function readBooks(
  organisationId: string,
  signal: AbortSignal,
): Promise<BooksView> {
  return valid(
    parseBooksView(await controlRead(booksPath(organisationId), signal)),
    "books",
  );
}

export async function readBooksMonth(
  organisationId: string,
  month: string,
  signal: AbortSignal,
): Promise<BooksMonthView> {
  return valid(
    parseBooksMonthView(
      await controlRead(booksPath(organisationId, "months", month), signal),
    ),
    "month",
  );
}

export async function readAccountLedger(
  organisationId: string,
  accountCode: string,
  month: string,
  signal: AbortSignal,
): Promise<BooksAccountLedgerView> {
  return valid(
    parseBooksAccountLedgerView(
      await controlRead(
        booksPath(organisationId, "accounts", accountCode, "ledger", month),
        signal,
      ),
    ),
    "account ledger",
  );
}

export async function setUpBooks(
  organisationId: string,
  request: BooksSetupRequest,
  idempotencyKey: string,
): Promise<BooksView> {
  return valid(
    parseBooksView(
      await postBooks(organisationId, ["setup"], request, idempotencyKey),
    ),
    "books",
  );
}

/**
 * Posts each payout that arrived in the month (Plan 110 phase 3). A payout
 * is its own key, so a second post writes nothing; the answer counts what
 * happened to each payout.
 */
export async function postPayouts(
  organisationId: string,
  month: string,
  idempotencyKey: string,
): Promise<BooksPayoutsResult> {
  return valid(
    parseBooksPayoutsResult(
      await requestOperation(
        organisationId,
        "books_payouts.post",
        { month },
        idempotencyKey,
      ),
    ),
    "payouts",
  );
}

/**
 * Sets the limit under which a receipt that a member adds posts by itself
 * (D4).
 */
export async function setReceiptPostLimit(
  organisationId: string,
  receiptPostLimit: number,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "ledger_receipt_limit.set",
    { receiptPostLimit },
    idempotencyKey,
  );
}

/**
 * Posts the stock of a month that has ended: the stock list that the books
 * keep and its entries. A second post writes nothing. The answer is the month.
 */
export async function postMonthStock(
  organisationId: string,
  month: string,
  idempotencyKey: string,
): Promise<string> {
  await requestOperation(
    organisationId,
    "month_stock.post",
    { month },
    idempotencyKey,
  );
  return month;
}

/** Keeps the office rule of the receipt photos with these names. */
export async function adoptOfficeRule(
  organisationId: string,
  request: BooksOfficeRuleRequest,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "ledger_office_rule.adopt",
    request,
    idempotencyKey,
  );
}

/**
 * The address of the pack of a month (Plan 110 phase 4). The browser
 * downloads the ZIP file from it with the session cookie, straight to the
 * disk, so a month of photos never sits in the memory of the tab.
 */
export function monthPackPath(organisationId: string, month: string): string {
  return booksPath(organisationId, "months", month, "pack");
}

/** The archive of the books, for the owner of an archived Organisation. */
export async function readBooksArchive(
  organisationId: string,
  signal: AbortSignal,
): Promise<BooksArchiveView> {
  return valid(
    parseBooksArchiveView(
      await controlRead(booksPath(organisationId, "archive"), signal),
    ),
    "archive",
  );
}

/** The owner's answer after the archive download. */
export async function releaseBooksArchive(
  organisationId: string,
  release: BooksArchiveRelease,
  idempotencyKey: string,
): Promise<BooksArchiveView> {
  return valid(
    parseBooksArchiveView(
      await postBooks(
        organisationId,
        ["archive", "release"],
        { release },
        idempotencyKey,
      ),
    ),
    "archive",
  );
}

/** What the books say of an entry that a change posted: its id and its month. */
const postedEntrySchema = StrictObject({
  entryId: Type.String(),
  period: ledgerMonthSchema,
  bookDate: Type.String(),
});
export type BooksPostedEntry = Static<typeof postedEntrySchema>;
const parsePostedEntry = recordParser(postedEntrySchema, "books.posted_entry");

/** A change that posts one entry, as its operation (FND-12). */
async function postEntryChange(
  organisationId: string,
  operation: string,
  input: object,
  idempotencyKey: string,
): Promise<BooksPostedEntry> {
  return valid(
    parsePostedEntry(
      await requestOperation(organisationId, operation, input, idempotencyKey),
    ),
    "entry",
  );
}

export function postManualEntry(
  organisationId: string,
  request: BooksManualEntryRequest,
  idempotencyKey: string,
): Promise<BooksPostedEntry> {
  return postEntryChange(
    organisationId,
    "ledger_entry.post",
    manualEntryInput(request),
    idempotencyKey,
  );
}

/** The bills of the suppliers that are not paid yet: the open 買掛金 lines. */
export async function readOpenBills(
  organisationId: string,
  signal: AbortSignal,
): Promise<LedgerOpenItemList> {
  return valid(
    parseLedgerOpenItemList(
      await controlRead(booksPath(organisationId, "open-items"), signal),
    ),
    "open bills",
  );
}

/** **Pay**: open bills of one supplier, paid in full in one entry. */
export function payBills(
  organisationId: string,
  request: BooksBillPayRequest,
  idempotencyKey: string,
): Promise<BooksPostedEntry> {
  return postEntryChange(
    organisationId,
    "books_bill.pay",
    billPayInput(request),
    idempotencyKey,
  );
}

export function reverseEntry(
  organisationId: string,
  entryId: string,
  memo: string,
  idempotencyKey: string,
): Promise<BooksPostedEntry> {
  return postEntryChange(
    organisationId,
    "ledger_entry.reverse",
    { entryId, reason: memo },
    idempotencyKey,
  );
}

/** "No receipt": an expense with no document, with its payee and purpose. */
export function postNoReceipt(
  organisationId: string,
  request: BooksNoReceiptRequest,
  idempotencyKey: string,
): Promise<BooksPostedEntry> {
  return postEntryChange(
    organisationId,
    "no_receipt_expense.post",
    noReceiptInput(request),
    idempotencyKey,
  );
}

/** Saves an entry edited in place: its reversal and the corrected entry. */
export function correctEntry(
  organisationId: string,
  entryId: string,
  request: BooksCorrectionRequest,
  idempotencyKey: string,
): Promise<BooksPostedEntry> {
  return postEntryChange(
    organisationId,
    "ledger_entry.correct",
    correctionInput(entryId, request),
    idempotencyKey,
  );
}

/** The facts of one document of the books. */
export async function readBooksDocument(
  organisationId: string,
  documentId: string,
  signal: AbortSignal,
): Promise<BooksDocumentView> {
  return valid(
    parseBooksDocumentView(
      await controlRead(
        booksPath(organisationId, "documents", documentId),
        signal,
      ),
    ),
    "document",
  );
}

/** The file of one document, for the page to show. */
export function readDocumentFile(
  organisationId: string,
  documentId: string,
  signal: AbortSignal,
): Promise<Blob> {
  return controlFile(
    booksPath(organisationId, "documents", documentId, "file"),
    signal,
  );
}

/** Add a receipt: the file and the date of its row, which then waits. */
/** The documents by a date range, an amount range and the counterparty. */
export async function searchDocuments(
  organisationId: string,
  query: LedgerDocumentQuery,
  signal: AbortSignal,
): Promise<BooksDocumentListView> {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query))
    if (value !== undefined) search.set(name, String(value));
  const suffix = search.size === 0 ? "" : `?${search.toString()}`;
  return valid(
    parseBooksDocumentListView(
      await controlRead(
        `${booksPath(organisationId, "documents")}${suffix}`,
        signal,
      ),
    ),
    "documents",
  );
}

/**
 * Add a receipt, from the Books page or the Register: the file, its date and
 * who paid, when the person said it.
 */
export async function addReceipt(
  organisationId: string,
  file: File,
  bookDate: string,
  payer: BooksPayer | null,
  idempotencyKey: string,
): Promise<LedgerDraft> {
  const form = new FormData();
  form.set("bookDate", bookDate);
  if (payer !== null) form.set("paidBy", payer.paidBy);
  if (payer?.paidBy === "on_account") form.set("supplierId", payer.supplierId);
  if (payer?.paidBy === "card" && payer.cardCode !== undefined)
    form.set("cardCode", payer.cardCode);
  form.set("file", file);
  return valid(
    parseBooksDraftView(
      await controlUpload(
        booksPath(organisationId, "receipts"),
        form,
        idempotencyKey,
      ),
    ),
    "receipt",
  );
}

/** The suppliers of the shop, each with its lots that a bill can pay for. */
export async function readBillSuppliers(
  organisationId: string,
  signal: AbortSignal,
): Promise<BooksSupplierList> {
  return valid(
    parseBooksSupplierList(
      await controlRead(booksPath(organisationId, "suppliers"), signal),
    ),
    "suppliers",
  );
}

/** A decision of the person on a row that waits: confirm or set aside. */
async function decideDraft(
  organisationId: string,
  draftId: string,
  decision: "confirm" | "dismiss",
  body: BooksDraftConfirmRequest | BooksDraftDismissRequest,
  idempotencyKey: string,
): Promise<LedgerDraft> {
  return valid(
    parseBooksDraftView(
      await postBooks(
        organisationId,
        ["drafts", draftId, decision],
        body,
        idempotencyKey,
      ),
    ),
    "draft",
  );
}

export function confirmDraft(
  organisationId: string,
  draftId: string,
  request: BooksDraftConfirmRequest,
  idempotencyKey: string,
): Promise<LedgerDraft> {
  return decideDraft(
    organisationId,
    draftId,
    "confirm",
    request,
    idempotencyKey,
  );
}

export function dismissDraft(
  organisationId: string,
  draftId: string,
  request: BooksDraftDismissRequest,
  idempotencyKey: string,
): Promise<LedgerDraft> {
  return decideDraft(
    organisationId,
    draftId,
    "dismiss",
    request,
    idempotencyKey,
  );
}

/** The fixed entries of the books (Plan 110 phase 6), ended ones too. */
export async function readFixedEntries(
  organisationId: string,
  signal: AbortSignal,
): Promise<LedgerFixedEntryList> {
  return valid(
    parseLedgerFixedEntryList(
      await controlRead(booksPath(organisationId, "fixed-entries"), signal),
    ),
    "fixed entries",
  );
}

/**
 * Adds a fixed entry: its operation (FND-12), or with a contract file the
 * form with the file. The key makes a repeat answer the first fixed entry.
 */
export async function addFixedEntry(
  organisationId: string,
  request: BooksFixedEntryRequest,
  contract: File | null,
  idempotencyKey: string,
): Promise<void> {
  if (contract === null) {
    await requestOperation(
      organisationId,
      "books_fixed_entry.add",
      fixedEntryInput(request),
      idempotencyKey,
    );
    return;
  }
  const form = new FormData();
  form.set("request", JSON.stringify(request));
  form.set("contract", contract);
  valid(
    parseLedgerFixedEntry(
      await controlUpload(
        booksPath(organisationId, "fixed-entries"),
        form,
        idempotencyKey,
      ),
    ),
    "fixed entry",
  );
}

/** Ends a fixed entry: it posts nothing from `fromMonth` on. */
export async function endFixedEntry(
  organisationId: string,
  fixedEntryId: string,
  fromMonth: string,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "books_fixed_entry.end",
    { fixedEntryId, fromMonth },
    idempotencyKey,
  );
}

/**
 * Posts the fixed entries of a month that has ended. Each fixed entry of the
 * month is its own key, so a second post writes nothing.
 */
export async function postFixedEntries(
  organisationId: string,
  month: string,
  idempotencyKey: string,
): Promise<BooksFixedEntriesPostResult> {
  return valid(
    parseBooksFixedEntriesPostResult(
      await requestOperation(
        organisationId,
        "month_fixed_entries.post",
        { month },
        idempotencyKey,
      ),
    ),
    "fixed entries",
  );
}

/** The checks of the month close and the entries that it posts (Plan 110 phase 7). */
export async function readMonthClose(
  organisationId: string,
  month: string,
  signal: AbortSignal,
): Promise<BooksMonthCloseView> {
  return valid(
    parseBooksMonthCloseView(
      await controlRead(
        booksPath(organisationId, "months", month, "close"),
        signal,
      ),
    ),
    "month close",
  );
}

const monthCloseOutcomeSchema = StrictObject({
  month: ledgerMonthSchema,
  closed: Type.Boolean(),
  postingStarted: Type.Boolean(),
  failed: Type.Array(Type.String()),
});
const parseMonthCloseOutcome = recordParser(
  monthCloseOutcomeSchema,
  "books.month_close_outcome",
);

/**
 * The month close with the count of the safe, as its operation (FND-12). A
 * refused close changed nothing, unless `postingStarted` says that the close
 * posted its entries first. The answer has the checks of a close with this
 * count, as the books hold them after the attempt.
 */
export async function closeMonth(
  organisationId: string,
  month: string,
  request: BooksMonthCloseRequest,
  idempotencyKey: string,
): Promise<BooksMonthCloseResult> {
  const closeOf = async () => {
    const query = new URLSearchParams({
      safeCount: String(request.safeCount),
      postSafeDifference: String(request.postSafeDifference),
    });
    return valid(
      parseBooksMonthCloseView(
        await controlRead(
          `${booksPath(organisationId, "months", month, "close")}?${query}`,
          new AbortController().signal,
        ),
      ),
      "month close",
    );
  };
  let done: Static<typeof monthCloseOutcomeSchema> | null = null;
  try {
    done = valid(
      parseMonthCloseOutcome(
        await requestOperation(
          organisationId,
          "books_month.close",
          { month, ...request },
          idempotencyKey,
        ),
      ),
      "month close",
    );
  } catch (error) {
    // A check fails: the close changed nothing, and the sheet shows the checks.
    if (controlRefusalCode(error) !== "month_close_checks_fail") throw error;
  }
  return {
    outcome: done?.closed === true ? "closed" : "refused",
    postingStarted: done?.postingStarted === true,
    close: await closeOf(),
  };
}

/**
 * The Assets sheet of a business year (Plan 113 phase 2): each fixed asset
 * with its write-off in the year, and the purchases that no asset names.
 * A year is its first month on the calendar of the business year (`2026-04`).
 */
export async function readBooksAssets(
  organisationId: string,
  year: string,
  signal: AbortSignal,
): Promise<BooksAssetsView> {
  return valid(
    parseBooksAssetsView(
      await controlRead(
        booksPath(organisationId, "years", year, "assets"),
        signal,
      ),
    ),
    "assets",
  );
}

/** Adds a fixed asset with the write-off rule that the person chose. */
export async function addBooksAsset(
  organisationId: string,
  request: BooksAssetRequest,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "books_asset.add",
    assetInput(request),
    idempotencyKey,
  );
}

/** Takes an asset out of use on a date: the rest of its value is a loss. */
export async function retireBooksAsset(
  organisationId: string,
  assetId: string,
  date: string,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "books_asset.retire",
    { assetId, date },
    idempotencyKey,
  );
}

/**
 * Posts the write-off of a business year that has ended, each asset at its
 * limit. An asset of the year is its own key, so a second post writes nothing.
 */
export async function postYearWriteOff(
  organisationId: string,
  year: string,
  idempotencyKey: string,
): Promise<BooksWriteOffResult> {
  return valid(
    parseBooksWriteOffResult(
      await requestOperation(
        organisationId,
        "year_write_off.post",
        { year, amounts: null },
        idempotencyKey,
      ),
    ),
    "write-off",
  );
}

/** The Year sheet: the business year, its statements and its checks. */
export async function readBooksYear(
  organisationId: string,
  year: string,
  signal: AbortSignal,
): Promise<BooksYearView> {
  return valid(
    parseBooksYearView(
      await controlRead(booksPath(organisationId, "years", year), signal),
    ),
    "year",
  );
}

/**
 * The year close, with the two figures of the statements that the person
 * saw and the items that the person accepts. The answer is the closed year.
 */
export async function closeBooksYear(
  organisationId: string,
  year: string,
  request: BooksYearCloseRequest,
  idempotencyKey: string,
): Promise<BooksYearView> {
  await requestOperation(
    organisationId,
    "books_year.close",
    { year, ...request },
    idempotencyKey,
  );
  return readBooksYear(organisationId, year, new AbortController().signal);
}

/** The next dates of the tax choices and the returns, the next one first. */
export async function readTaxDates(
  organisationId: string,
  signal: AbortSignal,
): Promise<BooksTaxDatesView> {
  return valid(
    parseBooksTaxDatesView(
      await controlRead(booksPath(organisationId, "dates"), signal),
    ),
    "dates",
  );
}

/**
 * The returns of a business year of a company and of a sole proprietor, in
 * the order that the shop fills them. The return of depreciable assets is of
 * the first 1 January after the first day of the year.
 */
export const BOOKS_RETURNS = {
  company: ["consumption", "corporate", "local", "assets"],
  sole_proprietor: ["consumption", "income", "assets"],
} as const;
export type BooksReturnName =
  | (typeof BOOKS_RETURNS.company)[number]
  | (typeof BOOKS_RETURNS.sole_proprietor)[number];

/**
 * One tax return of a business year (Plan 113 phases 4 to 6): its forms with
 * their boxes, calculated from the books on this read. It writes nothing.
 */
export async function readBooksReturn(
  organisationId: string,
  year: string,
  name: BooksReturnName,
  signal: AbortSignal,
): Promise<BooksReturnView> {
  return valid(
    parseBooksReturnView(
      await controlRead(
        booksPath(organisationId, "years", year, "returns", name),
        signal,
      ),
    ),
    "return",
  );
}

/** The facts of a business year that the books do not hold. */
export async function readBooksYearFacts(
  organisationId: string,
  year: string,
  signal: AbortSignal,
): Promise<BooksYearFactsView> {
  return valid(
    parseBooksYearFactsView(
      await controlRead(
        booksPath(organisationId, "years", year, "facts"),
        signal,
      ),
    ),
    "facts",
  );
}

/** One part of the facts of a year: each fact that it names replaces the stored one. */
export type BooksYearFactsPart = {
  readonly [Section in keyof BooksYearFacts]?: Partial<BooksYearFacts[Section]>;
};

/** Stores facts of a business year. The answer is the facts as the books keep them. */
export async function saveBooksYearFacts(
  organisationId: string,
  year: string,
  part: BooksYearFactsPart,
  idempotencyKey: string,
): Promise<BooksYearFactsView> {
  return valid(
    parseBooksYearFactsView(
      await postBooks(
        organisationId,
        ["years", year, "facts"],
        part,
        idempotencyKey,
      ),
    ),
    "facts",
  );
}

const parseTaxEntriesResult = recordParser(
  StrictObject({
    year: ledgerMonthSchema,
    posted: Type.Integer({ minimum: 0 }),
  }),
  "books.tax_entries_result",
);

/**
 * Posts the tax entries of a year end on the last day of the year: the
 * consumption tax, then the corporate and local taxes. An entry with the
 * same amount stays, so the answer counts only the entries that this post
 * wrote or changed.
 */
export async function postYearTaxEntries(
  organisationId: string,
  year: string,
  idempotencyKey: string,
): Promise<number> {
  return valid(
    parseTaxEntriesResult(
      await requestOperation(
        organisationId,
        "year_tax_entries.post",
        { year },
        idempotencyKey,
      ),
    ),
    "tax entries",
  ).posted;
}

/**
 * The e-Tax files of a business year (Plan 113 phase 7): each file that the
 * books write, and the sheets that the person types in e-Taxソフト.
 */
export async function readBooksYearFiles(
  organisationId: string,
  year: string,
  signal: AbortSignal,
): Promise<BooksYearFilesView> {
  return valid(
    parseBooksYearFilesView(
      await controlRead(
        booksPath(organisationId, "years", year, "files"),
        signal,
      ),
    ),
    "e-Tax files",
  );
}

/** Names a bank account or a card; the same name again changes nothing. */
export async function addStatementAccount(
  organisationId: string,
  request: BooksStatementAccountRequest,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "statement_account.add",
    {
      kind: request.kind,
      name: request.name,
      closingDay: request.closingDay ?? null,
    },
    idempotencyKey,
  );
}

/** The bank accounts and cards with their holders, and who may hold a card. */
export async function readStatementAccounts(
  organisationId: string,
  signal: AbortSignal,
): Promise<BooksStatementAccounts> {
  return valid(
    parseBooksStatementAccounts(
      await controlRead(
        booksPath(organisationId, "statement-accounts"),
        signal,
      ),
    ),
    "statement accounts",
  );
}

/** Sets the holder of a card, whom Sous Chef asks for a missing receipt. */
export async function setCardHolder(
  organisationId: string,
  subAccountCode: string,
  request: BooksCardHolderRequest,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "card_holder.set",
    { subAccountCode, userId: request.userId },
    idempotencyKey,
  );
}

/** Sets the bank account that a provider's payouts reach. */
export async function setPayoutBank(
  organisationId: string,
  provider: string,
  request: BooksPayoutBankRequest,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "payout_bank.set",
    { provider, subAccountCode: request.subAccountCode },
    idempotencyKey,
  );
}

/** The statement of a bank account or a card for a month, line by line. */
export async function readStatement(
  organisationId: string,
  subAccountCode: string,
  month: string,
  signal: AbortSignal,
): Promise<BooksStatementView> {
  return valid(
    parseBooksStatementView(
      await controlRead(
        booksPath(organisationId, "statements", subAccountCode, month),
        signal,
      ),
    ),
    "statement",
  );
}

/**
 * The address of one e-Tax file of a year (`statements.csv`) or of all of
 * them (`etax.zip`). The browser downloads it with the session cookie.
 */
export function yearFilePath(
  organisationId: string,
  year: string,
  file: string,
): string {
  return booksPath(organisationId, "years", year, "files", file);
}

/** The blank form of the tax office for a layout (the paper route). */
export function readPaperBlank(
  organisationId: string,
  layout: BooksPaperLayout,
  signal: AbortSignal,
): Promise<Blob> {
  return controlFile(
    booksPath(organisationId, "paper", booksPaperKey(layout)),
    signal,
  );
}

/**
 * Uploads the statement file of an account for a month, with the column
 * map when Pantry asked for it.
 */
export async function uploadStatement(
  organisationId: string,
  input: Readonly<{
    subAccountCode: string;
    month: string;
    file: File;
    columns: BooksStatementColumns | null;
  }>,
  idempotencyKey: string,
): Promise<BooksStatementUploadResult> {
  const form = new FormData();
  form.set("file", input.file);
  if (input.columns !== null)
    form.set("columns", JSON.stringify(input.columns));
  return valid(
    parseBooksStatementUploadResult(
      await controlUpload(
        booksPath(
          organisationId,
          "statements",
          input.subAccountCode,
          input.month,
        ),
        form,
        idempotencyKey,
      ),
    ),
    "statement",
  );
}

/** The fee of a KOMOJU or GMO payout line: its row posts. */
export async function postProviderFee(
  organisationId: string,
  lineId: string,
  request: BooksProviderFeeRequest,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "provider_fee.post",
    { lineId, fee: request.fee, version: request.version },
    idempotencyKey,
  );
}

/** The receipt of a bank or card line: its row keeps the file. */
export async function addLineReceipt(
  organisationId: string,
  lineId: string,
  file: File,
  idempotencyKey: string,
): Promise<LedgerDraft> {
  const form = new FormData();
  form.set("file", file);
  return valid(
    parseBooksDraftView(
      await controlUpload(
        booksPath(organisationId, "statement-lines", lineId, "receipt"),
        form,
        idempotencyKey,
      ),
    ),
    "receipt",
  );
}

/** A payroll file: one entry for each pay run. */
export async function postPayroll(
  organisationId: string,
  file: File,
  request: BooksPayrollRequest,
  idempotencyKey: string,
): Promise<BooksPayrollResult> {
  const form = new FormData();
  form.set("file", file);
  form.set("request", JSON.stringify(request));
  return valid(
    parseBooksPayrollResult(
      await controlUpload(
        booksPath(organisationId, "payroll"),
        form,
        idempotencyKey,
      ),
    ),
    "payroll",
  );
}
