import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import { LEDGER_STATEMENT_LINE_SOURCE } from "@kiji-kinetics/ledger-contracts";
import type {
  LedgerActor,
  LedgerBooksState,
  LedgerDocument,
  LedgerDocumentList,
  LedgerDocumentQuery,
  LedgerDraft,
  LedgerEntry,
  LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import type {
  BooksDraftConfirmRequest,
  BooksDraftDismissRequest,
  BooksNoReceiptRequest,
  BooksPayer,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  booksBillSubAccount,
  readUnlinkedSender,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  readBillSupplier,
  supplierOfBill,
  supplierPayable,
  writeBillLots,
} from "./bills";
import { purchaseLines } from "./invoice-state";
import { afterRowPost, waitingLineRow } from "./statements";

import {
  NOT_SET_UP,
  boundLedger,
  ensureSubAccount,
  failure,
  fromLedger,
  personActor,
  subAccountCodeOf,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";

export type BooksMember = Readonly<{
  userId: string;
  isOwner: boolean;
  name: string;
}>;

export type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;
type PayerLine = Readonly<{ accountCode: string; subAccountCode?: string }>;

type PayerCredit = Readonly<{
  line: PayerLine;
  counterparty?: string;
  registrationNumber?: string;
}>;

export type BooksReceiptFile = Readonly<{
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
}>;

export async function listWaitingDrafts(
  scope: BooksScope,
): Promise<BooksResult<readonly LedgerDraft[]>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const listed = await bound.value.ledger.listDrafts(bound.value.booksId);
  return listed.ok
    ? { ok: true, value: listed.value.drafts }
    : { ok: false, error: failure(listed) };
}

export async function addReceipt(
  scope: BooksScope,
  input: Readonly<{
    member: BooksMember;
    bookDate: string;
    payer: BooksPayer | null;
    file: BooksReceiptFile;
    env: Env;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const actor = personActor(input.member.userId);
  const credit = await creditOf(scope, ledger, booksId, input);
  if (!credit.ok) return credit;
  const document = await keepReceiptFile(ledger, booksId, input.file, actor);
  if (!document.ok) return document;
  const documentId = document.value;
  const draft = await ledger.createDraft(booksId, {
    bookDate: input.bookDate,
    source: { kind: "receipt", id: documentId },
    memo: "",
    ...supplierFacts(credit.value),
    lines: [
      { side: "debit" },
      { side: "credit", ...(credit.value?.line ?? {}) },
    ],
    documentIds: [documentId],
    actor,
  });
  if (!draft.ok)
    return {
      ok: false,
      error:
        draft.code === "draft_exists"
          ? { code: "receipt_already_added", status: 409 }
          : failure(draft),
    };
  return { ok: true, value: draft.value };
}

export async function postNoReceipt(
  scope: BooksScope,
  input: Readonly<{
    member: BooksMember;
    requestKey: string;
    request: BooksNoReceiptRequest;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { request } = input;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const source = { kind: "no_receipt", id: input.requestKey };
  const stated = await purchaseLines(ledger, booksId, state.value, {
    bookDate: request.bookDate,
    counterparty: request.payee,
    registrationNumber: null,
    hasPaper: false,
    source,
    lines: [
      {
        accountCode: request.accountCode,
        side: "debit",
        amount: request.amount,
        ...(request.taxCategory === undefined
          ? {}
          : { taxCategory: request.taxCategory }),
        memo: request.purpose,
      },
    ],
  });
  if (!stated.ok) return stated;
  const [expense] = stated.value;
  if (expense === undefined)
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  if (request.statementLineId !== undefined)
    return noReceiptOfLine(scope, {
      userId: input.member.userId,
      lineId: request.statementLineId,
      request,
      expense,
    });
  const credit = await payerLine(
    ledger,
    booksId,
    state.value,
    request.paidBy,
    input.member,
    request.cardCode,
  );
  if (!credit.ok) return credit;
  return fromLedger(
    await ledger.post(booksId, {
      bookDate: request.bookDate,
      source,
      memo: request.purpose,
      counterparty: request.payee,
      actor: personActor(input.member.userId),
      lines: [
        expense,
        { ...credit.value, side: "credit", amount: request.amount },
      ],
    }),
  );
}

async function noReceiptOfLine(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    lineId: string;
    request: BooksNoReceiptRequest;
    expense: LedgerLineInput;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const waiting = await waitingLineRow(scope, input.lineId);
  if (!waiting.ok) return waiting;
  const { line, draft } = waiting.value;
  const own = draft.lines[0];
  if (
    own === undefined ||
    own.accountCode === null ||
    input.request.amount !== Math.abs(line.amount)
  )
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const posted = await ledger.confirmDraft(booksId, draft.draftId, {
    version: draft.version,
    bookDate: line.date,
    memo: input.request.purpose,
    counterparty: input.request.payee,
    actor: personActor(input.userId),
    lines: [
      {
        accountCode: own.accountCode,
        ...(own.subAccountCode === null
          ? {}
          : { subAccountCode: own.subAccountCode }),
        side: own.side,
        amount: Math.abs(line.amount),
        memo: own.memo,
      },
      { ...input.expense, side: own.side === "debit" ? "credit" : "debit" },
    ],
  });
  if (!posted.ok) return { ok: false, error: failure(posted) };
  const matched = await afterRowPost(scope, {
    userId: input.userId,
    draft: posted.value,
  });
  if (!matched.ok) return matched;
  return fromLedger(await ledger.readEntry(booksId, posted.value.entryId));
}

export type BooksMessageDraft = Readonly<{
  bookDate: string;
  memo: string;
  counterparty: string | null;
  payer: BooksPayer | null;
  lines: readonly Readonly<{
    accountCode: string | null;
    taxCategory: string | null;
    amount: number;
  }>[];
}>;

export async function stageMessageDraft(
  scope: BooksScope,
  input: Readonly<{
    member: BooksMember;
    sourceId: string;
    draft: BooksMessageDraft;
    file: BooksReceiptFile | null;
    env: Env;
  }>,
): Promise<BooksResult<Readonly<{ draftId: string | null }>>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { draft } = input;
  const actor = { kind: "agent" as const, id: input.member.userId };
  const credit = await creditOf(scope, ledger, booksId, {
    payer: draft.payer,
    member: input.member,
    env: input.env,
  });
  if (!credit.ok) return credit;
  const supplier = supplierFacts(credit.value);
  const document =
    input.file === null
      ? null
      : await keepReceiptFile(ledger, booksId, input.file, actor);
  if (document !== null && !document.ok) return document;
  const source =
    document === null
      ? { kind: "message", id: input.sourceId }
      : { kind: "receipt", id: document.value };
  const created = await ledger.createDraft(booksId, {
    bookDate: draft.bookDate,
    source,
    memo: draft.memo,
    ...(draft.counterparty === null
      ? {}
      : { counterparty: draft.counterparty }),
    ...supplier,
    lines: [
      ...draft.lines.map((line) => ({
        side: "debit" as const,
        amount: line.amount,
        ...(line.accountCode === null ? {} : { accountCode: line.accountCode }),
        ...(line.taxCategory === null ? {} : { taxCategory: line.taxCategory }),
      })),
      {
        side: "credit" as const,
        amount: draft.lines.reduce((sum, line) => sum + line.amount, 0),
        ...(credit.value?.line ?? {}),
      },
    ],
    ...(document === null ? {} : { documentIds: [document.value] }),
    actor,
  });
  if (created.ok)
    return {
      ok: true,
      value: {
        draftId:
          created.value.state === "waiting" ? created.value.draftId : null,
      },
    };
  if (created.code !== "draft_exists")
    return { ok: false, error: failure(created) };
  const waiting = await listWaitingDrafts(scope);
  if (!waiting.ok) return waiting;
  const same = waiting.value.find(
    (each) => each.source.kind === source.kind && each.source.id === source.id,
  );
  return { ok: true, value: { draftId: same?.draftId ?? null } };
}

export async function confirmBooksDraft(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    draftId: string;
    request: BooksDraftConfirmRequest;
    env: Env;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { lots, supplierChecked, registrationNumber, ...request } =
    input.request;
  const actor = personActor(input.userId);
  const draft = await ledger.readDraft(booksId, input.draftId);
  if (!draft.ok) return fromLedger(draft);
  if (
    readUnlinkedSender(draft.value.reason) !== null &&
    supplierChecked !== true
  )
    return {
      ok: false,
      error: { code: "books_supplier_unchecked", status: 409 },
    };
  const invalid = {
    ok: false as const,
    error: { code: "books_request_invalid", status: 422 },
  };
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const counterparty = request.counterparty ?? draft.value.counterparty;
  const billCode = booksBillSubAccount(request.lines);
  if (billCode === null) {
    if (lots !== undefined) return invalid;
    const lines = await rowLines(ledger, booksId, state.value, draft.value, {
      bookDate: request.bookDate,
      counterparty,
      registrationNumber:
        registrationNumber === undefined
          ? draft.value.registrationNumber
          : registrationNumber,
      lines: request.lines,
    });
    if (!lines.ok) return lines;
    const confirmed = fromLedger(
      await ledger.confirmDraft(booksId, input.draftId, {
        ...request,
        ...(registrationNumber === undefined ? {} : { registrationNumber }),
        lines: [...lines.value],
        actor,
      }),
    );
    return confirmed.ok
      ? afterRowPost(scope, {
          userId: input.userId,
          draft: confirmed.value,
        })
      : confirmed;
  }
  if (registrationNumber !== undefined) return invalid;
  const reach = {
    env: input.env,
    db: scope.db,
    organisationId: scope.organisationId,
  };
  const supplier = await supplierOfBill(reach, billCode);
  if (!supplier.ok) return supplier;
  const supplierNumber = supplier.value.invoiceRegistrationNumber;
  const lines = await purchaseLines(ledger, booksId, state.value, {
    bookDate: request.bookDate,
    counterparty,
    registrationNumber: supplierNumber,
    hasPaper: true,
    source: draft.value.source,
    lines: request.lines,
  });
  if (!lines.ok) return lines;
  const confirmed = fromLedger(
    await ledger.confirmDraft(booksId, input.draftId, {
      ...request,
      registrationNumber: supplierNumber,
      lines: lines.value,
      actor,
    }),
  );
  if (!confirmed.ok || lots === undefined) return confirmed;
  const written = await writeBillLots(reach, {
    userId: input.userId,
    supplierId: supplier.value.supplierId,
    currency: state.value.books.currency,
    entryId: confirmed.value.entryId,
    lots,
  });
  return written.ok ? confirmed : written;
}

const PURCHASE_ROWS: ReadonlySet<string> = new Set([
  "receipt",
  "message",
  LEDGER_STATEMENT_LINE_SOURCE,
]);

async function rowLines(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  draft: LedgerDraft,
  input: Readonly<{
    bookDate: string;
    counterparty: string;
    registrationNumber: string | null;
    lines: readonly LedgerLineInput[];
  }>,
): Promise<BooksResult<readonly LedgerLineInput[]>> {
  if (!PURCHASE_ROWS.has(draft.source.kind))
    return { ok: true, value: input.lines };
  return purchaseLines(ledger, booksId, state, {
    bookDate: input.bookDate,
    counterparty: input.counterparty === "" ? null : input.counterparty,
    registrationNumber: input.registrationNumber,
    hasPaper: draft.documentIds.length > 0,
    source: draft.source,
    lines: input.lines,
  });
}

export async function dismissBooksDraft(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    draftId: string;
    request: BooksDraftDismissRequest;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.dismissDraft(bound.value.booksId, input.draftId, {
      ...input.request,
      actor: personActor(input.userId),
    }),
  );
}

export async function searchBooksDocuments(
  scope: BooksScope,
  query: LedgerDocumentQuery,
): Promise<BooksResult<LedgerDocumentList>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.listDocuments(bound.value.booksId, query),
  );
}

export async function readBooksDocument(
  scope: BooksScope,
  documentId: string,
): Promise<BooksResult<LedgerDocument>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.readDocument(bound.value.booksId, documentId),
  );
}

export async function readBooksDocumentFile(
  scope: BooksScope,
  documentId: string,
): Promise<BooksResult<Response>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.readDocumentFile(bound.value.booksId, documentId),
  );
}

export async function keepReceiptFile(
  ledger: LedgerClient,
  booksId: string,
  file: BooksReceiptFile,
  actor: LedgerActor,
): Promise<BooksResult<string>> {
  const document = await ledger.addDocument(booksId, {
    ...file,
    kind: file.contentType === "application/pdf" ? "bill" : "receipt_photo",
    actor,
  });
  return document.ok
    ? { ok: true, value: document.value.documentId }
    : { ok: false, error: failure(document) };
}

async function creditOf(
  scope: BooksScope,
  ledger: LedgerClient,
  booksId: string,
  input: Readonly<{ payer: BooksPayer | null; member: BooksMember; env: Env }>,
): Promise<BooksResult<PayerCredit | null>> {
  const { payer } = input;
  if (payer === null) return { ok: true, value: null };
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  if (payer.paidBy !== "on_account") {
    const line = await payerLine(
      ledger,
      booksId,
      state.value,
      payer.paidBy,
      input.member,
      payer.paidBy === "card" ? payer.cardCode : undefined,
    );
    return line.ok ? { ok: true, value: { line: line.value } } : line;
  }
  const supplier = await readBillSupplier(
    { env: input.env, db: scope.db, organisationId: scope.organisationId },
    payer.supplierId,
  );
  if (!supplier.ok) return supplier;
  const payable = await supplierPayable(
    ledger,
    booksId,
    state.value,
    supplier.value,
  );
  if (!payable.ok) return payable;
  return {
    ok: true,
    value: {
      line: payable.value.line,
      counterparty: payable.value.counterparty,
      ...(payable.value.registrationNumber === null
        ? {}
        : { registrationNumber: payable.value.registrationNumber }),
    },
  };
}

function supplierFacts(
  credit: PayerCredit | null,
): Readonly<{ counterparty?: string; registrationNumber?: string }> {
  return {
    ...(credit?.counterparty === undefined
      ? {}
      : { counterparty: credit.counterparty }),
    ...(credit?.registrationNumber === undefined
      ? {}
      : { registrationNumber: credit.registrationNumber }),
  };
}

export async function setUpState(
  ledger: LedgerClient,
  booksId: string,
): Promise<BooksResult<SetUpState>> {
  const state = await ledger.readBooks(booksId);
  if (!state.ok) return { ok: false, error: failure(state) };
  return state.value.state === "set_up"
    ? { ok: true, value: state.value }
    : { ok: false, error: NOT_SET_UP };
}

export type SetUpBooks = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
}>;

export async function bindSetUpBooks(
  scope: BooksScope,
): Promise<BooksResult<SetUpBooks>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  return { ok: true, value: { ledger, booksId, state: state.value } };
}

async function payerLine(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  paidBy: Exclude<BooksPayer["paidBy"], "on_account">,
  member: BooksMember,
  cardCode?: string,
): Promise<BooksResult<PayerLine>> {
  const account = (code: string) =>
    state.accounts.find((each) => each.code === code);
  const line = (accountCode: string): BooksResult<PayerLine> =>
    account(accountCode) === undefined
      ? { ok: false, error: { code: "books_account_missing", status: 409 } }
      : { ok: true, value: { accountCode } };
  if (paidBy === "drawer") return line("suspense_payments");
  if (paidBy === "me" && member.isOwner)
    return line(
      state.books.form === "company" ? "officer_loans" : "owner_contributions",
    );
  const payables = account("other_payables");
  if (payables === undefined) return line("other_payables");
  if (paidBy === "card") {
    const cards = payables.subAccounts.filter((sub) => sub.role === "card");
    const card =
      cardCode === undefined
        ? cards.length === 1
          ? cards[0]
          : undefined
        : cards.find((sub) => sub.code === cardCode);
    if (cardCode !== undefined && card === undefined)
      return { ok: false, error: { code: "books_card_unknown", status: 422 } };
    return {
      ok: true,
      value:
        card === undefined
          ? { accountCode: payables.code }
          : { accountCode: payables.code, subAccountCode: card.code },
    };
  }
  const code = subAccountCodeOf("member", member.userId);
  const name = member.name.trim().slice(0, 80) || "Member";
  const added = await ensureSubAccount(ledger, booksId, payables, {
    code,
    nameJa: name,
    nameEn: name,
    role: "person",
  });
  if (!added.ok) return added;
  return {
    ok: true,
    value: { accountCode: payables.code, subAccountCode: code },
  };
}
