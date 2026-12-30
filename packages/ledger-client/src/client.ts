// The typed client of the ledger engine (Plan 110). An app reaches the engine
// through a service binding or a base URL; each call returns a result and
// never throws for an answer of the engine.
import type { ContractDecodeResult } from "@kiji-kinetics/contract-schema";
import {
  LEDGER_ROUTES,
  isLedgerErrorCode,
  ledgerRoutePath,
  parseLedgerAccountLedger,
  parseLedgerClearingResult,
  parseLedgerDepreciationPost,
  parseLedgerDepreciationRead,
  parseLedgerFixedAsset,
  parseLedgerFixedAssetList,
  parseLedgerFixedEntry,
  parseLedgerStatements,
  parseLedgerYearList,
  parseLedgerYearRead,
  parseLedgerFixedEntryList,
  parseLedgerFixedEntryPost,
  parseLedgerOpenItemList,
  parseLedgerBooksState,
  parseLedgerDocument,
  parseLedgerDocumentList,
  parseLedgerDraft,
  parsePostedLedgerDraft,
  parseLedgerDraftList,
  parseLedgerEntry,
  parseLedgerEntryList,
  parseLedgerErasure,
  parseLedgerExportPage,
  parseLedgerMonthPack,
  parseLedgerPeriodList,
  parseLedgerPeriodDetail,
  parseLedgerPeriodRead,
  parseLedgerTrialBalance,
  parseLedgerStatementAccount,
  type AddLedgerAccount,
  type AddLedgerSubAccount,
  type BeginLedgerClose,
  type CloseLedgerPeriod,
  type FinishLedgerClose,
  type StopLedgerClose,
  type LedgerPeriodDetail,
  type LedgerPeriodRead,
  type ConfirmLedgerDraft,
  type CreateLedgerDraft,
  type DismissLedgerDraft,
  type ReviseLedgerDraft,
  type LedgerDraft,
  type PostedLedgerDraft,
  type LedgerDraftList,
  type LedgerDraftQuery,
  type LedgerAccountLedger,
  type LedgerActor,
  type LedgerBooksState,
  type LedgerDocument,
  type LedgerDocumentKind,
  type LedgerDocumentList,
  type LedgerDocumentQuery,
  type LedgerEntry,
  type LedgerEntryList,
  type LedgerEntryQuery,
  type LedgerErrorCode,
  type LedgerExportPage,
  type LedgerPeriodList,
  type LedgerRouteKind,
  type LedgerMonthPack,
  type LedgerTrialBalance,
  type LedgerClearingResult,
  type LedgerOpenItemList,
  type LedgerOpenItemQuery,
  type LinkLedgerClearing,
  type AddLedgerFixedAsset,
  type AddLedgerFixedEntry,
  type CloseLedgerYear,
  type PostLedgerDepreciation,
  type RetireLedgerFixedAsset,
  type EndLedgerFixedEntry,
  type PostLedgerFixedEntries,
  type LinkLedgerDocument,
  type PostLedgerEntry,
  type ProvisionLedgerBooks,
  type RenameLedgerAccount,
  type ReverseLedgerEntry,
  type CorrectLedgerEntry,
  type SetUpLedgerBooks,
  parseLedgerStatementAccountList,
  parseLedgerStatementAddResult,
  parseLedgerStatementList,
  parseLedgerStatementMatchResult,
  type AddLedgerStatementLines,
  type LedgerStatementAccount,
  type LedgerStatementAccountList,
  type LedgerStatementAddResult,
  type LedgerStatementLineQuery,
  type LedgerStatementList,
  type LedgerStatementMatchResult,
  type LinkLedgerStatementMatch,
  type SetLedgerStatementAccount,
} from "@kiji-kinetics/ledger-contracts";
import { errorMessage, isRecord } from "@kiji-kinetics/std";

type LedgerFailureCode =
  LedgerErrorCode | "engine_unavailable" | "response_invalid";

export type LedgerResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false;
      status: number;
      code: LedgerFailureCode;
      message: string;
    }>;

type LedgerFetcher = Readonly<{
  fetch(request: Request): Promise<Response>;
}>;

export type LedgerClientOptions = Readonly<{
  /** A service binding, or any object with `fetch`. */
  fetcher: LedgerFetcher;
  /** The origin of the engine; a service binding ignores it. */
  baseUrl: string;
  /** The operator token or an app installation token. */
  token: string;
}>;

type Parser<T> = (input: unknown) => ContractDecodeResult<T>;

export class LedgerClient {
  readonly #options: LedgerClientOptions;

  constructor(options: LedgerClientOptions) {
    this.#options = options;
  }

  provision(booksId: string, body: ProvisionLedgerBooks) {
    return this.#call(
      "provision_books",
      booksId,
      {},
      body,
      parseLedgerBooksState,
    );
  }

  erase(booksId: string) {
    return this.#call(
      "erase_books",
      booksId,
      {},
      undefined,
      parseLedgerErasure,
    );
  }

  readBooks(booksId: string): Promise<LedgerResult<LedgerBooksState>> {
    return this.#call(
      "read_books",
      booksId,
      {},
      undefined,
      parseLedgerBooksState,
    );
  }

  setUp(booksId: string, body: SetUpLedgerBooks) {
    return this.#call("set_up_books", booksId, {}, body, parseLedgerBooksState);
  }

  addAccount(booksId: string, body: AddLedgerAccount) {
    return this.#call("add_account", booksId, {}, body, parseLedgerBooksState);
  }

  renameAccount(
    booksId: string,
    accountCode: string,
    body: RenameLedgerAccount,
  ) {
    return this.#call(
      "rename_account",
      booksId,
      { accountCode },
      body,
      parseLedgerBooksState,
    );
  }

  addSubAccount(booksId: string, body: AddLedgerSubAccount) {
    return this.#call(
      "add_sub_account",
      booksId,
      {},
      body,
      parseLedgerBooksState,
    );
  }

  post(
    booksId: string,
    body: PostLedgerEntry,
  ): Promise<LedgerResult<LedgerEntry>> {
    return this.#call("post_entry", booksId, {}, body, parseLedgerEntry);
  }

  listEntries(
    booksId: string,
    query: LedgerEntryQuery,
  ): Promise<LedgerResult<LedgerEntryList>> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (typeof value === "string") search.set(name, value);
    return this.#call(
      "list_entries",
      booksId,
      {},
      undefined,
      parseLedgerEntryList,
      search,
    );
  }

  readEntry(
    booksId: string,
    entryId: string,
  ): Promise<LedgerResult<LedgerEntry>> {
    return this.#call(
      "read_entry",
      booksId,
      { entryId },
      undefined,
      parseLedgerEntry,
    );
  }

  reverse(
    booksId: string,
    entryId: string,
    body: ReverseLedgerEntry,
  ): Promise<LedgerResult<LedgerEntry>> {
    return this.#call(
      "reverse_entry",
      booksId,
      { entryId },
      body,
      parseLedgerEntry,
    );
  }

  /** The reversal of an entry and its replacement, in one transaction. */
  correct(
    booksId: string,
    entryId: string,
    body: CorrectLedgerEntry,
  ): Promise<LedgerResult<LedgerEntry>> {
    return this.#call(
      "correct_entry",
      booksId,
      { entryId },
      body,
      parseLedgerEntry,
    );
  }

  linkDocument(booksId: string, entryId: string, body: LinkLedgerDocument) {
    return this.#call(
      "link_document",
      booksId,
      { entryId },
      body,
      parseLedgerEntry,
    );
  }

  /** Stores the bytes of one document. The same bytes give the same document. */
  addDocument(
    booksId: string,
    file: Readonly<{
      bytes: Uint8Array;
      contentType: string;
      fileName: string;
      kind: LedgerDocumentKind;
      actor: LedgerActor;
      /** The document that this file replaces, as its new version. */
      replacesDocumentId?: string;
    }>,
  ): Promise<LedgerResult<LedgerDocument>> {
    const search = new URLSearchParams({
      kind: file.kind,
      fileName: file.fileName,
      actorKind: file.actor.kind,
      actorId: file.actor.id,
    });
    if (file.replacesDocumentId !== undefined)
      search.set("replacesDocumentId", file.replacesDocumentId);
    return this.#send(
      "add_document",
      booksId,
      {},
      parseLedgerDocument,
      search,
      { body: new Blob([file.bytes.slice()]), contentType: file.contentType },
    );
  }

  /** The documents by the date, the amount and the counterparty of their entries. */
  listDocuments(
    booksId: string,
    query: LedgerDocumentQuery = {},
  ): Promise<LedgerResult<LedgerDocumentList>> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (value !== undefined) search.set(name, String(value));
    return this.#call(
      "list_documents",
      booksId,
      {},
      undefined,
      parseLedgerDocumentList,
      search,
    );
  }

  readDocument(booksId: string, documentId: string) {
    return this.#call(
      "read_document",
      booksId,
      { documentId },
      undefined,
      parseLedgerDocument,
    );
  }

  /** The bytes of a document, as the engine stored them. */
  async readDocumentFile(
    booksId: string,
    documentId: string,
  ): Promise<LedgerResult<Response>> {
    const response = await this.#request(
      "read_document_file",
      booksId,
      { documentId },
      undefined,
    );
    if (!response.ok) return response;
    if (response.value.ok) return { ok: true, value: response.value };
    return failure(response.value);
  }

  /** Links clearing lines to the lines that they clear: one call, one key. */
  linkClearing(
    booksId: string,
    body: LinkLedgerClearing,
  ): Promise<LedgerResult<LedgerClearingResult>> {
    return this.#call(
      "link_clearing",
      booksId,
      {},
      body,
      parseLedgerClearingResult,
    );
  }

  /** The lines of an account with an open amount at a date. */
  listOpenItems(
    booksId: string,
    query: LedgerOpenItemQuery,
  ): Promise<LedgerResult<LedgerOpenItemList>> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (typeof value === "string") search.set(name, value);
    return this.#call(
      "list_open_items",
      booksId,
      {},
      undefined,
      parseLedgerOpenItemList,
      search,
    );
  }

  /** Makes a draft that waits for a person. */
  /** Adds a fixed entry; a repeat of its key answers the first one. */
  addFixedEntry(booksId: string, body: AddLedgerFixedEntry) {
    return this.#call(
      "add_fixed_entry",
      booksId,
      {},
      body,
      parseLedgerFixedEntry,
    );
  }

  listFixedEntries(booksId: string) {
    return this.#call(
      "list_fixed_entries",
      booksId,
      {},
      undefined,
      parseLedgerFixedEntryList,
    );
  }

  /** Ends a fixed entry: it posts nothing from `fromMonth` on. */
  endFixedEntry(
    booksId: string,
    fixedEntryId: string,
    body: EndLedgerFixedEntry,
  ) {
    return this.#call(
      "end_fixed_entry",
      booksId,
      { fixedEntryId },
      body,
      parseLedgerFixedEntry,
    );
  }

  /** Posts the entry of each fixed entry of a month; a repeat posts nothing. */
  postFixedEntries(
    booksId: string,
    month: string,
    body: PostLedgerFixedEntries,
  ) {
    return this.#call(
      "post_fixed_entries",
      booksId,
      { month },
      body,
      parseLedgerFixedEntryPost,
    );
  }

  /** Adds a fixed asset with the terms of its write-off. */
  addFixedAsset(booksId: string, body: AddLedgerFixedAsset) {
    return this.#call(
      "add_fixed_asset",
      booksId,
      {},
      body,
      parseLedgerFixedAsset,
    );
  }

  listFixedAssets(booksId: string) {
    return this.#call(
      "list_fixed_assets",
      booksId,
      {},
      undefined,
      parseLedgerFixedAssetList,
    );
  }

  /** Takes an asset out of use: the rest of its value goes to a loss account. */
  retireFixedAsset(
    booksId: string,
    assetId: string,
    body: RetireLedgerFixedAsset,
  ) {
    return this.#call(
      "retire_fixed_asset",
      booksId,
      { assetId },
      body,
      parseLedgerFixedAsset,
    );
  }

  /** Each business year of the books, the newest first. */
  listYears(booksId: string) {
    return this.#call(
      "list_years",
      booksId,
      {},
      undefined,
      parseLedgerYearList,
    );
  }

  readYear(booksId: string, year: string) {
    return this.#call(
      "read_year",
      booksId,
      { year },
      undefined,
      parseLedgerYearRead,
    );
  }

  /** The write-off of each asset in a business year, with its calculation. */
  readDepreciation(booksId: string, year: string) {
    return this.#call(
      "read_depreciation",
      booksId,
      { year },
      undefined,
      parseLedgerDepreciationRead,
    );
  }

  /** Posts the write-off of a business year; a repeat posts nothing. */
  postDepreciation(
    booksId: string,
    year: string,
    body: PostLedgerDepreciation,
  ) {
    return this.#call(
      "post_depreciation",
      booksId,
      { year },
      body,
      parseLedgerDepreciationPost,
    );
  }

  /** The balance sheet, the profit and loss and the equity of a business year. */
  readStatements(booksId: string, year: string) {
    return this.#call(
      "read_statements",
      booksId,
      { year },
      undefined,
      parseLedgerStatements,
    );
  }

  /** Closes a business year with the proof that the person saw. */
  closeYear(booksId: string, year: string, body: CloseLedgerYear) {
    return this.#call(
      "close_year",
      booksId,
      { year },
      body,
      parseLedgerYearRead,
    );
  }

  /** Names an account with statements, or changes its column map. */
  setStatementAccount(
    booksId: string,
    body: SetLedgerStatementAccount,
  ): Promise<LedgerResult<LedgerStatementAccount>> {
    return this.#call(
      "set_statement_account",
      booksId,
      {},
      body,
      parseLedgerStatementAccount,
    );
  }

  listStatementAccounts(
    booksId: string,
  ): Promise<LedgerResult<LedgerStatementAccountList>> {
    return this.#call(
      "list_statement_accounts",
      booksId,
      {},
      undefined,
      parseLedgerStatementAccountList,
    );
  }

  /** Keeps the lines of one statement file, each line one time. */
  addStatementLines(
    booksId: string,
    body: AddLedgerStatementLines,
  ): Promise<LedgerResult<LedgerStatementAddResult>> {
    return this.#call(
      "add_statement_lines",
      booksId,
      {},
      body,
      parseLedgerStatementAddResult,
    );
  }

  /** The statement of an account for a month, or each open line. */
  listStatementLines(
    booksId: string,
    query: LedgerStatementLineQuery,
  ): Promise<LedgerResult<LedgerStatementList>> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (typeof value === "string") search.set(name, value);
    if ("unmatched" in query) search.set("unmatched", "1");
    return this.#call(
      "list_statement_lines",
      booksId,
      {},
      undefined,
      parseLedgerStatementList,
      search,
    );
  }

  /** Links statement lines to the entries that they prove: one call, one key. */
  linkStatementMatch(
    booksId: string,
    body: LinkLedgerStatementMatch,
  ): Promise<LedgerResult<LedgerStatementMatchResult>> {
    return this.#call(
      "link_statement_match",
      booksId,
      {},
      body,
      parseLedgerStatementMatchResult,
    );
  }

  createDraft(
    booksId: string,
    body: CreateLedgerDraft,
  ): Promise<LedgerResult<LedgerDraft>> {
    return this.#call("create_draft", booksId, {}, body, parseLedgerDraft);
  }

  /** The waiting drafts, of one month or of all. */
  listDrafts(
    booksId: string,
    query: LedgerDraftQuery = {},
  ): Promise<LedgerResult<LedgerDraftList>> {
    const search = new URLSearchParams();
    if (query.month !== undefined) search.set("month", query.month);
    return this.#call(
      "list_drafts",
      booksId,
      {},
      undefined,
      parseLedgerDraftList,
      search,
    );
  }

  readDraft(
    booksId: string,
    draftId: string,
  ): Promise<LedgerResult<LedgerDraft>> {
    return this.#call(
      "read_draft",
      booksId,
      { draftId },
      undefined,
      parseLedgerDraft,
    );
  }

  /** Posts a draft as the person confirms it. */
  confirmDraft(
    booksId: string,
    draftId: string,
    body: ConfirmLedgerDraft,
  ): Promise<LedgerResult<PostedLedgerDraft>> {
    return this.#call(
      "confirm_draft",
      booksId,
      { draftId },
      body,
      parsePostedLedgerDraft,
    );
  }

  reviseDraft(
    booksId: string,
    draftId: string,
    body: ReviseLedgerDraft,
  ): Promise<LedgerResult<LedgerDraft>> {
    return this.#call(
      "revise_draft",
      booksId,
      { draftId },
      body,
      parseLedgerDraft,
    );
  }

  dismissDraft(
    booksId: string,
    draftId: string,
    body: DismissLedgerDraft,
  ): Promise<LedgerResult<LedgerDraft>> {
    return this.#call(
      "dismiss_draft",
      booksId,
      { draftId },
      body,
      parseLedgerDraft,
    );
  }

  listPeriods(booksId: string): Promise<LedgerResult<LedgerPeriodList>> {
    return this.#call(
      "list_periods",
      booksId,
      {},
      undefined,
      parseLedgerPeriodList,
    );
  }

  /** One page of the export; give the `nextCursor` of a page for the next one. */
  exportBooks(
    booksId: string,
    cursor?: string,
  ): Promise<LedgerResult<LedgerExportPage>> {
    return this.#call(
      "export_books",
      booksId,
      {},
      undefined,
      parseLedgerExportPage,
      new URLSearchParams(cursor === undefined ? {} : { cursor }),
    );
  }

  closePeriod(booksId: string, month: string, body: CloseLedgerPeriod) {
    return this.#call(
      "close_period",
      booksId,
      { month },
      body,
      parseLedgerPeriodList,
    );
  }

  /** One month with its close and the balances at its end. */
  readPeriod(
    booksId: string,
    month: string,
  ): Promise<LedgerResult<LedgerPeriodRead>> {
    return this.#call(
      "read_period",
      booksId,
      { month },
      undefined,
      parseLedgerPeriodRead,
    );
  }

  /** The start of a month close: the month takes only the entries of the close. */
  beginClose(
    booksId: string,
    month: string,
    body: BeginLedgerClose,
  ): Promise<LedgerResult<LedgerPeriodDetail>> {
    return this.#call(
      "begin_close",
      booksId,
      { month },
      body,
      parseLedgerPeriodDetail,
    );
  }

  /** The end of a month close with its proof; a repeat answers the closed month. */
  finishClose(
    booksId: string,
    month: string,
    body: FinishLedgerClose,
  ): Promise<LedgerResult<LedgerPeriodDetail>> {
    return this.#call(
      "finish_close",
      booksId,
      { month },
      body,
      parseLedgerPeriodDetail,
    );
  }

  /**
   * The temporary accounts of a closing month, emptied before the finish
   * (現金過不足 to 雑収入 or 雑損失), so that the entries of the close after
   * it see the gain or the loss. The body is that of `stopClose`.
   */
  emptyTemporaryAccounts(
    booksId: string,
    month: string,
    body: StopLedgerClose,
  ): Promise<LedgerResult<LedgerPeriodDetail>> {
    return this.#call(
      "empty_temporary_accounts",
      booksId,
      { month },
      body,
      parseLedgerPeriodDetail,
    );
  }

  /** A stopped close: the month opens again. */
  stopClose(
    booksId: string,
    month: string,
    body: StopLedgerClose,
  ): Promise<LedgerResult<LedgerPeriodDetail>> {
    return this.#call(
      "stop_close",
      booksId,
      { month },
      body,
      parseLedgerPeriodDetail,
    );
  }

  /** The ledger part of the pack of one month: its CSV files and its documents. */
  monthPack(
    booksId: string,
    month: string,
  ): Promise<LedgerResult<LedgerMonthPack>> {
    return this.#call(
      "read_month_pack",
      booksId,
      { month },
      undefined,
      parseLedgerMonthPack,
    );
  }

  trialBalance(
    booksId: string,
    month: string,
  ): Promise<LedgerResult<LedgerTrialBalance>> {
    return this.#call(
      "read_trial_balance",
      booksId,
      { month },
      undefined,
      parseLedgerTrialBalance,
    );
  }

  /** 総勘定元帳 of an account; with a sub-account, its 補助元帳. */
  accountLedger(
    booksId: string,
    accountCode: string,
    month: string,
    subAccountCode?: string,
  ): Promise<LedgerResult<LedgerAccountLedger>> {
    return this.#call(
      "read_account_ledger",
      booksId,
      { accountCode, month },
      undefined,
      parseLedgerAccountLedger,
      subAccountCode === undefined
        ? undefined
        : new URLSearchParams({ subAccountCode }),
    );
  }

  #call<T>(
    kind: LedgerRouteKind,
    booksId: string,
    params: Readonly<Record<string, string>>,
    body: unknown,
    parse: Parser<T>,
    search?: URLSearchParams,
  ): Promise<LedgerResult<T>> {
    return this.#send(
      kind,
      booksId,
      params,
      parse,
      search,
      body === undefined
        ? undefined
        : { body: JSON.stringify(body), contentType: "application/json" },
    );
  }

  async #send<T>(
    kind: LedgerRouteKind,
    booksId: string,
    params: Readonly<Record<string, string>>,
    parse: Parser<T>,
    search: URLSearchParams | undefined,
    body: Readonly<{ body: BodyInit; contentType: string }> | undefined,
  ): Promise<LedgerResult<T>> {
    const response = await this.#request(kind, booksId, params, body, search);
    if (!response.ok) return response;
    if (!response.value.ok) return failure(response.value);
    let json: unknown;
    try {
      json = await response.value.json();
    } catch {
      return invalidResponse(response.value.status, "The answer is not JSON");
    }
    const parsed = parse(json);
    return parsed.ok
      ? { ok: true, value: parsed.value }
      : invalidResponse(response.value.status, parsed.error.reason);
  }

  async #request(
    kind: LedgerRouteKind,
    booksId: string,
    params: Readonly<Record<string, string>>,
    body: Readonly<{ body: BodyInit; contentType: string }> | undefined,
    search?: URLSearchParams,
  ): Promise<LedgerResult<Response>> {
    const path = ledgerRoutePath(kind, booksId, params);
    const query = search === undefined || search.size === 0 ? "" : `?${search}`;
    const headers = new Headers({
      authorization: `Bearer ${this.#options.token}`,
    });
    if (body !== undefined) headers.set("content-type", body.contentType);
    try {
      const response = await this.#options.fetcher.fetch(
        new Request(`${this.#options.baseUrl}${path}${query}`, {
          method: LEDGER_ROUTES[kind].method,
          headers,
          ...(body === undefined ? {} : { body: body.body }),
        }),
      );
      return { ok: true, value: response };
    } catch (error) {
      return {
        ok: false,
        status: 503,
        code: "engine_unavailable",
        message: errorMessage(error, "The ledger engine did not answer"),
      };
    }
  }
}

async function failure<T>(response: Response): Promise<LedgerResult<T>> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const code =
    isRecord(body) && isLedgerErrorCode(body.code)
      ? body.code
      : response.status >= 500
        ? "engine_unavailable"
        : "response_invalid";
  const message =
    isRecord(body) && typeof body.message === "string"
      ? body.message
      : `The ledger engine answered ${response.status}`;
  return { ok: false, status: response.status, code, message };
}

function invalidResponse<T>(status: number, message: string): LedgerResult<T> {
  return { ok: false, status, code: "response_invalid", message };
}
