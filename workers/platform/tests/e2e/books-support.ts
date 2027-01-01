import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { previewCode } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import {
  confirmOperatorConfigurationDraft,
  createOperatorConfigurationDraft,
} from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import {
  parseBooksDraftView,
  parseBooksMonthView,
  parseBooksPayoutsResult,
  parseBooksView,
  type BooksMonthView,
  type BooksPayoutsResult,
  type BooksView,
  type BooksSetupRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  assetInput,
  billInput,
  billPayInput,
  correctionInput,
  fixedEntryInput,
  manualEntryInput,
  noReceiptInput,
} from "@kiji-kinetics/area-books-contract/ui/operation-inputs";
import {
  parseBooksStatementUploadResult,
  parseBooksStatementView,
  type BooksStatementColumns,
  type BooksStatementUploadResult,
  type BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";

import {
  parseBooksReturnView,
  type BooksReturnView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import {
  ledgerLocalDate,
  type AddLedgerFixedAsset,
  type LedgerEntry,
  type LedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";
import { organisationLedger } from "@kiji-kinetics/area-books-contract/server/ledger-access";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { commerceHeaders } from "./commerce-support";
import type { Member, MemoryFixture } from "./memory-support";
import { operate } from "./operation-support";
import { controlBase, send } from "./device-fleet-support";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

const BOOKS_TIME_ZONE = "Asia/Tokyo";

export function booksDate(date: Date = new Date()): string {
  return ledgerLocalDate(date.toISOString(), BOOKS_TIME_ZONE);
}

type BooksOrganisation = Readonly<{ organisationId: OrganisationId }>;
type BooksPerson = Readonly<{ session: IssuedControlSession }>;

export async function addReceipt(
  fixture: BooksOrganisation,
  person: BooksPerson,
  bytes: Uint8Array,
  bookDate: string,
  paidBy?: "drawer" | "card" | "me",
  type: "image/png" | "image/jpeg" = "image/png",
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("bookDate", bookDate);
  if (paidBy !== undefined) form.set("paidBy", paidBy);
  const name = type === "image/png" ? "receipt.png" : "receipt.jpg";
  form.set("file", new File([bytes], name, { type }));
  return postForm(fixture, person, "/receipts", form);
}

async function postForm(
  fixture: BooksOrganisation,
  person: BooksPerson,
  path: string,
  form: FormData,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(person.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `${controlBase(fixture.organisationId)}/books${path}`,
    { method: "POST", headers, body: form },
  );
  return { status: response.status, body: await response.json() };
}

export function addFixedEntryWithContract(
  fixture: BooksOrganisation,
  person: BooksPerson,
  request: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("request", JSON.stringify(request));
  form.set(
    "contract",
    new File([new TextEncoder().encode("%PDF-1.4 lease 2026")], "lease.pdf", {
      type: "application/pdf",
    }),
  );
  return postForm(fixture, person, "/fixed-entries", form);
}

export function utf8Csv(rows: readonly (readonly string[])[]): Uint8Array {
  const line = (row: readonly string[]) =>
    row.map((cell) => `"${cell}"`).join(",");
  return new TextEncoder().encode(`\ufeff${rows.map(line).join("\r\n")}\r\n`);
}

export function uploadForm(
  fixture: BooksOrganisation,
  person: BooksPerson,
  path: string,
  file: Uint8Array,
  name: string,
  fields: Readonly<Record<string, unknown>> = {},
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("file", new File([file], name, { type: "text/csv" }));
  for (const [field, value] of Object.entries(fields))
    form.set(field, JSON.stringify(value));
  return postForm(fixture, person, path, form);
}

export async function uploadStatement(
  fixture: BooksOrganisation,
  person: BooksPerson,
  path: string,
  file: Uint8Array,
  columns?: BooksStatementColumns,
): Promise<BooksStatementUploadResult> {
  const sent = await uploadForm(
    fixture,
    person,
    path,
    file,
    "statement.csv",
    columns === undefined ? {} : { columns },
  );
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  const parsed = parseBooksStatementUploadResult(sent.body);
  if (!parsed.ok) throw new Error(JSON.stringify(sent.body));
  return parsed.value;
}

export async function statement(
  fixture: BooksOrganisation,
  person: BooksPerson,
  path: string,
): Promise<BooksStatementView> {
  const read = await books(fixture, person, "GET", path);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksStatementView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

export async function postPayouts(
  fixture: BooksOrganisation,
  person: BooksPerson,
  value: string,
): Promise<BooksPayoutsResult> {
  const posted = await books(fixture, person, "POST", "/payouts", {
    month: value,
  });
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  const parsed = parseBooksPayoutsResult(posted.body);
  if (!parsed.ok) throw new Error("The payouts answer is not valid.");
  return parsed.value;
}

export function documentFile(
  fixture: BooksOrganisation,
  person: BooksPerson,
  documentId: string,
): Promise<Response> {
  return exports.default.fetch(
    `${controlBase(fixture.organisationId)}/books/documents/${documentId}/file`,
    { headers: commerceHeaders(person.session) },
  );
}

export function draftOf(body: unknown) {
  const parsed = parseBooksDraftView(body);
  if (!parsed.ok) throw new Error(`No draft: ${JSON.stringify(body)}`);
  return parsed.value;
}

const CAPITAL_IN_THE_BANK: BooksSetupRequest["openingLines"] = [
  { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
  { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
];

export async function setUpBooks(
  shop: BooksOrganisation & Readonly<{ owner: BooksPerson }>,
  firstMonth = booksDate().slice(0, 7),
  openingLines = CAPITAL_IN_THE_BANK,
): Promise<void> {
  const setUp = await books(shop, shop.owner, "POST", "/setup", {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth,
    taxMethod: "standard",
    openingMemo: "Opening balances",
    openingLines,
  });
  expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
  expect((await view(shop, shop.owner)).state).toBe("set_up");
}

type PageOperation = Readonly<{
  operation: string;
  input: unknown;
  shown?:
    "asset" | "fixed_entry" | "month_close" | "year" | "statement_accounts";
}>;

function pageOperation(path: string, body: unknown): PageOperation | null {
  const request = body as never;
  const record = (isRecord(body) ? body : {}) as Readonly<
    Record<string, unknown>
  >;
  const [, first, second, third] = path.split("/");
  if (first === "entries" && second === undefined)
    return { operation: "ledger_entry.post", input: manualEntryInput(request) };
  if (first === "entries" && third === "reverse")
    return {
      operation: "ledger_entry.reverse",
      input: { entryId: second, reason: record["memo"] },
    };
  if (first === "entries" && third === "correct")
    return {
      operation: "ledger_entry.correct",
      input: correctionInput(second ?? "", request),
    };
  if (first === "no-receipt")
    return {
      operation: "no_receipt_expense.post",
      input: noReceiptInput(request),
    };
  if (first === "bills" && second === undefined)
    return { operation: "books_bill.post", input: billInput(request) };
  if (first === "bills" && second === "pay")
    return { operation: "books_bill.pay", input: billPayInput(request) };
  if (first === "statement-lines" && third === "fee")
    return {
      operation: "provider_fee.post",
      input: { lineId: second, ...record },
    };
  if (first === "payouts")
    return { operation: "books_payouts.post", input: body };
  if (first === "months" && third === "stock")
    return { operation: "month_stock.post", input: { month: second } };
  if (first === "receipt-post-limit")
    return { operation: "ledger_receipt_limit.set", input: body };
  if (first === "office-rule")
    return { operation: "ledger_office_rule.adopt", input: body };
  if (first === "fixed-entries" && second === undefined)
    return {
      operation: "books_fixed_entry.add",
      input: fixedEntryInput(request),
      shown: "fixed_entry",
    };
  if (first === "fixed-entries" && third === "end")
    return {
      operation: "books_fixed_entry.end",
      input: { fixedEntryId: second, ...record },
      shown: "fixed_entry",
    };
  if (first === "months" && third === "fixed-entries")
    return { operation: "month_fixed_entries.post", input: { month: second } };
  if (first === "months" && third === "close")
    return {
      operation: "books_month.close",
      input: { month: second, ...record },
      shown: "month_close",
    };
  if (first === "assets" && second === undefined)
    return {
      operation: "books_asset.add",
      input: assetInput(request),
      shown: "asset",
    };
  if (first === "assets" && third === "retire")
    return {
      operation: "books_asset.retire",
      input: { assetId: second, ...record },
      shown: "asset",
    };
  if (first === "years" && third === "write-off")
    return {
      operation: "year_write_off.post",
      input: { year: second, amounts: record["amounts"] ?? null },
    };
  if (first === "years" && third === "tax-entries")
    return { operation: "year_tax_entries.post", input: { year: second } };
  if (first === "years" && third === "close")
    return {
      operation: "books_year.close",
      input: { year: second, ...record },
      shown: "year",
    };
  if (first === "statement-accounts" && second === undefined)
    return {
      operation: "statement_account.add",
      input: { closingDay: null, ...record },
      shown: "statement_accounts",
    };
  if (first === "statement-accounts" && third === "holder")
    return {
      operation: "card_holder.set",
      input: { subAccountCode: second, ...record },
      shown: "statement_accounts",
    };
  if (first === "payout-banks")
    return {
      operation: "payout_bank.set",
      input: { provider: second, ...record },
      shown: "statement_accounts",
    };
  return null;
}

async function shownAfter(
  fixture: BooksOrganisation,
  person: BooksPerson,
  change: PageOperation,
  answer: Readonly<{ status: number; body: unknown }>,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const done = answer.status === 200 && isRecord(answer.body);
  const outcome =
    done && isRecord(answer.body) && isRecord(answer.body["outcome"])
      ? answer.body["outcome"]
      : null;
  const input = isRecord(change.input) ? change.input : {};
  const read = (path: string) => books(fixture, person, "GET", path);
  if (change.shown === "month_close") {
    const refusedByCheck =
      isRecord(answer.body) &&
      answer.body["error"] === "month_close_checks_fail";
    if (outcome === null && !refusedByCheck) return answer;
    const query = new URLSearchParams({
      safeCount: String(input["safeCount"]),
      postSafeDifference: String(input["postSafeDifference"]),
    });
    const close = await read(
      `/months/${String(input["month"])}/close?${query}`,
    );
    if (close.status !== 200) return close;
    return {
      status: 200,
      body: {
        outcome: outcome?.["closed"] === true ? "closed" : "refused",
        postingStarted: outcome?.["postingStarted"] === true,
        close: close.body,
      },
    };
  }
  if (outcome === null)
    return done && isRecord(answer.body)
      ? { status: 200, body: answer.body["outcome"] }
      : answer;
  if (change.shown === "year") return read(`/years/${String(input["year"])}`);
  if (change.shown === "statement_accounts") return read("/statement-accounts");
  if (change.shown === "asset") {
    const assets = await engineAssets(fixture, person);
    const asset = assets.find((each) => each.assetId === outcome["assetId"]);
    if (asset === undefined) throw new Error("The books keep no such asset");
    return { status: 200, body: asset };
  }
  if (change.shown === "fixed_entry") {
    const listed = await read("/fixed-entries");
    const entries =
      isRecord(listed.body) && Array.isArray(listed.body["fixedEntries"])
        ? listed.body["fixedEntries"]
        : [];
    const entry: unknown = entries.find(
      (each: unknown) =>
        isRecord(each) && each["fixedEntryId"] === outcome["fixedEntryId"],
    );
    return entry === undefined ? listed : { status: 200, body: entry };
  }
  return { status: 200, body: outcome };
}

export async function books(
  fixture: BooksOrganisation,
  person: BooksPerson,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const change = method === "POST" ? pageOperation(path, body) : null;
  if (change === null)
    return send(
      `${controlBase(fixture.organisationId)}/books${path}`,
      person.session,
      method,
      body,
      idempotencyKey,
    );
  return shownAfter(
    fixture,
    person,
    change,
    await operate(
      fixture,
      person,
      change.operation,
      change.input,
      idempotencyKey,
    ),
  );
}

export async function view(
  fixture: BooksOrganisation,
  person: BooksPerson,
): Promise<BooksView> {
  const read = await books(fixture, person, "GET", "");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksView(read.body);
  if (!parsed.ok) throw new Error("The books answer is not valid.");
  return parsed.value;
}

export async function month(
  fixture: BooksOrganisation,
  person: BooksPerson,
  value: string,
): Promise<BooksMonthView> {
  const read = await books(fixture, person, "GET", `/months/${value}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksMonthView(read.body);
  if (!parsed.ok) throw new Error("The month answer is not valid.");
  return parsed.value;
}

export async function postedEntry(
  fixture: BooksOrganisation,
  person: BooksPerson,
  body: unknown,
): Promise<LedgerEntry> {
  if (
    !isRecord(body) ||
    typeof body.entryId !== "string" ||
    typeof body.period !== "string"
  )
    throw new Error(`No entry: ${JSON.stringify(body)}`);
  const found = (await month(fixture, person, body.period)).entries.find(
    (each) => each.entryId === body.entryId,
  );
  if (found === undefined) throw new Error(`No entry ${body.entryId}`);
  return found;
}

export function row(view: BooksMonthView, accountCode: string) {
  return view.trialBalance.rows.find(
    (each) => each.accountCode === accountCode,
  );
}

export function entryId(body: unknown): string {
  if (!isRecord(body) || typeof body.entryId !== "string")
    throw new Error(`No entry: ${JSON.stringify(body)}`);
  return body.entryId;
}

export { toolValue } from "./tool-answer-support";

export function photo(width: number, height: number, salt: number): Uint8Array {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const header = new DataView(bytes.buffer);
  header.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  header.setUint32(16, width);
  header.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 2;
  bytes[33] = salt;
  return bytes;
}

export async function confirm(
  fixture: BooksOrganisation,
  person: BooksPerson,
  draftId: string,
  row: Readonly<{
    bookDate: string;
    memo: string;
    counterparty: string;
    amount: number;
    credit: Readonly<{ accountCode: string; subAccountCode?: string }>;
  }>,
): Promise<LedgerEntry> {
  const confirmed = await books(
    fixture,
    person,
    "POST",
    `/drafts/${draftId}/confirm`,
    {
      version: 1,
      bookDate: row.bookDate,
      memo: row.memo,
      counterparty: row.counterparty,
      lines: [
        { accountCode: "supplies", side: "debit", amount: row.amount },
        { ...row.credit, side: "credit", amount: row.amount },
      ],
    },
  );
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  const draft = draftOf(confirmed.body);
  const entries = (await month(fixture, person, row.bookDate.slice(0, 7)))
    .entries;
  const entry = entries.find((each) => each.entryId === draft.entryId);
  if (entry === undefined) throw new Error(`No entry for ${draftId}`);
  return entry;
}

export async function readReturn(
  fixture: BooksOrganisation,
  person: BooksPerson,
  year: string,
  kind: "consumption" | "corporate" | "local" | "income" | "assets",
): Promise<BooksReturnView> {
  const read = await books(
    fixture,
    person,
    "GET",
    `/years/${year}/returns/${kind}`,
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksReturnView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

async function engineBooks(fixture: BooksOrganisation, person: BooksPerson) {
  const books = await view(fixture, person);
  if (books.state !== "set_up") throw new Error("The books are not set up");
  const ledger = await organisationLedger(
    env,
    fixture.organisationId,
    books.books.booksId,
  );
  if (ledger === null) throw new Error("No ledger client");
  return { ledger, booksId: books.books.booksId };
}

async function engineAssets(
  fixture: BooksOrganisation,
  person: BooksPerson,
): Promise<readonly LedgerFixedAsset[]> {
  const { ledger, booksId } = await engineBooks(fixture, person);
  const listed = await ledger.listFixedAssets(booksId);
  if (!listed.ok) throw new Error(JSON.stringify(listed));
  return listed.value.fixedAssets;
}

export async function addEngineAsset(
  fixture: BooksOrganisation,
  person: BooksPerson,
  asset: Omit<AddLedgerFixedAsset, "requestKey" | "actor">,
): Promise<LedgerFixedAsset> {
  const { ledger, booksId } = await engineBooks(fixture, person);
  const added = await ledger.addFixedAsset(booksId, {
    ...asset,
    requestKey: `journey.${crypto.randomUUID()}`,
    actor: { kind: "person", id: "journey" },
  });
  if (!added.ok) throw new Error(JSON.stringify(added));
  return added.value;
}

function formBoxes(view: BooksReturnView, code: string, numberJa?: string) {
  const form = view.forms.find(
    (each) =>
      each.code === code &&
      (numberJa === undefined || each.numberJa === numberJa),
  );
  if (form === undefined) throw new Error(`No form ${code} ${numberJa ?? ""}`);
  return form.boxes;
}

export function returnTexts(
  view: BooksReturnView,
  code: string,
  numberJa?: string,
) {
  return Object.fromEntries(
    formBoxes(view, code, numberJa)
      .filter((each) => each.amount === null)
      .map((each) => [each.box, each.text]),
  );
}

export function returnBoxes(
  view: BooksReturnView,
  code: string,
  numberJa?: string,
) {
  return Object.fromEntries(
    formBoxes(view, code, numberJa)
      .filter((each) => each.amount !== null)
      .map((each) => [each.box, each.amount]),
  );
}

function ledgerCall(
  request: Request,
  path: string,
  method: string | undefined,
): boolean {
  return (
    new URL(request.url).pathname.endsWith(path) &&
    (method === undefined || request.method === method)
  );
}

function withLedger(
  fetch: (request: Request) => Promise<Response>,
): typeof env {
  return new Proxy(env, {
    get(target, key, receiver) {
      if (key === "LEDGER") return { fetch };
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
}

export function ledgerFailing(path: string, method?: string): typeof env {
  return withLedger((request) =>
    ledgerCall(request, path, method)
      ? Promise.reject(new Error("The ledger engine is away"))
      : env.LEDGER.fetch(request),
  );
}

function ledgerLosingAnswers(path: string, method?: string): typeof env {
  return withLedger(async (request) => {
    const lost = ledgerCall(request, path, method);
    const answer = await env.LEDGER.fetch(request);
    if (lost) throw new Error("The answer of the ledger engine is lost");
    return answer;
  });
}

export function ledgerHolding(path: string, method?: string) {
  let reach = () => {};
  let release = () => {};
  const reached = new Promise<void>((resolve) => (reach = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  let held = false;
  return {
    reached,
    release: () => release(),
    env: withLedger(async (request) => {
      if (!held && ledgerCall(request, path, method)) {
        held = true;
        reach();
        await released;
      }
      return env.LEDGER.fetch(request);
    }),
  };
}

export async function confirmOlderCard(
  shop: BooksOrganisation,
  owner: Readonly<{ userId: string; personId: string }>,
  rawCommand: unknown,
  path: string,
): Promise<() => Promise<unknown>> {
  const scope = await requireOrganisationExecutionScope(
    env,
    shop.organisationId,
  );
  const now = Date.now();
  const id = crypto.randomUUID();
  const staged = await createOperatorConfigurationDraft({
    scope,
    authorizeCommit: () => Promise.resolve(),
    draftId: `draft_${id}`,
    caseId: `case_${id}`,
    actorUserId: owner.userId,
    actorPersonId: owner.personId,
    rawCommand,
    mutationId: `mutation_${id}`,
    now,
    expiresAt: now + 600_000,
  });
  if (!staged.ok) throw new Error(JSON.stringify(staged.error));
  const { draftId, commandDigest } = staged.value;
  const confirmIn = (bindings: typeof env) =>
    confirmOperatorConfigurationDraft({
      db: scope.database,
      env: bindings,
      organisationId: scope.organisationId,
      draftId,
      actorUserId: owner.userId,
      actorRole: "owner",
      previewCode: previewCode(commandDigest),
      now: Date.now(),
    });
  expect(await confirmIn(ledgerLosingAnswers(path, "POST"))).toEqual({
    ok: false,
    error: { code: "books_unavailable" },
  });
  return () => confirmIn(env);
}

export async function monthState(
  fixture: MemoryFixture,
  person: Member,
  value: string,
): Promise<string> {
  const read = await books(fixture, person, "GET", "");
  const { periods } = read.body as {
    periods: { month: string; state: string }[];
  };
  return periods.find((each) => each.month === value)?.state ?? "none";
}
