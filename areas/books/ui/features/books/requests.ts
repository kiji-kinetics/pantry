import {
  parseBooksAccountLedgerView,
  parseBooksArchiveView,
  parseBooksDocumentListView,
  parseBooksDocumentView,
  parseBooksDraftView,
  parseBooksEntryView,
  parseBooksMonthStockView,
  parseBooksMonthView,
  parseBooksPayoutsResult,
  parseBooksReceiptPostLimitRequest,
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
  type BooksMonthStockView,
  type BooksMonthView,
  type BooksNoReceiptRequest,
  type BooksPayer,
  type BooksPayoutsResult,
  type BooksSetupRequest,
  type BooksSupplierList,
  type BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  parseBooksOfficeRuleView,
  type BooksOfficeRuleRequest,
  type BooksOfficeRuleView,
} from "@kiji-kinetics/area-books-contract/ui/office-rule";
import {
  parseBooksFixedEntriesPostResult,
  type BooksFixedEntriesPostResult,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import {
  parseBooksMonthCloseResult,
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
  type BooksStatementAccounts,
  type BooksStatementColumns,
  type BooksStatementUploadResult,
  type BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  parseLedgerFixedEntry,
  parseLedgerFixedEntryList,
  parseLedgerOpenItemList,
  type LedgerDocumentQuery,
  type LedgerDraft,
  type LedgerEntry,
  type LedgerFixedEntry,
  type LedgerFixedEntryList,
  type LedgerOpenItemList,
} from "@kiji-kinetics/ledger-contracts";
import {
  controlFile,
  controlMutation,
  controlRead,
  controlUpload,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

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
      await controlMutation(
        booksPath(organisationId, "setup"),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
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
      await controlMutation(
        booksPath(organisationId, "payouts"),
        "POST",
        { month },
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "payouts",
  );
}

/**
 * Sets the limit under which a receipt that a member adds posts by itself
 * (D4). The answer is the limit that the books keep.
 */
export async function setReceiptPostLimit(
  organisationId: string,
  receiptPostLimit: number,
  idempotencyKey: string,
): Promise<number> {
  return valid(
    parseBooksReceiptPostLimitRequest(
      await controlMutation(
        booksPath(organisationId, "receipt-post-limit"),
        "POST",
        { receiptPostLimit },
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "limit",
  ).receiptPostLimit;
}

/**
 * Posts the stock of a month that has ended: the stock list that the books
 * keep and its entries. A second post writes nothing.
 */
export async function postMonthStock(
  organisationId: string,
  month: string,
  idempotencyKey: string,
): Promise<BooksMonthStockView> {
  return valid(
    parseBooksMonthStockView(
      await controlMutation(
        booksPath(organisationId, "months", month, "stock"),
        "POST",
        {},
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "month stock",
  );
}

/**
 * Keeps the office rule of the receipt photos with these names. The answer
 * is the rule of the books: its first day and its version now.
 */
export async function adoptOfficeRule(
  organisationId: string,
  request: BooksOfficeRuleRequest,
  idempotencyKey: string,
): Promise<BooksOfficeRuleView> {
  return valid(
    parseBooksOfficeRuleView(
      await controlMutation(
        booksPath(organisationId, "office-rule"),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "office rule",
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
      await controlMutation(
        booksPath(organisationId, "archive", "release"),
        "POST",
        { release },
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "archive",
  );
}

/** A change of one entry: the answer is the entry that the change posted. */
async function postEntryChange(
  organisationId: string,
  path: readonly string[],
  body: object,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return valid(
    parseBooksEntryView(
      await controlMutation(
        booksPath(organisationId, ...path),
        "POST",
        body,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "entry",
  );
}

export function postManualEntry(
  organisationId: string,
  request: BooksManualEntryRequest,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(organisationId, ["entries"], request, idempotencyKey);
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
): Promise<LedgerEntry> {
  return postEntryChange(
    organisationId,
    ["bills", "pay"],
    request,
    idempotencyKey,
  );
}

export function reverseEntry(
  organisationId: string,
  entryId: string,
  memo: string,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(
    organisationId,
    ["entries", entryId, "reverse"],
    { memo },
    idempotencyKey,
  );
}

/** "No receipt": an expense with no document, with its payee and purpose. */
export function postNoReceipt(
  organisationId: string,
  request: BooksNoReceiptRequest,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(
    organisationId,
    ["no-receipt"],
    request,
    idempotencyKey,
  );
}

/** Saves an entry edited in place: its reversal and the corrected entry. */
export function correctEntry(
  organisationId: string,
  entryId: string,
  request: BooksCorrectionRequest,
  idempotencyKey: string,
): Promise<LedgerEntry> {
  return postEntryChange(
    organisationId,
    ["entries", entryId, "correct"],
    request,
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
      await controlMutation(
        booksPath(organisationId, "drafts", draftId, decision),
        "POST",
        body,
        undefined,
        { kind: "prepared", idempotencyKey },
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
 * Adds a fixed entry. With a contract file, the request goes as a form with
 * the file; the key makes a repeat answer the first fixed entry.
 */
export async function addFixedEntry(
  organisationId: string,
  request: BooksFixedEntryRequest,
  contract: File | null,
  idempotencyKey: string,
): Promise<LedgerFixedEntry> {
  const path = booksPath(organisationId, "fixed-entries");
  if (contract === null)
    return valid(
      parseLedgerFixedEntry(
        await controlMutation(path, "POST", request, undefined, {
          kind: "prepared",
          idempotencyKey,
        }),
      ),
      "fixed entry",
    );
  const form = new FormData();
  form.set("request", JSON.stringify(request));
  form.set("contract", contract);
  return valid(
    parseLedgerFixedEntry(await controlUpload(path, form, idempotencyKey)),
    "fixed entry",
  );
}

/** Ends a fixed entry: it posts nothing from `fromMonth` on. */
export async function endFixedEntry(
  organisationId: string,
  fixedEntryId: string,
  fromMonth: string,
  idempotencyKey: string,
): Promise<LedgerFixedEntry> {
  return valid(
    parseLedgerFixedEntry(
      await controlMutation(
        booksPath(organisationId, "fixed-entries", fixedEntryId, "end"),
        "POST",
        { fromMonth },
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "fixed entry",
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
      await controlMutation(
        booksPath(organisationId, "months", month, "fixed-entries"),
        "POST",
        {},
        undefined,
        { kind: "prepared", idempotencyKey },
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

/** The month close with the count of the safe; a refused close changed nothing. */
export async function closeMonth(
  organisationId: string,
  month: string,
  request: BooksMonthCloseRequest,
  idempotencyKey: string,
): Promise<BooksMonthCloseResult> {
  return valid(
    parseBooksMonthCloseResult(
      await controlMutation(
        booksPath(organisationId, "months", month, "close"),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "month close",
  );
}

/** Names a bank account or a card; the same name again changes nothing. */
export async function addStatementAccount(
  organisationId: string,
  request: BooksStatementAccountRequest,
  idempotencyKey: string,
): Promise<BooksStatementAccounts> {
  return valid(
    parseBooksStatementAccounts(
      await controlMutation(
        booksPath(organisationId, "statement-accounts"),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "statement accounts",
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
): Promise<BooksStatementAccounts> {
  return valid(
    parseBooksStatementAccounts(
      await controlMutation(
        booksPath(
          organisationId,
          "statement-accounts",
          subAccountCode,
          "holder",
        ),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "statement accounts",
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
): Promise<LedgerDraft> {
  return valid(
    parseBooksDraftView(
      await controlMutation(
        booksPath(organisationId, "statement-lines", lineId, "fee"),
        "POST",
        request,
        undefined,
        { kind: "prepared", idempotencyKey },
      ),
    ),
    "payout fee",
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
