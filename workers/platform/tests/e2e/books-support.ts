// The requests of the Books journeys (Plan 110): the control routes of the
// Books page as the Portal sends them, and the answers as the page reads them.
import { exports } from "cloudflare:workers";
import { expect } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  parseBooksDraftView,
  parseBooksMonthView,
  parseBooksView,
  type BooksMonthView,
  type BooksView,
  type BooksSetupRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  parseBooksReturnView,
  type BooksReturnView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import {
  ledgerLocalDate,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { commerceHeaders } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";

/** The Organisation of a Books journey. */
type BooksOrganisation = Readonly<{ organisationId: OrganisationId }>;
/** A person of a Books journey, by the Portal session. */
type BooksPerson = Readonly<{ session: IssuedControlSession }>;

/**
 * Add a receipt as the Portal sends it: a form with the file, its date and,
 * from the Register, who paid.
 */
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
  const headers = commerceHeaders(person.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `${controlBase(fixture.organisationId)}/books/receipts`,
    { method: "POST", headers, body: form },
  );
  return { status: response.status, body: await response.json() };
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

/** ¥1,000,000 of capital in the bank: the default opening entry. */
const CAPITAL_IN_THE_BANK: BooksSetupRequest["openingLines"] = [
  { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
  { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
];

/**
 * The setup of a company's books in Tokyo. The first month is this month,
 * and the opening entry is ¥1,000,000 of capital in the bank, unless the
 * journey gives others.
 */
export async function setUpBooks(
  shop: BooksOrganisation & Readonly<{ owner: BooksPerson }>,
  firstMonth = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo").slice(
    0,
    7,
  ),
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

export function books(
  fixture: BooksOrganisation,
  person: BooksPerson,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  return send(
    `${controlBase(fixture.organisationId)}/books${path}`,
    person.session,
    method,
    body,
    idempotencyKey,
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

/** The tool's value, which the model receives as JSON inside JSON. */
export function toolValue(raw: string): unknown {
  const message = JSON.parse(JSON.parse(raw) as string) as { output: string };
  return JSON.parse(message.output) as unknown;
}

/**
 * A PNG that states width × height pixels. The engine reads only the header,
 * so the image needs no pixel data; `salt` makes each file new.
 */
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

/** Confirms a waiting row as one expense of supplies and its credit line. */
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

/** A tax return of a business year, as the Returns sheet reads it. */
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

/** The amount of each box of one form that has an amount, by its number. */
export function returnBoxes(view: BooksReturnView, code: string) {
  const form = view.forms.find((each) => each.code === code);
  if (form === undefined) throw new Error(`No form ${code}`);
  return Object.fromEntries(
    form.boxes
      .filter((each) => each.amount !== null)
      .map((each) => [each.box, each.amount]),
  );
}
