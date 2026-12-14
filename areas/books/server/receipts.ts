// The receipts of the shop (Plan 110, phase 5): Add a receipt with who paid,
// the rows that wait, "No receipt" and the search of the documents. A
// receipt's file is the source of its row, and a confirm carries the version
// of the row that the page showed. Who paid names the credit line: the
// drawer clears 仮払金 of the day close, a card of the shop credits 未払金, a
// member credits 未払金 of that person, or 役員借入金 or 事業主借 for the owner,
// and a supplier's bill on account credits 買掛金 of the supplier (bills.ts).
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

/** The member who adds a receipt or pays an expense. */
export type BooksMember = Readonly<{
  userId: string;
  /** The owner of the Organisation: the director or the sole proprietor. */
  isOwner: boolean;
  /** The name of a sub-account of 未払金 when the member paid. */
  name: string;
}>;

export type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;
type PayerLine = Readonly<{ accountCode: string; subAccountCode?: string }>;

/** The credit line of who paid, and the supplier of a bill on account. */
type PayerCredit = Readonly<{
  line: PayerLine;
  counterparty?: string;
  registrationNumber?: string;
}>;

/** The file of a receipt: a photo or a PDF, at most 10 MB. */
export type BooksReceiptFile = Readonly<{
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
}>;

/** Each draft that waits for a person, of every month. */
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

/**
 * Adds a receipt for a member (Add a receipt), from the Books page or the
 * Register: the file becomes a document of the books, and a row waits in the
 * journal of its date for a person to fill in and confirm. When the member
 * says who paid, the credit line of the row names its account. The document
 * is the source of the row, so the same file a second time adds nothing.
 */
export async function addReceipt(
  scope: BooksScope,
  input: Readonly<{
    member: BooksMember;
    bookDate: string;
    payer: BooksPayer | null;
    file: BooksReceiptFile;
    /** The bindings that the read of a supplier needs (bills.ts). */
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

/**
 * "No receipt": posts an expense whose receipt is lost, with the payee as its
 * counterparty and the purpose as its memo. It needs no document. A purchase
 * line takes 少額特例 under ¥10,000 with tax, else 控除不可. The key of the
 * request is the source, so a second send posts nothing.
 */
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
  // With no receipt, a purchase takes 少額特例 under ¥10,000, else 控除不可.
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

/**
 * "No receipt" on a bank or card line: the line's row posts the expense
 * with the line's amount and date, the payee and the purpose, and the
 * entry matches the line. The expense pays the line, so who paid is the
 * line's account.
 */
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
      // A refund of a card is an expense the other way.
      { ...input.expense, side: own.side === "debit" ? "credit" : "debit" },
    ],
  });
  if (!posted.ok) return { ok: false, error: failure(posted) };
  const matched = await afterRowPost(scope, {
    userId: input.userId,
    draft: posted.value,
  });
  if (!matched.ok) return matched;
  return fromLedger(await ledger.readEntry(booksId, posted.value.entryId!));
}

/** An expense in a person's words, as Sous Chef stages it. */
export type BooksMessageDraft = Readonly<{
  bookDate: string;
  /** What it was for. */
  memo: string;
  /** The shop or the person paid. */
  counterparty: string | null;
  payer: BooksPayer | null;
  /** One line for each expense account; the confirm fills a missing account. */
  lines: readonly Readonly<{
    accountCode: string | null;
    taxCategory: string | null;
    amount: number;
  }>[];
}>;

/**
 * Stages an expense from a person's words as a row that waits, such as "I
 * paid 1,200 for milk from the drawer", with the photo or the PDF of the
 * receipt when the person sent one in the chat or in Slack. Sous Chef wrote it
 * for the member who asked, so its actor is the agent with the member's id. It
 * posts nothing: an admin or the owner confirms it. The source of the row is
 * the file, as for Add a receipt, else the key of the call; so the same call
 * again, or the same file again, adds no second row. The answer then names the
 * row that waits, or null when a person already confirmed or dismissed it.
 */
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
  // A bill on account names its supplier, not the shop that Sous Chef heard.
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
  // A repeat of the same request answers the first row, also after a person
  // posted or dismissed it.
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

/**
 * Posts a waiting row as the member confirms it. The engine refuses a row
 * that changed since the page showed it (`decision_stale`). The person can
 * correct a misread T-number, or clear it with null. A purchase row gets the
 * invoice state of each purchase line on its date (`purchaseLines`). A
 * supplier's bill takes the T-number of the Supplier Directory: a T-number
 * that the bill prints or that a person types never gives its credit, so its
 * confirm sends none. The bill then writes the invoice cost of the lots that
 * the person named; a repeat of the same confirm finishes the lots of a
 * confirm that stopped there. A bill from a mail sender that is not linked to
 * its supplier needs the person's check of the supplier
 * (`books_supplier_unchecked`).
 */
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
  // A bill from a mail sender with no link to its supplier posts only after
  // the person checked the supplier.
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
    // The row of a bank or card line matches the line with its entry, and
    // the row of a payout clears the days that it pays.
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
    entryId: confirmed.value.entryId!,
    lots,
  });
  return written.ok ? confirmed : written;
}

/** The rows that are a purchase of the shop: their lines get invoice states. */
const PURCHASE_ROWS: ReadonlySet<string> = new Set([
  "receipt",
  "message",
  LEDGER_STATEMENT_LINE_SOURCE,
]);

/**
 * The lines of a row that is not a bill, as the person confirms it. A
 * purchase row (a receipt, an expense that Sous Chef staged from a message,
 * the row of a bank or card line) gets the invoice state of each purchase
 * line, with its paper when it has a document; with none it is an expense
 * with no receipt (少額特例 under ¥10,000, else 控除不可). Another row, such
 * as a closed day or a payout, keeps the lines as the person sent them.
 */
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

/** Sets a waiting row aside for a member. Its file stays in the books. */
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

/** The documents by the date, the amount and the counterparty of their entries. */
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

/** The facts of one document: its file, its arrival, its mark and its entries. */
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

/** The bytes of one document, as the engine answers them. */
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

/** Keeps the file of a receipt as a document of the books: its id. */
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

/**
 * The credit line of who paid, or null when the member did not say. A bill
 * on account also gives the supplier's name and T-number for the row.
 */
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

/** The counterparty and the T-number of a bill's supplier, for its row. */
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

/** The state of books that are set up, or `books_not_set_up`. */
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

/** The client, the id and the state of books that are set up. */
export type SetUpBooks = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
}>;

/** The books of a scope that are set up, or the refusal. */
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

/**
 * The credit line of an expense by who paid it. A member who is not the
 * owner gets a sub-account of 未払金 (role person) on the first payment.
 */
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
    // The card that the person named, else the one card of the shop; with
    // none, or several and no name, 未払金 alone.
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
