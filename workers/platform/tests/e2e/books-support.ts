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
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { commerceHeaders } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import type { Member, MemoryFixture } from "./memory-support";

/**
 * Add a receipt as the Portal sends it: a form with the file, its date and,
 * from the Register, who paid.
 */
export async function addReceipt(
  fixture: MemoryFixture,
  person: Member,
  bytes: Uint8Array,
  bookDate: string,
  paidBy?: "drawer" | "card" | "me",
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("bookDate", bookDate);
  if (paidBy !== undefined) form.set("paidBy", paidBy);
  form.set("file", new File([bytes], "receipt.png", { type: "image/png" }));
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
  fixture: MemoryFixture,
  person: Member,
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

export function books(
  fixture: MemoryFixture,
  person: Member,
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
  fixture: MemoryFixture,
  person: Member,
): Promise<BooksView> {
  const read = await books(fixture, person, "GET", "");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksView(read.body);
  if (!parsed.ok) throw new Error("The books answer is not valid.");
  return parsed.value;
}

export async function month(
  fixture: MemoryFixture,
  person: Member,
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
