import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { mailControlAuthority } from "@kiji-kinetics/area-inbox-contract/server/control-authority";
import type { BooksReceiptReadActor } from "../../actors/receipt-read";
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
  parseBooksReverseRequest,
  parseBooksSetupRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  LEDGER_DOCUMENT_BYTE_LIMIT,
  type LedgerDocumentQuery,
  type LedgerDraft,
} from "@kiji-kinetics/ledger-contracts";
import { readImageForm } from "@kiji-kinetics/control/worker/image-form";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { booksChanged } from "../../actors/books-collaboration-rooms";
import type { BooksScope } from "../../ledger-scope";

import {
  correctLedgerEntry,
  postManualEntry,
  readAccountLedger,
  readBooksMonth,
  readBooksView,
  reverseLedgerEntry,
  setUpBooks,
  type BooksFailure,
} from "../../books";
import {
  addReceipt,
  confirmBooksDraft,
  dismissBooksDraft,
  postNoReceipt,
  readBooksDocument,
  readBooksDocumentFile,
  searchBooksDocuments,
  type BooksMember,
} from "../../receipts";

/**
 * The books of the shop (Plan 110). Only an admin and the owner read or
 * change them; an operator may add a receipt, from the Register:
 *
 *   GET  …/books                                  the state, the chart, the months
 *   POST …/books/setup                            the setup and the opening entry
 *   GET  …/books/months/<month>                   the trial balance and the entries
 *   GET  …/books/accounts/<code>/ledger/<month>   the account ledger
 *   POST …/books/entries                          a manual entry
 *   POST …/books/entries/<entryId>/reverse        the reversal of an entry
 *   POST …/books/entries/<entryId>/correct        the reversal and the corrected entry
 *   POST …/books/receipts                         Add a receipt: a file, who paid, and its row that waits
 *   POST …/books/no-receipt                       "No receipt": an expense with no document
 *   POST …/books/drafts/<draftId>/confirm         a waiting row, posted as the person confirms it
 *   POST …/books/drafts/<draftId>/dismiss         a waiting row set aside
 *   GET  …/books/documents                        the documents by date, amount and counterparty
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
const AMOUNT = /^(0|[1-9][0-9]{0,14})$/u;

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
  // The room of the Books page lives in the Organisation actor (Plan 111).
  if (first === "socket" && route.rest.length === 1)
    return openBooksSocket(request, env, route);
  const mutation = request.method === "POST";
  if (!mutation && request.method !== "GET")
    return controlError("method_not_allowed", 405);
  // An operator sends a receipt from the Register; no file goes in a chat.
  const receipt = mutation && first === "receipts" && route.rest.length === 1;
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    receipt ? "operator" : "admin",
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
    return controlError("not_found", 404);
  }
  if (receipt) {
    const form = await readReceiptForm(request);
    if (form === null) return controlError("books_receipt_invalid", 422);
    const added = await addReceipt(scope, { member: await member(), ...form });
    if (added.ok) await startReceiptRead(env, authorized, added.value);
    return answer(added);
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

/**
 * The file of Add a receipt, its date and who paid (optional): a photo or a
 * PDF, at most 10 MB.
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
  const payer = BOOKS_PAID_BY.find((each) => each === paidBy) ?? null;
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
    paidBy: payer,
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

/**
 * Sous Chef reads the photo of a new receipt once (Plan 110, phase 5). The
 * Organisation actor starts the read and answers at once, so the row shows
 * now and fills when the read ends. A start that fails leaves the row for a
 * person: a photo never stops an expense.
 */
/**
 * The socket of the Books room: an admin or the owner, from the Portal's
 * origin. The Organisation actor checks the same again and holds the room.
 */
async function openBooksSocket(
  request: Request,
  env: Env,
  route: BooksControlRoute,
): Promise<Response> {
  const organisationId = parseOrganisationId(route.organisationIdRaw);
  if (!organisationId.ok) return controlError("not_found", 404);
  const authorized = await authorizeOrganisationSocket(
    request,
    env,
    organisationId.value,
    "admin",
  );
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: organisationId.value,
      now: Date.now(),
    });
    return await organisation.fetch(request);
  } catch {
    return controlError("books_unavailable", 503);
  }
}

async function startReceiptRead(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
  draft: LedgerDraft,
): Promise<void> {
  const documentId = draft.documentIds[0];
  if (documentId === undefined) return;
  try {
    const authority = await mailControlAuthority(authorized);
    if (authority === null) return;
    const organisation =
      await requireActiveOrganisationActor<BooksReceiptReadActor>({
        env,
        organisationId: authorized.organisationId,
        now: Date.now(),
      });
    await organisation.startBooksReceiptRead({
      organisationId: authorized.organisationId,
      draftId: draft.draftId,
      documentId,
      authority,
      controlSessionId: authorized.authenticated.session.controlSessionId,
    });
  } catch {
    // The row waits for a person.
  }
}
