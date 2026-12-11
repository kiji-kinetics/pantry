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
  parseAddLedgerSubAccount,
  parseCloseLedgerPeriod,
  parseLedgerRoute,
  parseLinkLedgerDocument,
  parsePostLedgerEntry,
  parseProvisionLedgerBooks,
  parseRenameLedgerAccount,
  parseReverseLedgerEntry,
  parseSetUpLedgerBooks,
  type LedgerActor,
  type LedgerDocumentKind,
  type LedgerRefusal,
  type LedgerRoute,
} from "@kiji-kinetics/ledger-contracts";
import { ledgerAppInstallationId } from "@kiji-kinetics/ledger-client";
import type { ContractDecodeResult } from "@kiji-kinetics/contract-schema";

import { authorize, bearerToken } from "./access.ts";
import { LedgerBooksStore, refused, type LedgerOutcome } from "./books.ts";
import {
  documentPrefix,
  eraseDocumentFiles,
  insertDocument,
  readDocument,
  sha256Hex,
  type LedgerBucket,
} from "./documents.ts";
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
    if (store.exists()) this.#migrate();
    if (route.kind === "provision_books") {
      const provisioned = await this.#provision(request, route, store);
      if (store.exists()) this.#migrate();
      return provisioned;
    }
    if (!store.exists())
      return refusal({ code: "books_not_found", message: "No such books" });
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

  /** The end of the books: the whole storage of the object and its files. */
  async #erase(route: LedgerRoute, store: LedgerBooksStore) {
    if (!store.exists())
      return refusal({ code: "books_not_found", message: "No such books" });
    const erasedFiles = await eraseDocumentFiles(
      this.env.BUCKET,
      route.booksId,
    );
    await this.ctx.storage.deleteAll();
    this.#migrated = false;
    return json(200, { booksId: route.booksId, erasedFiles });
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
          await withBody(request, parseSetUpLedgerBooks, (body) =>
            store.setUp(body),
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
          await withBody(request, parsePostLedgerEntry, (body) =>
            store.post(body),
          ),
        );
      case "list_entries": {
        const query = Object.fromEntries(
          ["month", "accountCode", "sourceKind", "sourceId", "cursor"].flatMap(
            (name) => {
              const value = url.searchParams.get(name);
              return value === null ? [] : [[name, value]];
            },
          ),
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
          await withBody(request, parseReverseLedgerEntry, (body) =>
            store.reverse(route.params.entryId!, body),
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
      case "read_document": {
        const document = readDocument(sql, {
          documentId: route.params.documentId!,
        });
        return document === undefined
          ? refusal({ code: "document_not_found", message: "No such document" })
          : json(200, document);
      }
      case "read_document_file": {
        const key = store.documentKey(route.params.documentId!);
        const object =
          key === undefined ? null : await this.env.BUCKET.get(key.r2Key);
        return key === undefined || object === null
          ? refusal({ code: "document_not_found", message: "No such document" })
          : new Response(object.body, {
              headers: { "content-type": key.contentType },
            });
      }
      case "list_periods":
        return answer(store.listPeriods());
      case "close_period": {
        const month = route.params.month!;
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
        return answer(
          await withBody(request, parseCloseLedgerPeriod, (body) =>
            store.closePeriod(month, body.actor),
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
        const books = store.books();
        if (!MONTH.test(month))
          return refusal({ code: "request_invalid", message: "Not a month" });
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
        return json(200, accountLedger(sql, books, accounts, account, month));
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
    const contentType =
      request.headers.get("content-type") ?? "application/octet-stream";
    if (
      !LEDGER_DOCUMENT_KINDS.some((each) => each === kind) ||
      (actorKind !== "person" &&
        actorKind !== "agent" &&
        actorKind !== "app") ||
      actorId.length === 0 ||
      actorId.length > 128 ||
      fileName.length > 200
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
    const existing = readDocument(sql, { sha256 });
    if (existing !== undefined) return json(200, existing);
    const r2Key = `${documentPrefix(route.booksId)}${sha256}`;
    await this.env.BUCKET.put(r2Key, bytes, { httpMetadata: { contentType } });
    const actor: LedgerActor = { kind: actorKind, id: actorId };
    const documentId = `doc_${sha256.slice(0, 32)}`;
    this.ctx.storage.transactionSync(() => {
      if (readDocument(sql, { sha256 }) === undefined)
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
        });
    });
    return json(200, readDocument(sql, { sha256 }));
  }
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

async function withBody<T, R>(
  request: Request,
  parse: (input: unknown) => ContractDecodeResult<T>,
  run: (body: T) => LedgerOutcome<R>,
): Promise<LedgerOutcome<R>> {
  const body = await readBody(request, parse);
  return body.ok ? run(body.value) : body;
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
