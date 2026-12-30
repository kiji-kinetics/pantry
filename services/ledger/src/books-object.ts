// One SQLite Durable Object for each set of books (Plan 110). It is the only
// writer of its books. It has no alarm and no timer, and its constructor
// writes nothing: the tables exist only after the provision of the books.
import { DurableObject } from "cloudflare:workers";

import {
  LEDGER_API_SCOPES,
  LEDGER_DOCUMENT_BYTE_LIMIT,
  LEDGER_DOCUMENT_KINDS,
  LEDGER_ERROR_STATUS,
  LEDGER_ROUTES,
  parseAddLedgerAccount,
  parseAddLedgerFixedAsset,
  parseAddLedgerFixedEntry,
  parseCloseLedgerYear,
  parsePostLedgerDepreciation,
  parseRetireLedgerFixedAsset,
  parseEndLedgerFixedEntry,
  parsePostLedgerFixedEntries,
  parseAddLedgerSubAccount,
  parseCloseLedgerPeriod,
  parseBeginLedgerClose,
  parseFinishLedgerClose,
  parseStopLedgerClose,
  parseConfirmLedgerDraft,
  parseCreateLedgerDraft,
  parseDismissLedgerDraft,
  parseLedgerRoute,
  parseLinkLedgerClearing,
  parseLinkLedgerDocument,
  parsePostLedgerEntry,
  parseProvisionLedgerBooks,
  parseRenameLedgerAccount,
  parseReverseLedgerEntry,
  parseCorrectLedgerEntry,
  parseReviseLedgerDraft,
  parseSetUpLedgerBooks,
  parseSetLedgerStatementAccount,
  parseAddLedgerStatementLines,
  parseLinkLedgerStatementMatch,
  ledgerDocumentId,
  type LedgerActor,
  type LedgerDocumentKind,
  type LedgerDocumentQuery,
  type LedgerRefusal,
  type LedgerRoute,
} from "@kiji-kinetics/ledger-contracts";
import { ledgerAppInstallationId } from "@kiji-kinetics/ledger-client";
import type { ContractDecodeResult } from "@kiji-kinetics/contract-schema";
import { sha256Hex } from "@kiji-kinetics/std";

import { authorize, bearerToken } from "./access.ts";
import { LedgerBooksStore, refused, type LedgerOutcome } from "./books.ts";
import { countChange } from "./books-rows.ts";
import { requestDigest } from "./digest.ts";
import { listWaitingDrafts, readDraft } from "./drafts.ts";
import {
  documentPrefix,
  documentVersionRefusal,
  eraseDocumentFiles,
  insertDocument,
  readDocument,
  searchDocuments,
  type LedgerBucket,
} from "./documents.ts";
import { exportBooksPage } from "./export.ts";
import { imagePixelCount } from "./image-size.ts";
import { monthPack } from "./month-pack.ts";
import {
  LEDGER_MIGRATIONS,
  migrateBooks,
  type LedgerMigration,
} from "./migrations.ts";
import { accountLedger, trialBalance } from "./reports.ts";

export type LedgerEnv = Readonly<{
  LEDGER_BOOKS: DurableObjectNamespace<LedgerBooksDO>;
  LEDGER_SERVICE_TOKEN: string;
  /** The evidence files of every set of books. */
  BUCKET: LedgerBucket;
}>;

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const DATE = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u;
const AMOUNT = /^(0|[1-9][0-9]{0,14})$/u;
const CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
/** The id of a statement line. */
const LINE_ID = /^[A-Za-z0-9_-]{1,64}$/u;
/** The line after which a page of open items starts: `<entry id>:<line no>`. */
const OPEN_ITEM_CURSOR = /^[A-Za-z0-9_-]{1,64}:[1-9][0-9]{0,5}$/u;
const ERASE_ROUNDS = 3;

export class LedgerBooksDO extends DurableObject<LedgerEnv> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = parseLedgerRoute(request.method, url.pathname);
    if (route === undefined)
      return refusal({ code: "request_invalid", message: "No such route" });
    const store = new LedgerBooksStore(this.ctx.storage, route.booksId, {
      now: () => this.now(),
      newId: (prefix) => `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`,
    });
    const authorized = await authorize({
      token: bearerToken(request),
      operatorToken: this.env.LEDGER_SERVICE_TOKEN,
      booksId: route.booksId,
      access: LEDGER_ROUTES[route.kind].access,
      installation: (id) => store.installation(id),
    });
    if (!authorized.ok) return refusal(authorized.refusal);
    if (route.kind === "erase_books") return this.#erase(route, store);
    if (route.kind === "provision_books") {
      const provisioned = await this.#provision(request, route, store);
      if (store.lifeRefusal() === undefined) this.#migrate();
      return provisioned;
    }
    // A first check for the reads. Each change checks again inside its own
    // transaction, because the body is read after this point.
    const closed = store.lifeRefusal();
    if (closed !== undefined) return refusal(closed);
    this.#migrate();
    return this.#route(request, url, route, store);
  }

  /** True once this instance found its books at the last version. */
  #migrated = false;

  /** Brings the books to the last version, once for each instance. */
  #migrate(): void {
    if (this.#migrated) return;
    migrateBooks(this.ctx.storage, this.migrations());
    this.#migrated = true;
  }

  /** The migration steps of the books; a test Worker adds its own. */
  protected migrations(): readonly LedgerMigration[] {
    return LEDGER_MIGRATIONS;
  }

  /** The clock of every timestamp; a test Worker may fix it. */
  protected now(): string {
    return new Date().toISOString();
  }

  /** The files of the books; a test Worker makes its list slow. */
  protected bucket(): LedgerBucket {
    return this.env.BUCKET;
  }

  async #provision(
    request: Request,
    route: LedgerRoute,
    store: LedgerBooksStore,
  ) {
    const body = await readBody(request, parseProvisionLedgerBooks);
    if (!body.ok) return refusal(body.refusal);
    const installationId = await ledgerAppInstallationId(
      body.value.appId,
      route.booksId,
    );
    return answer(
      store.provision(body.value, installationId, LEDGER_API_SCOPES),
    );
  }

  /**
   * The end of the books, in two steps around the outside I/O of R2:
   * `erasing` first, then the files page by page, then one transaction drops
   * the tables and keeps the tombstone. A repeat goes on from where the
   * erase stands, and after the end it answers the first result.
   */
  async #erase(route: LedgerRoute, store: LedgerBooksStore) {
    const begun = store.beginErase();
    if (!begun.ok) return refusal(begun.refusal);
    const bucket = this.bucket();
    let step = begun.value;
    // A file that a stopped add_document left goes too, also after the end.
    for (let round = 0; round < ERASE_ROUNDS; round += 1) {
      const erased = await eraseDocumentFiles(bucket, route.booksId);
      if (step.state === "erasing") store.countErasedFiles(erased);
      const left = await bucket.list({
        prefix: documentPrefix(route.booksId),
        limit: 1,
      });
      if (step.state === "erased") break;
      if (left.objects.length > 0) continue;
      const finished = store.finishErase(true);
      if (!finished.ok) return refusal(finished.refusal);
      step = finished.value;
      break;
    }
    if (step.state !== "erased")
      return refusal({
        code: "books_erasing",
        message: "Files of the books remain; send the erase again",
      });
    return json(200, {
      booksId: route.booksId,
      erasedFiles: step.erasedFiles,
      erasedAt: step.erasedAt,
    });
  }

  async #route(
    request: Request,
    url: URL,
    route: LedgerRoute,
    store: LedgerBooksStore,
  ): Promise<Response> {
    const sql = this.ctx.storage.sql;
    switch (route.kind) {
      case "read_books":
        return json(200, store.readState());
      case "set_up_books":
        return answer(
          await withBody(request, parseSetUpLedgerBooks, (body, digest) =>
            store.setUp(body, digest),
          ),
        );
      case "add_account":
        return answer(
          await withBody(request, parseAddLedgerAccount, (body) =>
            store.addAccount(body),
          ),
        );
      case "rename_account":
        return answer(
          await withBody(request, parseRenameLedgerAccount, (body) =>
            store.renameAccount(route.params.accountCode!, body),
          ),
        );
      case "add_sub_account":
        return answer(
          await withBody(request, parseAddLedgerSubAccount, (body) =>
            store.addSubAccount(body),
          ),
        );
      case "post_entry":
        return answer(
          await withBody(request, parsePostLedgerEntry, (body, digest) =>
            store.post(body, digest),
          ),
        );
      case "list_entries": {
        const query = Object.fromEntries(
          [
            "month",
            "accountCode",
            "sourceKind",
            "sourceId",
            "counterparty",
            "registrationNumber",
            "cursor",
          ].flatMap((name) => {
            const value = url.searchParams.get(name);
            return value === null ? [] : [[name, value]];
          }),
        );
        return json(200, store.listEntries(query));
      }
      case "read_entry": {
        const entry = store.readEntry(route.params.entryId!);
        return entry === undefined
          ? refusal({ code: "entry_not_found", message: "No such entry" })
          : json(200, entry);
      }
      case "reverse_entry":
        return answer(
          await withBody(request, parseReverseLedgerEntry, (body, digest) =>
            store.reverse(route.params.entryId!, body, digest),
          ),
        );
      case "correct_entry":
        return answer(
          await withBody(request, parseCorrectLedgerEntry, (body, digest) =>
            store.correct(route.params.entryId!, body, digest),
          ),
        );
      case "link_document":
        return answer(
          await withBody(request, parseLinkLedgerDocument, (body) =>
            store.linkDocument(
              route.params.entryId!,
              body.documentId,
              body.actor,
            ),
          ),
        );
      case "add_document":
        return this.#addDocument(request, url, route, store);
      case "list_documents": {
        const query = documentQuery(url.searchParams);
        return query === undefined
          ? refusal({
              code: "request_invalid",
              message: "A search takes dates, whole amounts and a short name",
            })
          : json(200, searchDocuments(sql, store.scannerRule(), query));
      }
      case "read_document": {
        const document = readDocument(sql, store.scannerRule(), {
          documentId: route.params.documentId!,
        });
        return document === undefined
          ? refusal({ code: "document_not_found", message: "No such document" })
          : json(200, document);
      }
      case "read_document_file": {
        const key = store.documentKey(route.params.documentId!);
        const object =
          key === undefined ? null : await this.bucket().get(key.r2Key);
        return key === undefined || object === null
          ? refusal({ code: "document_not_found", message: "No such document" })
          : new Response(object.body, {
              headers: { "content-type": key.contentType },
            });
      }
      case "link_clearing":
        return answer(
          await withBody(request, parseLinkLedgerClearing, (body, digest) =>
            store.linkClearing(body, digest),
          ),
        );
      case "list_open_items": {
        const accountCode = url.searchParams.get("accountCode");
        const subAccountCode = url.searchParams.get("subAccountCode");
        const date = url.searchParams.get("date");
        const after = url.searchParams.get("after");
        if (
          accountCode === null ||
          !CODE.test(accountCode) ||
          (subAccountCode !== null && !CODE.test(subAccountCode)) ||
          (date !== null && !DATE.test(date)) ||
          (after !== null && !OPEN_ITEM_CURSOR.test(after))
        )
          return refusal({
            code: "request_invalid",
            message:
              "The open items take an account code, a sub-account, a date and the line after which a page starts",
          });
        return answer(
          store.openItems({
            accountCode,
            ...(subAccountCode === null ? {} : { subAccountCode }),
            ...(date === null ? {} : { date }),
            ...(after === null ? {} : { after }),
          }),
        );
      }
      case "add_fixed_entry":
        return answer(
          await withBody(request, parseAddLedgerFixedEntry, (body, digest) =>
            store.addFixedEntry(body, digest),
          ),
        );
      case "list_fixed_entries": {
        const listed = store.listFixedEntries();
        return listed.ok
          ? json(200, { fixedEntries: listed.value })
          : refusal(listed.refusal);
      }
      case "end_fixed_entry":
        return answer(
          await withBody(request, parseEndLedgerFixedEntry, (body) =>
            store.endFixedEntry(route.params.fixedEntryId!, body),
          ),
        );
      case "post_fixed_entries": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        // One digest for the entries of the month: each has its own source.
        const postDigest = await sha256Hex(`ledger.fixed_entries\n${month}`);
        return answer(
          await withBody(request, parsePostLedgerFixedEntries, (body) =>
            store.postFixedEntries(month, body.actor, postDigest),
          ),
        );
      }
      case "add_fixed_asset":
        return answer(
          await withBody(request, parseAddLedgerFixedAsset, (body, digest) =>
            store.addFixedAsset(body, digest),
          ),
        );
      case "list_fixed_assets": {
        const listed = store.listFixedAssets();
        return listed.ok
          ? json(200, { fixedAssets: listed.value })
          : refusal(listed.refusal);
      }
      case "retire_fixed_asset":
        return answer(
          await withBody(request, parseRetireLedgerFixedAsset, (body, digest) =>
            store.retireFixedAsset(route.params.assetId!, body, digest),
          ),
        );
      case "list_years":
        return answer(store.listYears());
      case "read_year":
      case "read_depreciation":
      case "read_statements": {
        const year = route.params.year!;
        if (!MONTH.test(year))
          return refusal({ code: "request_invalid", message: "Not a year" });
        if (route.kind === "read_year") return answer(store.readYear(year));
        return route.kind === "read_depreciation"
          ? answer(store.readDepreciation(year))
          : answer(store.readStatements(year));
      }
      case "post_depreciation": {
        const year = route.params.year!;
        if (!MONTH.test(year))
          return refusal({ code: "request_invalid", message: "Not a year" });
        // One digest for the entries of the year: each has its own source.
        const postDigest = await sha256Hex(`ledger.depreciation\n${year}`);
        return answer(
          await withBody(request, parsePostLedgerDepreciation, (body) =>
            store.postDepreciation(year, body, postDigest),
          ),
        );
      }
      case "close_year": {
        const year = route.params.year!;
        if (!MONTH.test(year))
          return refusal({ code: "request_invalid", message: "Not a year" });
        return answer(
          await withBody(request, parseCloseLedgerYear, (body) =>
            store.closeYear(year, body),
          ),
        );
      }
      case "set_statement_account":
        return answer(
          await withBody(request, parseSetLedgerStatementAccount, (body) =>
            store.setStatementAccount(body),
          ),
        );
      case "list_statement_accounts":
        return answer(store.listStatementAccounts());
      case "add_statement_lines":
        return answer(
          await withBody(request, parseAddLedgerStatementLines, (body) =>
            store.addStatementLines(body),
          ),
        );
      case "list_statement_lines": {
        const accountCode = url.searchParams.get("accountCode");
        const subAccountCode = url.searchParams.get("subAccountCode");
        const month = url.searchParams.get("month");
        const unmatched = url.searchParams.get("unmatched") === "1";
        const lineId = url.searchParams.get("lineId");
        if (
          (accountCode !== null && !CODE.test(accountCode)) ||
          (subAccountCode !== null && !CODE.test(subAccountCode)) ||
          (month !== null && !MONTH.test(month)) ||
          (lineId !== null && !LINE_ID.test(lineId)) ||
          unmatched === (month !== null) ||
          (month !== null &&
            (accountCode === null ||
              subAccountCode === null ||
              lineId !== null))
        )
          return refusal({
            code: "request_invalid",
            message:
              "The statement lines take an account, a sub-account and a month, or unmatched=1 with an account or a line",
          });
        return answer(
          store.statementLines(
            month === null
              ? {
                  unmatched: true,
                  ...(accountCode === null ? {} : { accountCode }),
                  ...(subAccountCode === null ? {} : { subAccountCode }),
                  ...(lineId === null ? {} : { lineId }),
                }
              : {
                  accountCode: accountCode!,
                  subAccountCode: subAccountCode!,
                  month,
                },
          ),
        );
      }
      case "link_statement_match":
        return answer(
          await withBody(
            request,
            parseLinkLedgerStatementMatch,
            (body, digest) => store.linkStatementMatch(body, digest),
          ),
        );
      case "create_draft":
        return answer(
          await withBody(request, parseCreateLedgerDraft, (body, digest) =>
            store.createDraft(body, digest),
          ),
        );
      case "list_drafts": {
        const month = url.searchParams.get("month");
        if (month !== null && !MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        return json(200, {
          drafts: listWaitingDrafts(sql, month === null ? {} : { month }),
        });
      }
      case "read_draft": {
        const draft = readDraft(sql, route.params.draftId!);
        return draft === undefined
          ? refusal({ code: "draft_not_found", message: "No such draft" })
          : json(200, draft);
      }
      case "confirm_draft":
        return answer(
          await withBody(request, parseConfirmLedgerDraft, (body, digest) =>
            store.confirmDraft(route.params.draftId!, body, digest),
          ),
        );
      case "revise_draft":
        return answer(
          await withBody(request, parseReviseLedgerDraft, (body) =>
            store.reviseDraft(route.params.draftId!, body),
          ),
        );
      case "dismiss_draft":
        return answer(
          await withBody(request, parseDismissLedgerDraft, (body) =>
            store.dismissDraft(route.params.draftId!, body),
          ),
        );
      case "list_periods":
        return answer(store.listPeriods());
      case "export_books":
        return answer(
          await exportBooksPage(sql, store, url.searchParams.get("cursor")),
        );
      case "read_month_pack": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        return answer(monthPack(sql, store, month));
      }
      case "close_period": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        // The digest of the entries that the close posts (現金過不足).
        const closeDigest = await sha256Hex(`ledger.period_close\n${month}`);
        return answer(
          await withBody(request, parseCloseLedgerPeriod, (body) =>
            store.closePeriod(month, body.actor, closeDigest),
          ),
        );
      }
      case "read_period": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        return answer(store.readPeriod(month));
      }
      case "begin_close": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        return answer(
          await withBody(request, parseBeginLedgerClose, (body) =>
            store.beginClose(month, body),
          ),
        );
      }
      case "finish_close": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        // The entries that the finish posts (現金過不足) are those of `close`.
        const closeDigest = await sha256Hex(`ledger.period_close\n${month}`);
        return answer(
          await withBody(request, parseFinishLedgerClose, (body) =>
            store.finishClose(month, body, closeDigest),
          ),
        );
      }
      case "empty_temporary_accounts": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        // The same entries as the finish posts: the digest of `close`.
        const closeDigest = await sha256Hex(`ledger.period_close\n${month}`);
        return answer(
          await withBody(request, parseStopLedgerClose, (body) =>
            store.emptyTemporaryAccounts(month, body, closeDigest),
          ),
        );
      }
      case "stop_close": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        return answer(
          await withBody(request, parseStopLedgerClose, (body) =>
            store.stopClose(month, body),
          ),
        );
      }
      case "read_trial_balance": {
        const month = route.params.month!;
        const books = store.books();
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        if (books === undefined)
          return refusal({
            code: "books_not_set_up",
            message: "Set up the books first",
          });
        return json(200, trialBalance(sql, books, store.accounts(), month));
      }
      case "read_account_ledger": {
        const month = route.params.month!;
        const subAccountCode = url.searchParams.get("subAccountCode");
        const books = store.books();
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        if (subAccountCode !== null && !CODE.test(subAccountCode))
          return refusal({
            code: "request_invalid",
            message: "Not a sub-account code",
          });
        if (books === undefined)
          return refusal({
            code: "books_not_set_up",
            message: "Set up the books first",
          });
        const accounts = store.accounts();
        const account = accounts.find(
          (each) => each.code === route.params.accountCode,
        );
        if (account === undefined)
          return refusal({
            code: "account_unknown",
            message: "No such account",
          });
        return json(
          200,
          accountLedger(sql, books, accounts, account, month, subAccountCode),
        );
      }
      case "provision_books":
      case "erase_books":
        return refusal({ code: "request_invalid", message: "No such route" });
    }
  }

  async #addDocument(
    request: Request,
    url: URL,
    route: LedgerRoute,
    store: LedgerBooksStore,
  ) {
    if (store.books() === undefined)
      return refusal({
        code: "books_not_set_up",
        message: "Set up the books first",
      });
    const kind = url.searchParams.get("kind");
    const actorKind = url.searchParams.get("actorKind");
    const actorId = url.searchParams.get("actorId") ?? "";
    const fileName = url.searchParams.get("fileName") ?? "";
    const replacesDocumentId = url.searchParams.get("replacesDocumentId");
    const contentType =
      request.headers.get("content-type") ?? "application/octet-stream";
    if (
      !LEDGER_DOCUMENT_KINDS.some((each) => each === kind) ||
      (actorKind !== "person" &&
        actorKind !== "agent" &&
        actorKind !== "app") ||
      actorId.length === 0 ||
      actorId.length > 128 ||
      fileName.length > 200 ||
      (replacesDocumentId !== null && !CODE.test(replacesDocumentId))
    )
      return refusal({
        code: "request_invalid",
        message: "The document needs a kind, an actor and a name",
      });
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > LEDGER_DOCUMENT_BYTE_LIMIT)
      return refusal({
        code: "document_too_large",
        message: "A document is at most 10 MB",
      });
    const sha256 = await sha256Hex(bytes);
    const sql = this.ctx.storage.sql;
    const rule = store.scannerRule();
    const existing = readDocument(sql, rule, { sha256 });
    if (existing !== undefined) return json(200, existing);
    // A new version names the document that it replaces, one time.
    const versionRefusal = () =>
      replacesDocumentId === null
        ? undefined
        : documentVersionRefusal(sql, replacesDocumentId);
    const before = versionRefusal();
    if (before !== undefined) return refusal(before);
    const r2Key = `${documentPrefix(route.booksId)}${sha256}`;
    // The safe form of outside I/O with no intent state: put the file, then
    // insert the row with a second check. The books may have begun their
    // erase while the file went up; then the file goes again.
    await this.bucket().put(r2Key, bytes, { httpMetadata: { contentType } });
    const actor: LedgerActor = { kind: actorKind, id: actorId };
    const documentId = ledgerDocumentId(sha256);
    const closed = this.ctx.storage.transactionSync(() => {
      const closed = store.lifeRefusal();
      if (closed !== undefined) return closed;
      if (readDocument(sql, rule, { sha256 }) !== undefined) return undefined;
      const version = versionRefusal();
      if (version !== undefined) return version;
      countChange(sql);
      insertDocument(sql, {
        documentId,
        kind: kind as LedgerDocumentKind,
        sha256,
        r2Key,
        contentType,
        byteSize: bytes.byteLength,
        fileName,
        receivedAt: this.now(),
        actor,
        pixelCount: imagePixelCount(new Uint8Array(bytes)),
        replacesDocumentId,
      });
      return undefined;
    });
    if (closed !== undefined) {
      await this.bucket().delete(r2Key);
      return refusal(closed);
    }
    return json(200, readDocument(sql, rule, { sha256 }));
  }
}

/** The document search of the query string, or undefined when it is not valid. */
function documentQuery(
  params: URLSearchParams,
): LedgerDocumentQuery | undefined {
  const from = params.get("from");
  const to = params.get("to");
  const minAmount = params.get("minAmount");
  const maxAmount = params.get("maxAmount");
  const counterparty = params.get("counterparty");
  if (
    (from !== null && !DATE.test(from)) ||
    (to !== null && !DATE.test(to)) ||
    (minAmount !== null && !AMOUNT.test(minAmount)) ||
    (maxAmount !== null && !AMOUNT.test(maxAmount)) ||
    (counterparty !== null &&
      (counterparty.length === 0 || counterparty.length > 120))
  )
    return undefined;
  return {
    ...(from === null ? {} : { from }),
    ...(to === null ? {} : { to }),
    ...(minAmount === null ? {} : { minAmount: Number(minAmount) }),
    ...(maxAmount === null ? {} : { maxAmount: Number(maxAmount) }),
    ...(counterparty === null ? {} : { counterparty }),
  };
}

async function readBody<T>(
  request: Request,
  parse: (input: unknown) => ContractDecodeResult<T>,
): Promise<LedgerOutcome<T>> {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return refused("request_invalid", "The body is not JSON");
  }
  const parsed = parse(input);
  return parsed.ok
    ? { ok: true, value: parsed.value }
    : refused("request_invalid", parsed.error.reason);
}

/** Reads the body and its request digest, then runs the change. */
async function withBody<T, R>(
  request: Request,
  parse: (input: unknown) => ContractDecodeResult<T>,
  run: (body: T, digest: string) => LedgerOutcome<R>,
): Promise<LedgerOutcome<R>> {
  const body = await readBody(request, parse);
  return body.ok ? run(body.value, await requestDigest(body.value)) : body;
}

function answer<T>(outcome: LedgerOutcome<T>): Response {
  return outcome.ok ? json(200, outcome.value) : refusal(outcome.refusal);
}

function refusal(value: LedgerRefusal): Response {
  return json(LEDGER_ERROR_STATUS[value.code], value);
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
