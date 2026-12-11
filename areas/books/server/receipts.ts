// The receipts of the shop (Plan 110, phase 5): Add a receipt with who paid,
// the rows that wait, "No receipt" and the search of the documents. A
// receipt's file is the source of its row, and a confirm carries the version
// of the row that the page showed. Who paid names the credit line: the
// drawer clears 仮払金 of the day close, a card of the shop credits 未払金, and
// a member credits 未払金 of that person, or 役員借入金 or 事業主借 for the owner.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import type {
  LedgerActor,
  LedgerBooksState,
  LedgerDocument,
  LedgerDocumentList,
  LedgerDocumentQuery,
  LedgerDraft,
  LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import type {
  BooksDraftConfirmRequest,
  BooksDraftDismissRequest,
  BooksNoReceiptRequest,
  BooksPaidBy,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  NOT_SET_UP,
  boundLedger,
  failure,
  fromLedger,
  personActor,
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

/**
 * The limit of the small-amount rule (少額特例): a purchase under ¥10,000
 * with tax keeps its input tax with no qualified invoice, for a shop with
 * sales of ¥100M or less, until 30 September 2029 (the pack's date).
 */
export const SMALL_AMOUNT_LIMIT = 10_000;

type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;
type PayerLine = Readonly<{ accountCode: string; subAccountCode?: string }>;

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
    paidBy: BooksPaidBy | null;
    file: BooksReceiptFile;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const actor = personActor(input.member.userId);
  const credit = await creditOf(ledger, booksId, input.paidBy, input.member);
  if (!credit.ok) return credit;
  const document = await keepReceiptFile(ledger, booksId, input.file, actor);
  if (!document.ok) return document;
  const documentId = document.value;
  const draft = await ledger.createDraft(booksId, {
    bookDate: input.bookDate,
    source: { kind: "receipt", id: documentId },
    memo: "",
    lines: [{ side: "debit" }, { side: "credit", ...credit.value }],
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
  const credit = await payerLine(
    ledger,
    booksId,
    state.value,
    request.paidBy,
    input.member,
  );
  if (!credit.ok) return credit;
  const invoiceState = noReceiptInvoiceState(state.value, request);
  return fromLedger(
    await ledger.post(booksId, {
      bookDate: request.bookDate,
      source: { kind: "no_receipt", id: input.requestKey },
      memo: request.purpose,
      counterparty: request.payee,
      actor: personActor(input.member.userId),
      lines: [
        {
          accountCode: request.accountCode,
          side: "debit",
          amount: request.amount,
          ...(request.taxCategory === undefined
            ? {}
            : { taxCategory: request.taxCategory }),
          ...(invoiceState === null ? {} : { invoiceState }),
          memo: request.purpose,
        },
        { ...credit.value, side: "credit", amount: request.amount },
      ],
    }),
  );
}

/** An expense in a person's words, as Sous Chef stages it. */
export type BooksMessageDraft = Readonly<{
  bookDate: string;
  /** What it was for. */
  memo: string;
  /** The shop or the person paid. */
  counterparty: string | null;
  paidBy: BooksPaidBy | null;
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
  }>,
): Promise<BooksResult<Readonly<{ draftId: string | null }>>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { draft } = input;
  const actor = { kind: "agent" as const, id: input.member.userId };
  const credit = await creditOf(ledger, booksId, draft.paidBy, input.member);
  if (!credit.ok) return credit;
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
        ...credit.value,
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
 * that changed since the page showed it (`decision_stale`).
 */
export async function confirmBooksDraft(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    draftId: string;
    request: BooksDraftConfirmRequest;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.confirmDraft(bound.value.booksId, input.draftId, {
      ...input.request,
      actor: personActor(input.userId),
    }),
  );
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
async function keepReceiptFile(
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

/** The credit line of who paid, or null when the member did not say. */
async function creditOf(
  ledger: LedgerClient,
  booksId: string,
  paidBy: BooksPaidBy | null,
  member: BooksMember,
): Promise<BooksResult<PayerLine | null>> {
  if (paidBy === null) return { ok: true, value: null };
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  return payerLine(ledger, booksId, state.value, paidBy, member);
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

/**
 * The credit line of an expense by who paid it. A member who is not the
 * owner gets a sub-account of 未払金 (role person) on the first payment.
 */
async function payerLine(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  paidBy: BooksPaidBy,
  member: BooksMember,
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
    // The one card of the shop; with none or several, the person names it.
    const cards = payables.subAccounts.filter((sub) => sub.role === "card");
    return {
      ok: true,
      value:
        cards.length === 1
          ? { accountCode: payables.code, subAccountCode: cards[0]!.code }
          : { accountCode: payables.code },
    };
  }
  const code = memberSubAccountCode(member.userId);
  if (!payables.subAccounts.some((sub) => sub.code === code)) {
    const name = member.name.trim().slice(0, 80) || "Member";
    const added = await ledger.addSubAccount(booksId, {
      accountCode: payables.code,
      code,
      nameJa: name,
      nameEn: name,
      role: "person",
    });
    if (!added.ok && added.code !== "sub_account_exists")
      return { ok: false, error: failure(added) };
  }
  return {
    ok: true,
    value: { accountCode: payables.code, subAccountCode: code },
  };
}

/** The code of a member's sub-account: one for each member, for good. */
function memberSubAccountCode(userId: string): string {
  return `member-${userId.toLowerCase().replace(/[^a-z0-9_.-]/gu, "-")}`.slice(
    0,
    64,
  );
}

/**
 * The invoice state of an expense with no receipt: 少額特例 under ¥10,000
 * with tax, else 控除不可. Null for a line that is not a purchase.
 */
function noReceiptInvoiceState(
  state: SetUpState,
  request: BooksNoReceiptRequest,
): string | null {
  const account = state.accounts.find(
    (each) => each.code === request.accountCode,
  );
  const code = request.taxCategory ?? account?.defaultTaxCategory;
  const category = state.taxCategories.find((each) => each.code === code);
  if (category?.group !== "purchase") return null;
  const invoiceState =
    request.amount < SMALL_AMOUNT_LIMIT ? "small_amount" : "no_credit";
  return state.invoiceStates.some((each) => each.code === invoiceState)
    ? invoiceState
    : null;
}
