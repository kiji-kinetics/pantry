import {
  BOOKS_BILL_PAY_LIMIT,
  BOOKS_TRANSFER_FEE_LIMIT,
  type BooksBillPayRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { LedgerOpenItem } from "@kiji-kinetics/ledger-contracts";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import { Type, type Static } from "typebox";
import { payBills, postBill, readBillSupplier, readOpenItems } from "../bills";
import { postNoReceipt } from "../receipts";
import { postProviderFee, readProviderFeeLine } from "../statements";
import {
  AMOUNT,
  BOOKS_REFUSALS,
  BOOKS_ROLES,
  BOOK_CODE,
  BOOK_DATE,
  ENTRY_ID,
  LABELS,
  LINE_ID,
  accountWords,
  afterChange,
  beforeChange,
  booksScope,
  cardBooks,
  cardBooksAt,
  ENTRY_STEP,
  entryDone,
  fact,
  JOURNAL_FACTS,
  JOURNAL_TEXT,
  ledgerKey,
  memoText,
  postedSubject,
  setUpBooksOf,
  writtenFact,
  yen,
  type BooksRefused,
  type EntryOutcome,
} from "./parts";

/**
 * The expenses and the bills of the Books page (Plan 110, BKS-01), as
 * operations (FND-12): an expense with no receipt, a supplier's bill with no
 * file, the payment of open bills, and the fee of a provider's payout.
 */

type Step = OperationCardContext<Env>;
type EntryRun = OperationRun<EntryOutcome, BooksRefusalCode>;

/** The reach of the Kitchen ports: the suppliers and the lots of a bill. */
function kitchenReach({ env, scope }: Step) {
  return { env, db: scope.database, organisationId: scope.organisationId };
}

const PAID_BY = {
  drawer: { en: "Cash from the drawer", ja: "レジの現金" },
  card: { en: "A card of the shop", ja: "お店のカード" },
  me: { en: "The person who asked", ja: "依頼した本人" },
} as const satisfies Readonly<Record<string, Words>>;

const noReceiptInput = Type.Object(
  {
    bookDate: BOOK_DATE,
    payee: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
    purpose: memoText(),
    /** With tax, in yen. */
    amount: AMOUNT,
    accountCode: BOOK_CODE,
    taxCategory: orNull(BOOK_CODE),
    paidBy: oneOf(["drawer", "card", "me"]),
    /** The card of the shop when it has more than one. */
    cardCode: orNull(BOOK_CODE),
    /** The bank or card line that the expense pays. */
    statementLineId: orNull(LINE_ID),
  },
  { additionalProperties: false },
);

export const noReceiptExpensePost = defineOperation({
  id: "no_receipt_expense.post",
  title: {
    en: "Post an expense with no receipt",
    ja: "領収書なしの経費を記帳",
  },
  description:
    'Post one expense of the shop whose receipt is lost or was never given, as "No receipt" on the Books page does. Use it only when the person says that there is no receipt; with a photo or a PDF of the receipt use ledger_draft_propose. ' +
    "Give bookDate (YYYY-MM-DD, the day of the payment), payee (the shop or the person who was paid), purpose (what it was for, in the person's words), amount in yen with tax, accountCode (an expense account of ledger_read view overview) and taxCategory null for the account's own. " +
    "paidBy: drawer for cash from the register drawer, card for a card of the shop (cardCode: its sub-account when the shop has more than one, else null), me when the person who asked paid. Ask the person when they did not say who paid or how much: do not guess. " +
    "statementLineId: the bank or card line that the expense pays (ledger_read view open_lines), else null. With no receipt, the input tax of a purchase is not deducted, except under ¥10,000.",
  input: noReceiptInput,
  ...ENTRY_STEP,
  subject: postedSubject,
  authority: { capability: CAPABILITY_KEYS.booksEntryPost, ...BOOKS_ROLES },
  content: JOURNAL_TEXT,
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooksAt(context, input.bookDate);
    if ("kind" in books) return books;
    const account = accountWords(books.accounts, input.accountCode);
    if (account === null) return refused("account_unknown");
    return {
      kind: "card",
      facts: [
        fact(LABELS.date, input.bookDate),
        writtenFact({ en: "Paid to", ja: "支払先" }, input.payee),
        writtenFact({ en: "Purpose", ja: "目的" }, input.purpose),
        fact(LABELS.amount, yen(books, input.amount)),
        fact(LABELS.account, account),
        fact({ en: "Paid by", ja: "支払方法" }, PAID_BY[input.paidBy]),
      ],
    };
  },
  say: {
    en: ({ bookDate }) =>
      `The expense of ${bookDate} is in the books, with no receipt.`,
    ja: ({ bookDate }) => `${bookDate}の経費を、領収書なしで記帳しました。`,
  },
  run: async (context: OperationContext<Env>, input): Promise<EntryRun> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const { member } = context.actor;
    const posted = await postNoReceipt(booksScope(context), {
      member: {
        userId: member.userId,
        isOwner: member.role === "owner",
        name:
          (await resolveUser({ db: context.env.DB, userId: member.userId }))
            ?.displayName ?? "",
      },
      requestKey: await ledgerKey(context.key),
      request: {
        bookDate: input.bookDate,
        payee: input.payee,
        purpose: input.purpose,
        amount: input.amount,
        accountCode: input.accountCode,
        paidBy: input.paidBy,
        ...(input.taxCategory === null
          ? {}
          : { taxCategory: input.taxCategory }),
        ...(input.cardCode === null ? {} : { cardCode: input.cardCode }),
        ...(input.statementLineId === null
          ? {}
          : { statementLineId: input.statementLineId }),
      },
    });
    return posted.ok ? entryDone(posted.value) : afterChange(posted.error);
  },
});

const billInput = Type.Object(
  {
    bookDate: BOOK_DATE,
    supplierId: textLimit(Type.String({ minLength: 1, maxLength: 256 })),
    memo: memoText(0),
    lines: Type.Array(
      Type.Object(
        { accountCode: BOOK_CODE, taxCategory: BOOK_CODE, amount: AMOUNT },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 20 },
    ),
    /** The lots that the bill pays for, each with its part of the bill in yen. */
    lots: orNull(
      Type.Array(
        Type.Object(
          {
            lotId: textLimit(Type.String({ minLength: 1, maxLength: 256 })),
            invoiceTotalMinor: AMOUNT,
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 20 },
      ),
    ),
  },
  { additionalProperties: false },
);

export const booksBillPost = defineOperation({
  id: "books_bill.post",
  title: { en: "Post a supplier's bill", ja: "仕入先の請求書を記帳" },
  description:
    "Post one bill of a supplier that the shop pays later (買掛金), with no file: the paper stays the original. With a photo or a PDF of the bill use ledger_draft_propose with paidBy on_account. " +
    "Give bookDate (YYYY-MM-DD, the date of the bill), supplierId (the id that supplier_read gives), memo (the person's words, or empty), and lines: one line for each account and tax rate, with accountCode and taxCategory of ledger_read view overview and amount in yen with tax. Give lots null. " +
    "The books add the line of the supplier, and the bill stays open until books_bill_pay pays it.",
  input: billInput,
  ...ENTRY_STEP,
  subject: postedSubject,
  authority: { capability: CAPABILITY_KEYS.booksEntryPost, ...BOOKS_ROLES },
  content: JOURNAL_TEXT,
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooksAt(context, input.bookDate);
    if ("kind" in books) return books;
    const supplier = await readBillSupplier(
      kitchenReach(context),
      input.supplierId,
    );
    if (!supplier.ok) {
      if (supplier.error.status >= 500)
        throw new Error("The suppliers gave no answer");
      return refused("books_supplier_not_found");
    }
    const lines = [];
    for (const line of input.lines) {
      const account = accountWords(books.accounts, line.accountCode);
      if (account === null) return refused("account_unknown");
      const amount = yen(books, line.amount);
      lines.push(
        fact(LABELS.debit, {
          en: `${account.en} · ${amount}`,
          ja: `${account.ja} · ${amount}`,
        }),
      );
    }
    const total = input.lines.reduce((sum, line) => sum + line.amount, 0);
    return {
      kind: "card",
      facts: [
        fact(LABELS.date, input.bookDate),
        writtenFact(LABELS.supplier, supplier.value.displayName.slice(0, 120)),
        ...(input.memo === "" ? [] : [writtenFact(LABELS.memo, input.memo)]),
        ...lines,
        fact(LABELS.total, yen(books, total)),
      ],
    };
  },
  say: {
    en: ({ bookDate }) =>
      `The bill of ${bookDate} is in the books. It is open until it is paid.`,
    ja: ({ bookDate }) =>
      `${bookDate}の請求書を記帳しました。支払うまで未払いのままです。`,
  },
  run: async (context: OperationContext<Env>, input): Promise<EntryRun> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postBill(booksScope(context), {
      reach: kitchenReach(context),
      userId: context.actor.member.userId,
      requestKey: await ledgerKey(context.key),
      request: {
        bookDate: input.bookDate,
        supplierId: input.supplierId,
        memo: input.memo,
        lines: input.lines,
        ...(input.lots === null ? {} : { lots: input.lots }),
      },
    });
    return posted.ok ? entryDone(posted.value) : afterChange(posted.error);
  },
});

const PAID_FROM = {
  drawer: { en: "The drawer", ja: "現金（レジ）" },
  safe: { en: "The safe", ja: "現金（金庫）" },
  bank: { en: "A bank account", ja: "銀行口座" },
} as const satisfies Readonly<Record<string, Words>>;

const payInput = Type.Object(
  {
    bookDate: BOOK_DATE,
    /** The supplier's sub-account of 買掛金 (`supplier-<id>`). */
    subAccountCode: BOOK_CODE,
    /** The bills that the payment pays in full. Null: each open bill of the supplier. */
    bills: orNull(
      Type.Array(
        Type.Object(
          {
            entryId: ENTRY_ID,
            lineNo: Type.Integer({ minimum: 1, maximum: 1_000 }),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: BOOKS_BILL_PAY_LIMIT },
      ),
    ),
    paidFrom: oneOf(["drawer", "safe", "bank"]),
    /** The sub-account of the bank account that pays; null for the shop's one account. */
    bankCode: orNull(BOOK_CODE),
    /** The transfer fee (振込手数料) in yen; only from a bank account. */
    fee: Type.Integer({ minimum: 0, maximum: BOOKS_TRANSFER_FEE_LIMIT }),
  },
  { additionalProperties: false },
);

type PayInput = Static<typeof payInput>;

/**
 * The open bills that a payment pays, at its date. Null: the books gave no
 * answer.
 */
async function billsToPay(
  context: Step,
  input: PayInput,
): Promise<readonly LedgerOpenItem[] | BooksRefused | null> {
  const open = await readOpenItems(booksScope(context), {
    subAccountCode: input.subAccountCode,
    date: input.bookDate,
  });
  if (!open.ok) {
    const before = beforeChange(open.error);
    return before.kind === "unavailable" ? null : before;
  }
  const bills = open.value.items.filter(
    (item) =>
      item.side === "credit" &&
      item.subAccountCode === input.subAccountCode &&
      (input.bills === null ||
        input.bills.some(
          (bill) =>
            bill.entryId === item.entryId && bill.lineNo === item.lineNo,
        )),
  );
  if (
    bills.length === 0 ||
    (input.bills !== null && bills.length !== input.bills.length)
  )
    return refused("books_bill_not_open");
  // One payment pays at most so many bills: the person names them.
  if (bills.length > BOOKS_BILL_PAY_LIMIT)
    return refused("books_request_invalid", { bills: bills.length });
  return bills;
}

function paidFromOf(input: PayInput): BooksBillPayRequest["paidFrom"] {
  if (input.paidFrom !== "bank") return { kind: input.paidFrom };
  return input.bankCode === null
    ? { kind: "bank" }
    : { kind: "bank", subAccountCode: input.bankCode };
}

export const booksBillPay = defineOperation({
  id: "books_bill.pay",
  title: { en: "Pay the bills of a supplier", ja: "仕入先の請求書を支払う" },
  description:
    "Pay open bills of one supplier, as Pay on the Accounts sheet of the Books page does. ledger_read view open_items lists the open bills (買掛金) with the sub-account of each supplier (supplier-<supplier id>), the entry id, the line number and the open amount. " +
    "Give subAccountCode of the supplier; bills: the entryId and lineNo of each bill that the payment pays in full (at most 20), or null for each open bill of the supplier; paidFrom drawer (現金 レジ), safe (現金 金庫) or bank (普通預金; bankCode: the sub-account of the bank account, null for the shop's one account, and null for cash); bookDate (YYYY-MM-DD) of the payment; fee: the transfer fee (振込手数料) in yen, 0 for none and for cash. " +
    "The books calculate the total. One entry posts, and the bills are paid. This records the payment in the books: it sends no money. A bank line of the payment on a statement later matches the entry and posts nothing again.",
  input: payInput,
  ...ENTRY_STEP,
  check: ({ fee, paidFrom, bankCode }) =>
    (fee > 0 || bankCode !== null) && paidFrom !== "bank"
      ? "books_request_invalid"
      : null,
  subject: postedSubject,
  authority: { capability: CAPABILITY_KEYS.booksBillsPay, ...BOOKS_ROLES },
  content: JOURNAL_FACTS,
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooksAt(context, input.bookDate);
    if ("kind" in books) return books;
    const bills = await billsToPay(context, input);
    if (bills === null) throw new Error("The books gave no open bills");
    if ("kind" in bills) return bills;
    const total = bills.reduce((sum, bill) => sum + bill.openAmount, 0);
    return {
      kind: "card",
      facts: [
        writtenFact(
          LABELS.supplier,
          bills[0]!.counterparty.slice(0, 120) || input.subAccountCode,
        ),
        fact({ en: "Bills", ja: "請求書" }, String(bills.length)),
        fact(LABELS.total, yen(books, total)),
        ...(input.fee === 0
          ? []
          : [
              fact(
                { en: "Transfer fee", ja: "振込手数料" },
                yen(books, input.fee),
              ),
            ]),
        fact({ en: "Paid from", ja: "支払元" }, PAID_FROM[input.paidFrom]),
        fact(LABELS.date, input.bookDate),
      ],
    };
  },
  say: {
    en: ({ bookDate }) =>
      `The payment of ${bookDate} is in the books, and the bills are paid.`,
    ja: ({ bookDate }) =>
      `${bookDate}の支払を記帳しました。請求書は支払済みです。`,
  },
  run: async (context: OperationContext<Env>, input): Promise<EntryRun> => {
    // A second run of a payment finds its bills paid: the books answer its
    // entry by the key, so the list of the bills can be empty then.
    const bills = input.bills ?? (await billsToPay(context, input));
    if (bills === null) return { kind: "unavailable" };
    if ("kind" in bills && bills.code !== "books_bill_not_open") return bills;
    const named = "kind" in bills ? [] : bills;
    const paid = await payBills(booksScope(context), {
      userId: context.actor.member.userId,
      requestKey: await ledgerKey(context.key),
      request: {
        bookDate: input.bookDate,
        subAccountCode: input.subAccountCode,
        bills: named.map(({ entryId, lineNo }) => ({ entryId, lineNo })),
        paidFrom: paidFromOf(input),
        fee: input.fee,
      },
    });
    return paid.ok ? entryDone(paid.value) : afterChange(paid.error);
  },
});

const feeInput = Type.Object(
  {
    lineId: LINE_ID,
    /** The fee of the provider in yen; 0 for none. */
    fee: Type.Integer({ minimum: 0, maximum: 100_000_000 }),
    /** The version of the row that the page showed. Null: the row of now. */
    version: orNull(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

const feeOutcome = Type.Object(
  { lineId: LINE_ID, entryId: orNull(ENTRY_ID) },
  { additionalProperties: false },
);

export const providerFeePost = defineOperation({
  id: "provider_fee.post",
  title: { en: "Post the fee of a payout", ja: "入金の手数料を記帳" },
  description:
    "Post the fee of one payout of KOMOJU or GMO that reached the bank, from the statement of the provider. ledger_read view statement lists the lines of a bank account; a line with the state fee waits for it. " +
    "Give lineId (stl_…) of that line, fee in yen as the provider's statement prints it (0 for none; ask the person, do not guess), and version null. The books post the net, the fee and the gross, so the sales of the provider are paid.",
  input: feeInput,
  outcome: feeOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ lineId }) => ({ type: "statement_line", id: lineId }),
  authority: { capability: CAPABILITY_KEYS.booksEntryPost, ...BOOKS_ROLES },
  content: JOURNAL_FACTS,
  // The row posts as an entry, which stays in the journal.
  level: 2,
  // A second run finds the line in the books, and the books refuse it.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { lineId, fee },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const line = await readProviderFeeLine(booksScope(context), lineId);
    if (!line.ok) {
      const before = beforeChange(line.error);
      if (before.kind === "unavailable")
        throw new Error("The books gave no statement line");
      return before;
    }
    return {
      kind: "card",
      facts: [
        fact(LABELS.date, line.value.bookDate),
        fact(
          { en: "Reached the bank", ja: "銀行への入金" },
          yen(books, line.value.net),
        ),
        fact(LABELS.fee, yen(books, fee)),
        fact(
          { en: "Sales that it pays", ja: "精算する売上" },
          yen(books, line.value.net + fee),
        ),
      ],
    };
  },
  say: {
    en: () => "The fee is in the books, and the payout line has its entry.",
    ja: () => "手数料を記帳しました。入金の明細行に仕訳が付きました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof feeOutcome>, BooksRefusalCode>> => {
    const scope = booksScope(context);
    const line = await readProviderFeeLine(scope, input.lineId);
    if (!line.ok) return beforeChange(line.error);
    const posted = await postProviderFee(scope, {
      userId: context.actor.member.userId,
      lineId: input.lineId,
      request: {
        fee: input.fee,
        version: input.version ?? line.value.version,
      },
    });
    if (!posted.ok) return afterChange(posted.error);
    return {
      kind: "done",
      outcome: { lineId: input.lineId, entryId: posted.value.entryId },
    };
  },
});
