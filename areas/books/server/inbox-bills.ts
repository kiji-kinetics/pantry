import { sha256Hex } from "@kiji-kinetics/std";
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
import type {
  BooksInboxBillOutcome,
  BooksInboxBillStage,
} from "@kiji-kinetics/area-books-contract/server/inbox-bills";
import {
  unlinkedSenderReason,
  type BooksSupplier,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { requestBooksReceiptRead } from "./actors/receipt-read";
import { booksSuppliers, readBillSupplier, supplierPayable } from "./bills";
import {
  boundLedger,
  failure,
  fromLedger,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState } from "./receipts";

const INBOX_BILL_SOURCE = "inbox_bill";
const READ_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function stageInboxBill(
  scope: BooksScope,
  input: Omit<BooksInboxBillStage, "db" | "organisationId">,
): Promise<BooksResult<BooksInboxBillOutcome>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const source = {
    kind: INBOX_BILL_SOURCE,
    id: await sha256Hex(input.file.bytes),
  };
  const supplier = await billSupplier(
    { env: input.env, db: scope.db, organisationId: scope.organisationId },
    input.supplier,
  );
  if (!supplier.ok) return supplier;
  const payable = await supplierPayable(
    ledger,
    booksId,
    state.value,
    supplier.value,
  );
  if (!payable.ok) return payable;
  const earlier = await rowOfSource(scope, source);
  if (earlier !== null) return { ok: true, value: earlier };
  const actor = { kind: "agent" as const, id: "inbox" };
  const document = fromLedger(
    await ledger.addDocument(booksId, { ...input.file, kind: "bill", actor }),
  );
  if (!document.ok) return document;
  const same = await rowOfDocument(scope, document.value);
  if (same !== null) return { ok: true, value: same };
  const created = await ledger.createDraft(booksId, {
    bookDate: ledgerLocalDate(
      new Date(input.receivedAt).toISOString(),
      state.value.timeZone,
    ),
    source,
    memo: "",
    counterparty: payable.value.counterparty,
    ...(payable.value.registrationNumber === null
      ? {}
      : { registrationNumber: payable.value.registrationNumber }),
    ...(input.supplier.kind === "named"
      ? { reason: unlinkedSenderReason(input.supplier.senderAddress) }
      : {}),
    lines: [{ side: "debit" }, { side: "credit", ...payable.value.line }],
    documentIds: [document.value.documentId],
    actor,
  });
  if (!created.ok)
    return created.code === "draft_exists"
      ? { ok: true, value: { kind: "set_aside" } }
      : { ok: false, error: failure(created) };
  const draft = created.value;
  if (draft.state !== "waiting")
    return {
      ok: true,
      value: { kind: draft.state === "posted" ? "in_books" : "set_aside" },
    };
  const read =
    input.reader !== null &&
    READ_TYPES.includes(input.file.contentType) &&
    (await requestBooksReceiptRead(input.env, {
      organisationId: scope.organisationId,
      draftId: draft.draftId,
      documentIds: draft.documentIds,
      authority: input.reader,
      controlSessionId: null,
    }));
  return {
    ok: true,
    value: { kind: "staged", draftId: draft.draftId, read },
  };
}

type SupplierReach = Parameters<typeof readBillSupplier>[0];

async function billSupplier(
  reach: SupplierReach,
  supplier: BooksInboxBillStage["supplier"],
): Promise<BooksResult<BooksSupplier>> {
  if (supplier.kind === "linked")
    return readBillSupplier(reach, supplier.supplierId);
  const listed = await booksSuppliers.use().list(reach);
  if (!listed.ok)
    return { ok: false, error: { code: "commerce_unavailable", status: 503 } };
  const named = plainName(supplier.named);
  const number = named.replace(/[\s-]/gu, "").toUpperCase();
  const byNumber = /^T[0-9]{13}$/u.test(number)
    ? listed.value.filter((each) => each.invoiceRegistrationNumber === number)
    : [];
  const found =
    byNumber.length > 0
      ? byNumber
      : listed.value.filter((each) => plainName(each.displayName) === named);
  return found.length === 1
    ? { ok: true, value: found[0]! }
    : { ok: false, error: { code: "books_supplier_not_found", status: 404 } };
}

function plainName(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

async function rowOfDocument(
  scope: BooksScope,
  document: Readonly<{ documentId: string; entryIds: readonly string[] }>,
): Promise<BooksInboxBillOutcome | null> {
  if (document.entryIds.length > 0) return { kind: "in_books" };
  const bound = await boundLedger(scope);
  if (!bound.ok) return null;
  const waiting = await bound.value.ledger.listDrafts(bound.value.booksId);
  const same = waiting.ok
    ? waiting.value.drafts.find(
        (each) =>
          each.state === "waiting" &&
          each.documentIds.includes(document.documentId),
      )
    : undefined;
  return same === undefined ? null : { kind: "waiting", draftId: same.draftId };
}

async function rowOfSource(
  scope: BooksScope,
  source: Readonly<{ kind: string; id: string }>,
): Promise<BooksInboxBillOutcome | null> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return null;
  const { ledger, booksId } = bound.value;
  const [waiting, posted] = await Promise.all([
    ledger.listDrafts(booksId),
    ledger.listEntries(booksId, {
      sourceKind: source.kind,
      sourceId: source.id,
    }),
  ]);
  const same = waiting.ok
    ? waiting.value.drafts.find(
        (each) =>
          each.state === "waiting" &&
          each.source.kind === source.kind &&
          each.source.id === source.id,
      )
    : undefined;
  if (same !== undefined) return { kind: "waiting", draftId: same.draftId };
  return posted.ok && posted.value.entries.length > 0
    ? { kind: "in_books" }
    : null;
}
