import type { Env } from "@kiji-kinetics/kernel/env";
import {
  memberControlAuthority,
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { decodeSegment } from "@kiji-kinetics/control/worker/path-match";
import { requestBooksReceiptRead } from "../../actors/receipt-read";
import { changeBooksYearRoute, readBooksYearRoute } from "./books-year";
import { readBooksPaperRoute } from "./books-paper";
import { readBooksYearFilesRoute } from "./books-year-files";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  BOOKS_PAID_BY,
  BOOKS_RECEIPT_CONTENT_TYPES,
  parseBooksCorrectionRequest,
  parseBooksDraftConfirmRequest,
  parseBooksDraftDismissRequest,
  parseBooksManualEntryRequest,
  parseBooksNoReceiptRequest,
  parseBooksPayoutsRequest,
  parseBooksReceiptPostLimitRequest,
  parseBooksReverseRequest,
  parseBooksArchiveReleaseRequest,
  parseBooksBillPayRequest,
  parseBooksBillRequest,
  parseBooksSetupRequest,
  type BooksPayer,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import { parseBooksOfficeRuleRequest } from "@kiji-kinetics/area-books-contract/ui/office-rule";
import { parseBooksMonthCloseRequest } from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  parseBooksFixedEntryEndRequest,
  parseBooksFixedEntryRequest,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import {
  BOOKS_PAYOUT_PROVIDERS,
  parseBooksCardHolderRequest,
  parseBooksPayoutBankRequest,
  parseBooksPayrollRequest,
  parseBooksStatementColumns,
  parseBooksProviderFeeRequest,
  parseBooksStatementAccountRequest,
  type BooksPayrollRequest,
  type BooksStatementColumns,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  LEDGER_DOCUMENT_BYTE_LIMIT,
  type LedgerDocumentQuery,
  type LedgerDraft,
} from "@kiji-kinetics/ledger-contracts";
import { readImageForm } from "@kiji-kinetics/control/worker/image-form";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import { forwardRoomSocket } from "@kiji-kinetics/collaboration/worker/room-signal";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { booksChanged } from "../../actors/books-collaboration-rooms";
import { personActor, type BooksScope } from "../../ledger-scope";

import {
  correctLedgerEntry,
  postManualEntry,
  readAccountLedger,
  readBooksMonth,
  readBooksView,
  reverseLedgerEntry,
  setReceiptPostLimit,
  setUpBooks,
  type BooksFailure,
} from "../../books";
import { readBooksArchive, releaseBooksArchive } from "../../archive";
import {
  listBillSuppliers,
  payBills,
  postBill,
  readOpenItems,
} from "../../bills";
import {
  addFixedEntry,
  endFixedEntry,
  listFixedEntries,
  postMonthFixedEntries,
} from "../../fixed-entries";
import { adoptOfficeRule } from "../../office-rule";
import { postMonthPayouts } from "../../payouts";
import { readBooksMonthPack, type BooksMonthPackFile } from "../../month-pack";
import { postMonthStock } from "../../month-stock";
import { closeMonth, readMonthClose } from "../../month-close";
import { postPayroll } from "../../payroll";
import { BOOKS_CSV_BYTE_LIMIT } from "../../statement-files";
import {
  addLineReceipt,
  addStatementAccount,
  listStatementAccounts,
  postProviderFee,
  readStatement,
  setCardHolder,
  setPayoutBank,
  uploadStatement,
} from "../../statements";
import {
  addReceipt,
  confirmBooksDraft,
  type BooksReceiptFile,
  dismissBooksDraft,
  postNoReceipt,
  readBooksDocument,
  readBooksDocumentFile,
  searchBooksDocuments,
  type BooksMember,
} from "../../receipts";

/**
 * The books of the shop (Plan 110). Only an admin and the owner read or
 * change them; an operator may add a receipt, from the Register; the archive
 * is the owner's:
 *
 *   GET  …/books                                  the state, the chart, the months
 *   POST …/books/setup                            the setup and the opening entry
 *   GET  …/books/months/<month>                   the trial balance and the entries
 *   GET  …/books/months/<month>/pack              the pack of the month, a ZIP file
 *   POST …/books/months/<month>/stock             the month-end stock: its list and its entries
 *   GET  …/books/months/<month>/close             the checks of the month close and the entries that it posts
 *   POST …/books/months/<month>/close             the month close, with the count of the safe
 *   GET  …/books/archive                          the archive: each month and the owner's answer
 *   POST …/books/archive/release                  the owner's answer after the archive download
 *   GET  …/books/accounts/<code>/ledger/<month>   the account ledger
 *   GET, POST …/books/years…, POST …/books/assets…   the year end: `books-year.ts`
 *   GET  …/books/paper/<key>                      a blank form of the tax office: `books-paper.ts`
 *   GET  …/books/years/<year>/files…              the e-Tax files of a year: `books-year-files.ts`
 *   POST …/books/entries                          a manual entry
 *   POST …/books/entries/<entryId>/reverse        the reversal of an entry
 *   POST …/books/entries/<entryId>/correct        the reversal and the corrected entry
 *   POST …/books/receipts                         Add a receipt: a file, who paid, and its row that waits
 *   POST …/books/no-receipt                       "No receipt": an expense with no document
 *   POST …/books/receipt-post-limit               the limit under which a receipt posts by itself (D4)
 *   POST …/books/office-rule                      the office rule of the receipt photos, a new version
 *   POST …/books/payouts                          the payouts that arrived in a month, posted
 *   GET  …/books/fixed-entries                    the fixed entries: rent, insurance, subscriptions, loans
 *   POST …/books/fixed-entries                    a new fixed entry, with its contract file (a form) or none (JSON)
 *   POST …/books/fixed-entries/<id>/end           the end of a fixed entry from a month on
 *   POST …/books/months/<month>/fixed-entries     the fixed entries of a month that has ended, posted
 *   POST …/books/bills                            a supplier's bill with no file, on account
 *   POST …/books/bills/pay                        Pay: open bills of one supplier, paid in full, which it clears
 *   GET  …/books/suppliers                        the suppliers, each with its lots that a bill can pay for
 *   GET  …/books/open-items                       the open lines of an account (買掛金 by default)
 *   POST …/books/drafts/<draftId>/confirm         a waiting row, posted as the person confirms it
 *   POST …/books/drafts/<draftId>/dismiss         a waiting row set aside
 *   GET  …/books/documents                        the documents by date, amount and counterparty
 *   GET  …/books/documents/<documentId>           the facts of a document
 *   GET  …/books/documents/<documentId>/file      the file of a document
 *   GET  …/books/statement-accounts               the bank accounts and cards of the shop
 *   POST …/books/statement-accounts               a new bank account or card
 *   POST …/books/statement-accounts/<sub>/holder  the holder of a card, whom Sous Chef asks for a missing receipt
 *   POST …/books/payout-banks/<provider>          the bank account that a provider's payouts reach
 *   GET  …/books/statements/<sub>/<month>         the statement of an account for a month, line by line
 *   POST …/books/statements/<sub>/<month>         a statement file (a form, with the column map when Pantry asks)
 *   POST …/books/statement-lines/<lineId>/fee     the fee of a KOMOJU or GMO payout line, posted
 *   POST …/books/statement-lines/<lineId>/receipt the receipt of a bank or card line, kept with its row
 *   POST …/books/payroll                          a payroll file: one entry for each pay run
 *
 * A manual entry takes the idempotency key of its request as its source, so a
 * second send posts nothing. A receipt's file is its key, and a waiting row
 * carries the version that the page showed.
 */

export type BooksControlRoute = Readonly<{
  kind: "books";
  organisationIdRaw: string;
  rest: readonly string[];
}>;

const BOOKS_PATH = /^\/v1\/control\/organisations\/([^/]+)\/books(\/.*)?$/u;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const REQUEST_KEY = /^[A-Za-z0-9_-]{8,120}$/u;
const DATE = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u;
const DRAFT_ID = /^drf_[0-9a-f]{32}$/u;
const DOCUMENT_ID = /^doc_[0-9a-f]{32}$/u;
const AMOUNT = /^(0|[1-9][0-9]{0,14})$/u;
const CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const SUPPLIER_ID = /^[A-Za-z0-9_.:-]{1,256}$/u;
const FIXED_ENTRY_ID = /^fix_[0-9a-f]{32}$/u;
const LINE_ID = /^stl_[0-9a-f]{32}$/u;
/** The types that a browser gives a CSV file. */
const CSV_TYPES = [
  "text/csv",
  "application/csv",
  "application/vnd.ms-excel",
  "text/plain",
  "text/comma-separated-values",
  "",
] as const;

export function matchBooksControlRoute(
  pathname: string,
): BooksControlRoute | null {
  const match = BOOKS_PATH.exec(pathname);
  if (match?.[1] === undefined) return null;
  const segments = [
    match[1],
    ...(match[2] ?? "").split("/").filter((part) => part !== ""),
  ].map(decodeSegment);
  // A segment that does not decode, such as "%E0", matches no route.
  if (segments.includes("")) return null;
  return {
    kind: "books",
    organisationIdRaw: segments[0]!,
    rest: segments.slice(1),
  };
}

export async function handleBooksControlRoute(
  request: Request,
  env: Env,
  route: BooksControlRoute,
): Promise<Response> {
  const [first, second, third, fourth] = route.rest;
  // The room of the Books page lives in the Organisation actor (Plan 111).
  if (first === "socket" && route.rest.length === 1) {
    const organisationId = parseOrganisationId(route.organisationIdRaw);
    // The socket of the Books room: an admin or the owner (Plan 111).
    return organisationId.ok
      ? forwardRoomSocket(
          request,
          env,
          organisationId.value,
          "admin",
          "books_unavailable",
        )
      : controlError("not_found", 404);
  }
  const mutation = request.method === "POST";
  if (!mutation && request.method !== "GET")
    return controlError("method_not_allowed", 405);
  // An operator sends a receipt from the Register; no file goes in a chat.
  const receipt = mutation && first === "receipts" && route.rest.length === 1;
  // The archive of an archived Organisation is the owner's (ORG-01).
  const archive = first === "archive";
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    receipt ? "operator" : archive ? "owner" : "admin",
    mutation,
  );
  if (!authorized.ok) return authorized.response;
  const scope: BooksScope = {
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    changed: (month) => booksChanged(env, authorized.executionScope, month),
  };
  const userId = authorized.authenticated.session.userId;
  const member = async (): Promise<BooksMember> => ({
    userId,
    isOwner: authorized.membership.role === "owner",
    name: (await resolveUser({ db: env.DB, userId }))?.displayName ?? "",
  });
  const length = route.rest.length;
  const reach = {
    env,
    db: scope.db,
    organisationId: authorized.organisationId,
  };
  if (!mutation) {
    if (length === 0) return answer(await readBooksView(scope));
    if (first === "suppliers" && length === 1)
      return answer(await listBillSuppliers(reach));
    if (first === "fixed-entries" && length === 1)
      return answer(await listFixedEntries(scope));
    if (first === "statement-accounts" && length === 1)
      return answer(await listStatementAccounts(scope));
    if (
      first === "statements" &&
      length === 3 &&
      CODE.test(second ?? "") &&
      MONTH.test(third ?? "")
    )
      return answer(
        await readStatement(scope, { subAccountCode: second!, month: third! }),
      );
    if (first === "open-items" && length === 1) {
      const query = openItemQuery(new URL(request.url).searchParams);
      return query === null
        ? controlError("books_request_invalid", 422)
        : answer(await readOpenItems(scope, query));
    }
    if (archive && length === 1) return answer(await readBooksArchive(scope));
    if (first === "months" && length === 2 && MONTH.test(second ?? ""))
      return answer(await readBooksMonth(scope, second!));
    if (
      first === "months" &&
      length === 3 &&
      third === "pack" &&
      MONTH.test(second ?? "")
    )
      return packFile(
        await readBooksMonthPack(scope, {
          month: second!,
          env,
          now: Date.now(),
        }),
      );
    if (
      first === "months" &&
      length === 3 &&
      third === "close" &&
      MONTH.test(second ?? "")
    )
      return answer(
        await readMonthClose(
          { ...scope, env },
          { month: second!, now: Date.now() },
        ),
      );
    if (
      first === "accounts" &&
      third === "ledger" &&
      length === 4 &&
      MONTH.test(fourth ?? "")
    )
      return answer(await readAccountLedger(scope, second!, fourth!));
    if (first === "documents" && length === 1) {
      const query = documentQuery(new URL(request.url).searchParams);
      return query === null
        ? controlError("books_request_invalid", 422)
        : answer(await searchBooksDocuments(scope, query));
    }
    if (first === "documents" && DOCUMENT_ID.test(second ?? "")) {
      if (length === 2) return answer(await readBooksDocument(scope, second!));
      if (length === 3 && third === "file")
        return documentFile(await readBooksDocumentFile(scope, second!));
    }
    const paper = await readBooksPaperRoute(route.rest);
    if (paper !== null) return paper;
    const yearFiles = await readBooksYearFilesRoute(scope, route.rest);
    if (yearFiles !== null) return yearFiles;
    const yearRead = await readBooksYearRoute(scope, route.rest);
    return yearRead === null
      ? controlError("not_found", 404)
      : answer(yearRead);
  }
  if (receipt) {
    const form = await readReceiptForm(request);
    if (form === null) return controlError("books_receipt_invalid", 422);
    const added = await addReceipt(scope, {
      member: await member(),
      ...form,
      env,
    });
    // The read fills the row; a supplier's bill still waits for a person,
    // who can name its lots.
    if (added.ok) await startReceiptRead(env, authorized, added.value);
    return answer(added);
  }
  // A statement file, a payroll file and the receipt of a statement line
  // are forms; each keeps its file as a document of the books.
  if (
    first === "statements" &&
    length === 3 &&
    CODE.test(second ?? "") &&
    MONTH.test(third ?? "")
  ) {
    const form = await readCsvForm(request, "columns", parseColumns);
    if (form === null) return controlError("books_request_invalid", 422);
    return answer(
      await uploadStatement(
        { ...scope, env, execution: authorized.executionScope },
        {
          userId,
          subAccountCode: second!,
          month: third!,
          file: form.file,
          columns: form.fields,
          now: Date.now(),
        },
      ),
    );
  }
  if (first === "payroll" && length === 1) {
    const form = await readCsvForm(request, "request", parsePayroll);
    if (form === null || form.fields === null)
      return controlError("books_request_invalid", 422);
    return answer(
      await postPayroll(scope, {
        userId,
        file: form.file,
        request: form.fields,
      }),
    );
  }
  if (
    first === "statement-lines" &&
    LINE_ID.test(second ?? "") &&
    third === "receipt" &&
    length === 3
  ) {
    const form = await readImageForm(request, {
      field: "file",
      maxBytes: LEDGER_DOCUMENT_BYTE_LIMIT,
      contentTypes: BOOKS_RECEIPT_CONTENT_TYPES,
    });
    const file = form?.form.get("file");
    if (form === null || typeof file !== "object" || file === null)
      return controlError("books_receipt_invalid", 422);
    return answer(
      await addLineReceipt(scope, {
        userId,
        lineId: second!,
        file: {
          bytes: form.image.bytes,
          contentType: form.image.contentType,
          fileName: file.name.slice(0, 200),
        },
      }),
    );
  }
  // Each change carries the key of its request, so a repeat is safe.
  const requestKey = request.headers.get("idempotency-key");
  const keyed = requestKey !== null && REQUEST_KEY.test(requestKey);
  // A fixed entry with its contract file is a form; with none, JSON.
  if (
    first === "fixed-entries" &&
    length === 1 &&
    request.headers.get("content-type")?.startsWith("multipart/form-data")
  ) {
    const form = await readFixedEntryForm(request);
    if (form === null || !keyed)
      return controlError("books_request_invalid", 422);
    return answer(
      await addFixedEntry(scope, {
        userId,
        requestKey: `form:${requestKey!}`,
        ...form,
      }),
    );
  }
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("books_request_invalid", 422);
  // The year end (Plan 113): the assets, the write-off and the year close.
  const yearChange = await changeBooksYearRoute(scope, {
    rest: route.rest,
    body: body.value,
    userId,
    requestKey: keyed ? requestKey : null,
  });
  if (yearChange === "invalid")
    return controlError("books_request_invalid", 422);
  if (yearChange !== null) return answer(yearChange);
  if (first === "setup" && length === 1) {
    const setup = parseBooksSetupRequest(body.value);
    if (!setup.ok) return controlError("books_request_invalid", 422);
    return answer(
      await setUpBooks(scope, {
        userId,
        request: setup.value,
        now: Date.now(),
      }),
    );
  }
  // The month close (phase 7): the checks, then the entries of the close
  // and the close; a refused close changes nothing.
  if (
    first === "months" &&
    length === 3 &&
    third === "close" &&
    MONTH.test(second ?? "")
  ) {
    const close = parseBooksMonthCloseRequest(body.value);
    if (!close.ok) return controlError("books_request_invalid", 422);
    return answer(
      await closeMonth(
        { ...scope, env },
        {
          month: second!,
          userId,
          now: Date.now(),
          request: close.value,
        },
      ),
    );
  }
  // The stock of a month that has ended (phase 3); the month close posts
  // it too. A second post writes nothing.
  if (
    first === "months" &&
    length === 3 &&
    third === "stock" &&
    MONTH.test(second ?? "")
  )
    return answer(
      await postMonthStock(scope, {
        month: second!,
        env,
        actor: personActor(userId),
        now: Date.now(),
      }),
    );
  if (archive && second === "release" && length === 2) {
    const release = parseBooksArchiveReleaseRequest(body.value);
    if (!release.ok) return controlError("books_request_invalid", 422);
    return answer(
      await releaseBooksArchive(scope, {
        userId,
        release: release.value.release,
        now: Date.now(),
      }),
    );
  }
  if (first === "receipt-post-limit" && length === 1) {
    const limit = parseBooksReceiptPostLimitRequest(body.value);
    if (!limit.ok) return controlError("books_request_invalid", 422);
    return answer(
      await setReceiptPostLimit(scope, limit.value.receiptPostLimit),
    );
  }
  if (first === "office-rule" && length === 1) {
    const rule = parseBooksOfficeRuleRequest(body.value);
    if (!rule.ok) return controlError("books_request_invalid", 422);
    return answer(
      await adoptOfficeRule(scope, {
        userId,
        request: rule.value,
        now: Date.now(),
      }),
    );
  }
  // A payout is its own key: a second post writes nothing.
  if (first === "payouts" && length === 1) {
    const payouts = parseBooksPayoutsRequest(body.value);
    if (!payouts.ok) return controlError("books_request_invalid", 422);
    return answer(
      await postMonthPayouts(
        { ...scope, env },
        { userId, month: payouts.value.month },
      ),
    );
  }
  if (first === "statement-accounts" && length === 1) {
    const account = parseBooksStatementAccountRequest(body.value);
    if (!account.ok) return controlError("books_request_invalid", 422);
    return answer(
      await addStatementAccount(scope, { userId, request: account.value }),
    );
  }
  if (first === "payout-banks" && length === 2) {
    const provider = BOOKS_PAYOUT_PROVIDERS.find((each) => each === second);
    const bank = parseBooksPayoutBankRequest(body.value);
    if (provider === undefined || !bank.ok)
      return controlError("books_request_invalid", 422);
    return answer(
      await setPayoutBank(scope, {
        userId,
        provider,
        request: bank.value,
        now: Date.now(),
      }),
    );
  }
  if (
    first === "statement-accounts" &&
    CODE.test(second ?? "") &&
    third === "holder" &&
    length === 3
  ) {
    const holder = parseBooksCardHolderRequest(body.value);
    if (!holder.ok) return controlError("books_request_invalid", 422);
    return answer(
      await setCardHolder(scope, {
        userId,
        subAccountCode: second!,
        request: holder.value,
        now: Date.now(),
      }),
    );
  }
  if (
    first === "statement-lines" &&
    LINE_ID.test(second ?? "") &&
    third === "fee" &&
    length === 3
  ) {
    const fee = parseBooksProviderFeeRequest(body.value);
    if (!fee.ok) return controlError("books_request_invalid", 422);
    return answer(
      await postProviderFee(scope, {
        userId,
        lineId: second!,
        request: fee.value,
      }),
    );
  }
  if (first === "fixed-entries" && length === 1) {
    const fixed = parseBooksFixedEntryRequest(body.value);
    if (!fixed.ok || !keyed) return controlError("books_request_invalid", 422);
    return answer(
      await addFixedEntry(scope, {
        userId,
        requestKey: `form:${requestKey!}`,
        request: fixed.value,
        contract: null,
      }),
    );
  }
  if (
    first === "fixed-entries" &&
    FIXED_ENTRY_ID.test(second ?? "") &&
    third === "end" &&
    length === 3
  ) {
    const end = parseBooksFixedEntryEndRequest(body.value);
    if (!end.ok) return controlError("books_request_invalid", 422);
    return answer(
      await endFixedEntry(scope, {
        userId,
        fixedEntryId: second!,
        fromMonth: end.value.fromMonth,
      }),
    );
  }
  // Each fixed entry of a month is its own key: a second post writes nothing.
  if (
    first === "months" &&
    MONTH.test(second ?? "") &&
    third === "fixed-entries" &&
    length === 3
  )
    return answer(
      await postMonthFixedEntries(scope, { userId, month: second! }),
    );
  if (first === "entries" && length === 1) {
    const entry = parseBooksManualEntryRequest(body.value);
    if (!entry.ok || !keyed) return controlError("books_request_invalid", 422);
    return answer(
      await postManualEntry(scope, {
        userId,
        requestKey: requestKey!,
        request: entry.value,
      }),
    );
  }
  if (first === "bills" && length === 1) {
    const bill = parseBooksBillRequest(body.value);
    if (!bill.ok || !keyed) return controlError("books_request_invalid", 422);
    return answer(
      await postBill(scope, {
        reach,
        userId,
        requestKey: requestKey!,
        request: bill.value,
      }),
    );
  }
  if (first === "bills" && second === "pay" && length === 2) {
    const pay = parseBooksBillPayRequest(body.value);
    if (!pay.ok || !keyed) return controlError("books_request_invalid", 422);
    return answer(
      await payBills(scope, {
        userId,
        requestKey: `pay:${requestKey!}`,
        request: pay.value,
      }),
    );
  }
  if (first === "no-receipt" && length === 1) {
    const expense = parseBooksNoReceiptRequest(body.value);
    if (!expense.ok || !keyed)
      return controlError("books_request_invalid", 422);
    return answer(
      await postNoReceipt(scope, {
        member: await member(),
        requestKey: requestKey!,
        request: expense.value,
      }),
    );
  }
  if (first === "entries" && third === "reverse" && length === 3) {
    const reverse = parseBooksReverseRequest(body.value);
    if (!reverse.ok || !keyed)
      return controlError("books_request_invalid", 422);
    return answer(
      await reverseLedgerEntry(scope, {
        userId,
        entryId: second!,
        memo: reverse.value.memo,
        requestKey: `form:${requestKey!}`,
      }),
    );
  }
  if (first === "drafts" && DRAFT_ID.test(second ?? "") && length === 3) {
    if (third === "confirm") {
      const confirm = parseBooksDraftConfirmRequest(body.value);
      if (!confirm.ok) return controlError("books_request_invalid", 422);
      return answer(
        await confirmBooksDraft(scope, {
          userId,
          draftId: second!,
          request: confirm.value,
          env,
        }),
      );
    }
    if (third === "dismiss") {
      const dismiss = parseBooksDraftDismissRequest(body.value);
      if (!dismiss.ok) return controlError("books_request_invalid", 422);
      return answer(
        await dismissBooksDraft(scope, {
          userId,
          draftId: second!,
          request: dismiss.value,
        }),
      );
    }
  }
  if (first === "entries" && third === "correct" && length === 3) {
    const correction = parseBooksCorrectionRequest(body.value);
    if (!correction.ok || !keyed)
      return controlError("books_request_invalid", 422);
    return answer(
      await correctLedgerEntry(scope, {
        userId,
        entryId: second!,
        requestKey: `form:${requestKey!}`,
        request: correction.value,
      }),
    );
  }
  return controlError("not_found", 404);
}

/** The search of the documents in the query, or null when it is not valid. */
function documentQuery(params: URLSearchParams): LedgerDocumentQuery | null {
  const query: Record<string, string | number> = {};
  for (const name of ["from", "to"] as const) {
    const value = params.get(name);
    if (value === null) continue;
    if (!DATE.test(value)) return null;
    query[name] = value;
  }
  for (const name of ["minAmount", "maxAmount"] as const) {
    const value = params.get(name);
    if (value === null) continue;
    if (!AMOUNT.test(value)) return null;
    query[name] = Number(value);
  }
  const counterparty = params.get("counterparty");
  if (counterparty !== null) {
    if (counterparty.length === 0 || counterparty.length > 120) return null;
    query["counterparty"] = counterparty;
  }
  return query;
}

/** The query of the open items: an account, a sub-account and a date. */
function openItemQuery(params: URLSearchParams) {
  const query: Record<string, string> = {};
  for (const name of ["accountCode", "subAccountCode"] as const) {
    const value = params.get(name);
    if (value === null) continue;
    if (!CODE.test(value)) return null;
    query[name] = value;
  }
  const date = params.get("date");
  if (date !== null) {
    if (!DATE.test(date)) return null;
    query["date"] = date;
  }
  return query;
}

/**
 * The file of Add a receipt, its date and who paid (optional): a photo or a
 * PDF, at most 10 MB. A bill on account names its supplier.
 */
async function readReceiptForm(request: Request) {
  const read = await readImageForm(request, {
    field: "file",
    maxBytes: LEDGER_DOCUMENT_BYTE_LIMIT,
    contentTypes: BOOKS_RECEIPT_CONTENT_TYPES,
  });
  const bookDate = read?.form.get("bookDate");
  const file = read?.form.get("file");
  const paidBy = read?.form.get("paidBy") ?? null;
  const supplierId = read?.form.get("supplierId") ?? null;
  const cardCode = read?.form.get("cardCode") ?? null;
  const known = BOOKS_PAID_BY.find((each) => each === paidBy) ?? null;
  const payer: BooksPayer | null =
    known === null
      ? null
      : known === "card"
        ? cardCode === null
          ? { paidBy: known }
          : typeof cardCode === "string" && CODE.test(cardCode)
            ? { paidBy: known, cardCode }
            : null
        : known !== "on_account"
          ? { paidBy: known }
          : typeof supplierId === "string" && SUPPLIER_ID.test(supplierId)
            ? { paidBy: known, supplierId }
            : null;
  if (
    read === null ||
    typeof bookDate !== "string" ||
    !DATE.test(bookDate) ||
    typeof file !== "object" ||
    file === null ||
    (paidBy !== null && payer === null)
  )
    return null;
  return {
    bookDate,
    payer,
    file: {
      bytes: read.image.bytes,
      contentType: read.image.contentType,
      fileName: file.name.slice(0, 200),
    },
  };
}

/**
 * The form of a new fixed entry with its contract file: the request as JSON
 * in `request`, and a PDF or a photo of at most 10 MB in `contract`.
 */
async function readFixedEntryForm(request: Request): Promise<Readonly<{
  request: BooksFixedEntryRequest;
  contract: BooksReceiptFile;
}> | null> {
  const read = await readImageForm(request, {
    field: "contract",
    maxBytes: LEDGER_DOCUMENT_BYTE_LIMIT,
    contentTypes: BOOKS_RECEIPT_CONTENT_TYPES,
  });
  const fields = read?.form.get("request");
  const file = read?.form.get("contract");
  if (read === null || typeof fields !== "string" || typeof file !== "object")
    return null;
  let json: unknown;
  try {
    json = JSON.parse(fields);
  } catch {
    return null;
  }
  const parsed = parseBooksFixedEntryRequest(json);
  return parsed.ok && file !== null
    ? {
        request: parsed.value,
        contract: {
          bytes: read.image.bytes,
          contentType: read.image.contentType,
          fileName: file.name.slice(0, 200),
        },
      }
    : null;
}

/**
 * A form with a CSV file of at most 2 MB in `file` and, in `field`, an
 * optional JSON value that `parse` reads (null when the form has none).
 * The file is kept as `text/csv`, whatever type the browser gave it.
 */
async function readCsvForm<T>(
  request: Request,
  field: string,
  parse: (value: unknown) => T | null,
): Promise<Readonly<{ file: BooksReceiptFile; fields: T | null }> | null> {
  const read = await readImageForm(request, {
    field: "file",
    maxBytes: BOOKS_CSV_BYTE_LIMIT,
    contentTypes: CSV_TYPES,
  });
  const file = read?.form.get("file");
  if (read === null || typeof file !== "object" || file === null) return null;
  const raw = read.form.get(field);
  let fields: T | null = null;
  if (typeof raw === "string" && raw !== "") {
    try {
      fields = parse(JSON.parse(raw));
    } catch {
      return null;
    }
    if (fields === null) return null;
  }
  return {
    file: {
      bytes: read.image.bytes,
      contentType: "text/csv",
      fileName: file.name.slice(0, 200),
    },
    fields,
  };
}

function parseColumns(value: unknown): BooksStatementColumns | null {
  const parsed = parseBooksStatementColumns(value);
  return parsed.ok ? parsed.value : null;
}

function parsePayroll(value: unknown): BooksPayrollRequest | null {
  const parsed = parseBooksPayrollRequest(value);
  return parsed.ok ? parsed.value : null;
}

/**
 * The bytes of a document for the page, which shows them from a blob. The
 * browser never renders the answer by itself: it is an attachment with no
 * sniffing.
 */
function documentFile(result: Result<Response, BooksFailure>): Response {
  if (!result.ok) return controlError(result.error.code, result.error.status);
  return new Response(result.value.body, {
    headers: {
      "content-type":
        result.value.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": "attachment",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=3600",
    },
  });
}

/**
 * The pack of a month as a download. The ZIP file streams: a refusal answers
 * before the first byte, and a document that the engine cannot give stops
 * the stream, so the browser keeps no archive that looks whole.
 */
function packFile(result: Result<BooksMonthPackFile, BooksFailure>): Response {
  if (!result.ok) return controlError(result.error.code, result.error.status);
  return new Response(result.value.body, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${result.value.fileName}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}

function answer<T>(result: Result<T, BooksFailure>): Response {
  return result.ok
    ? controlJson(result.value)
    : controlError(result.error.code, result.error.status);
}

/**
 * Sous Chef reads the photo of a new receipt once (Plan 110, phase 5). The
 * Organisation actor starts the read and answers at once, so the row shows
 * now and fills when the read ends. A start that fails leaves the row for a
 * person: a photo never stops an expense.
 */
async function startReceiptRead(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
  draft: LedgerDraft,
): Promise<void> {
  const authority = await memberControlAuthority(authorized).catch(() => null);
  if (authority === null) return;
  await requestBooksReceiptRead(env, {
    organisationId: authorized.organisationId,
    draftId: draft.draftId,
    documentIds: draft.documentIds,
    authority,
    controlSessionId: authorized.authenticated.session.controlSessionId,
  });
}
