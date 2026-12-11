import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  BOOKS_RECEIPT_CONTENT_TYPES,
  parseBooksCorrectionRequest,
  parseBooksDraftConfirmRequest,
  parseBooksDraftDismissRequest,
  parseBooksManualEntryRequest,
  parseBooksReverseRequest,
  parseBooksSetupRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { Result } from "@kiji-kinetics/kernel/result";
import { LEDGER_DOCUMENT_BYTE_LIMIT } from "@kiji-kinetics/ledger-contracts";
import { readImageForm } from "@kiji-kinetics/control/worker/image-form";

import {
  addReceipt,
  confirmBooksDraft,
  correctLedgerEntry,
  dismissBooksDraft,
  postManualEntry,
  readAccountLedger,
  readBooksDocument,
  readBooksDocumentFile,
  readBooksMonth,
  readBooksView,
  reverseLedgerEntry,
  setUpBooks,
  type BooksFailure,
} from "../../books";

/**
 * The books of the shop (Plan 110). Only an admin and the owner read or
 * change them:
 *
 *   GET  …/books                                  the state, the chart, the months
 *   POST …/books/setup                            the setup and the opening entry
 *   GET  …/books/months/<month>                   the trial balance and the entries
 *   GET  …/books/accounts/<code>/ledger/<month>   the account ledger
 *   POST …/books/entries                          a manual entry
 *   POST …/books/entries/<entryId>/reverse        the reversal of an entry
 *   POST …/books/entries/<entryId>/correct        the reversal and the corrected entry
 *   POST …/books/receipts                         Add a receipt: a file and its row that waits
 *   POST …/books/drafts/<draftId>/confirm         a waiting row, posted as the person confirms it
 *   POST …/books/drafts/<draftId>/dismiss         a waiting row set aside
 *   GET  …/books/documents/<documentId>           the facts of a document
 *   GET  …/books/documents/<documentId>/file      the file of a document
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

export function matchBooksControlRoute(
  pathname: string,
): BooksControlRoute | null {
  const match = BOOKS_PATH.exec(pathname);
  if (match?.[1] === undefined) return null;
  return {
    kind: "books",
    organisationIdRaw: decodeURIComponent(match[1]),
    rest: (match[2] ?? "")
      .split("/")
      .filter((part) => part !== "")
      .map(decodeURIComponent),
  };
}

export async function handleBooksControlRoute(
  request: Request,
  env: Env,
  route: BooksControlRoute,
): Promise<Response> {
  const [first, second, third, fourth] = route.rest;
  const mutation = request.method === "POST";
  if (!mutation && request.method !== "GET")
    return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    mutation,
  );
  if (!authorized.ok) return authorized.response;
  const scope = {
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  };
  const userId = authorized.authenticated.session.userId;
  const length = route.rest.length;
  if (!mutation) {
    if (length === 0) return answer(await readBooksView(scope));
    if (first === "months" && length === 2 && MONTH.test(second ?? ""))
      return answer(await readBooksMonth(scope, second!));
    if (
      first === "accounts" &&
      third === "ledger" &&
      length === 4 &&
      MONTH.test(fourth ?? "")
    )
      return answer(await readAccountLedger(scope, second!, fourth!));
    if (first === "documents" && DOCUMENT_ID.test(second ?? "")) {
      if (length === 2) return answer(await readBooksDocument(scope, second!));
      if (length === 3 && third === "file")
        return documentFile(await readBooksDocumentFile(scope, second!));
    }
    return controlError("not_found", 404);
  }
  if (first === "receipts" && length === 1) {
    const receipt = await readReceiptForm(request);
    if (receipt === null) return controlError("books_receipt_invalid", 422);
    return answer(await addReceipt(scope, { userId, ...receipt }));
  }
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("books_request_invalid", 422);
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
  // Each change carries the key of its request, so a repeat is safe.
  const requestKey = request.headers.get("idempotency-key");
  const keyed = requestKey !== null && REQUEST_KEY.test(requestKey);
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

/** The file of Add a receipt and its date: a photo or a PDF, at most 10 MB. */
async function readReceiptForm(request: Request) {
  const read = await readImageForm(request, {
    field: "file",
    maxBytes: LEDGER_DOCUMENT_BYTE_LIMIT,
    contentTypes: BOOKS_RECEIPT_CONTENT_TYPES,
  });
  const bookDate = read?.form.get("bookDate");
  const file = read?.form.get("file");
  if (
    read === null ||
    typeof bookDate !== "string" ||
    !DATE.test(bookDate) ||
    typeof file !== "object" ||
    file === null
  )
    return null;
  return {
    bookDate,
    file: {
      bytes: read.image.bytes,
      contentType: read.image.contentType,
      fileName: file.name.slice(0, 200),
    },
  };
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

function answer<T>(result: Result<T, BooksFailure>): Response {
  return result.ok
    ? controlJson(result.value)
    : controlError(result.error.code, result.error.status);
}
