import {
  LEDGER_STATEMENT_LINE_SOURCE,
  ledgerLastDay,
  ledgerNextMonth,
  ledgerPreviousMonth,
  type LedgerAccount,
  type LedgerDraft,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";
import { booksReason } from "@kiji-kinetics/area-books-contract/ui/books-view";
import type { BooksMonthCloseCheck } from "@kiji-kinetics/area-books-contract/ui/month-close";
import type {
  BooksReceiptAsk,
  BooksStatementAccount,
  BooksStatementAccounts,
  BooksStatementLine,
  BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";

import { demoText } from "./language";
import { DEMO_BAKER, DEMO_PERSON } from "./shop";

/*
 * The bank and card statements of the demo books (Plan 110 phase 7, part
 * 2): one bank account, 三井住友銀行 普通, and one card, 三井住友カード, which
 * closes on the 15th and which the baker holds. Each has the statement of
 * the month that has ended, read on the first day after it. Most lines
 * prove an entry of the books; the phone line posts at the month close; a
 * KOMOJU payout waits for its fee; a linen debit and one card purchase have
 * no receipt, and Sous Chef asked the admins and the baker for them. So the
 * bank and the card differ from their statements until those rows post.
 */

const TEXT = demoText(
  defineMessages({
    en: {
      trays: "Baking trays",
      cleaning: "Cleaning supplies",
      boxes: "Cake boxes",
      toolShop: "Kappabashi Tool Shop",
      maruyama: "Maruyama Store",
      askul: "Askul",
    },
    ja: {
      trays: "天板",
      cleaning: "清掃用品",
      boxes: "ケーキ箱",
      toolShop: "合羽橋 道具店",
      maruyama: "マルヤマストア",
      askul: "アスクル",
    },
  }),
);

const DEMO_BANK = "bank-1";
export const DEMO_CARD = "card-1";
const BANK_NAME = "三井住友銀行 普通";
const CARD_NAME = "三井住友カード";
const CARD_CLOSING_DAY = 15;
const KOMOJU = "komoju";

type SubAccount = LedgerAccount["subAccounts"][number];

function sub(code: string, name: string, role: SubAccount["role"]): SubAccount {
  return { code, nameJa: name, nameEn: name, role, defaultTaxCategory: null };
}

/** The sub-accounts that the bank account, the card and KOMOJU add to the chart. */
export const STATEMENT_SUB_ACCOUNTS: Readonly<
  Record<string, readonly SubAccount[]>
> = {
  ordinary_deposits: [sub(DEMO_BANK, BANK_NAME, "bank_account")],
  other_payables: [sub(DEMO_CARD, CARD_NAME, "card")],
  accounts_receivable: [sub(KOMOJU, "KOMOJU", "payment_provider")],
  fees: [sub(KOMOJU, "KOMOJU", "payment_provider")],
};

/** A purchase on the shop card that the books have, with the text of the card. */
type CardPurchase = Readonly<{
  date: string;
  text: string;
  amount: number;
  memo: string;
  counterparty: string;
}>;

/**
 * The purchases on the card in the statement of `month`: from the 16th of
 * the month before to the closing day. Each has its receipt in the books.
 */
export function demoCardPurchases(month: string): readonly CardPurchase[] {
  const before = ledgerPreviousMonth(month);
  return [
    {
      date: `${before}-20`,
      text: "カッパバシドウグテン",
      amount: 8_800,
      memo: TEXT.trays,
      counterparty: TEXT.toolShop,
    },
    {
      date: `${month}-04`,
      text: "マルヤマストア",
      amount: 2_640,
      memo: TEXT.cleaning,
      counterparty: TEXT.maruyama,
    },
    {
      date: `${month}-08`,
      text: "アスクル",
      amount: 5_280,
      memo: TEXT.boxes,
      counterparty: TEXT.askul,
    },
  ];
}

/** The source kind of a card purchase entry of the demo. */
export const CARD_PURCHASE_SOURCE = "card_purchase";

/** The text of the bank for the entries of the demo, by their source. */
const BANK_TEXT: Readonly<Record<string, string>> = {
  "manual:rent": "振込 サクラフドウサン（カ",
  "manual:flour": "振込 コトブキセイフン（カ",
  "manual:card": "振込 スクエア（カ",
  "manual:wages": "給与振込 3件",
  "manual:safe": "ATM ご入金",
  "bill_pay:milk": "振込 ヒナタニユウギヨウ（カ",
  "manual:boxes": "振込 オリヅルホウソウ（カ",
  "manual:coffee": "振込 ミナトコーヒー（カ",
  "manual:tea": "振込 アサギリセイチヤ（カ",
  "manual:fruit": "振込 ツバメセイカ（カ",
  "manual:power": "口座振替 ミナトデンリヨク",
  "manual:gas": "口座振替 サクラガス",
  "manual:water": "口座振替 シスイドウキヨク",
  "manual:resident": "住民税 特別徴収",
  "manual:insurance": "口座振替 ネンキンジムシヨ",
};

/** A line of the month close that a fixed entry posts. */
export type AtClose = Readonly<{ bookDate: string; amount: number }>;

type Waiting = Readonly<{
  number: number;
  subAccountCode: string;
  date: string;
  text: string;
  amount: number;
  state: "waiting" | "fee";
  ask: BooksReceiptAsk | null;
}>;

/**
 * The lines with no entry of the statements of `month`: the KOMOJU payout,
 * the linen debit (Sous Chef asked the admins after the bank file), and
 * the card purchase (Sous Chef asked the baker after the card file).
 */
function waitingLines(month: string): readonly Waiting[] {
  const asked = (name: string | null, at: string): BooksReceiptAsk => ({
    kind: "asked",
    name,
    askedAt: at,
    channel: "direct_message",
  });
  return [
    {
      number: 3,
      subAccountCode: DEMO_BANK,
      date: `${month}-15`,
      text: "振込 KOMOJU",
      amount: 48_620,
      state: "fee",
      ask: null,
    },
    {
      number: 4,
      subAccountCode: DEMO_BANK,
      date: `${month}-22`,
      text: "口座振替 アオゾラリネン",
      amount: -13_200,
      state: "waiting",
      ask: asked(null, `${ledgerNextMonth(month)}-01T01:00:00.000Z`),
    },
    {
      number: 5,
      subAccountCode: DEMO_CARD,
      date: `${month}-09`,
      text: "AMAZON.CO.JP",
      amount: 4_378,
      state: "waiting",
      ask: asked(
        DEMO_BAKER.displayName,
        `${month}-${String(CARD_CLOSING_DAY + 1).padStart(2, "0")}T01:00:00.000Z`,
      ),
    },
  ];
}

const lineIdOf = (number: number) => `stl_${String(number).padStart(32, "0")}`;
const draftIdOf = (number: number) => `drf_${String(number).padStart(32, "0")}`;

/** A line of a row that waits, with no tax read yet. */
export function draftLine(
  side: "debit" | "credit",
  accountCode: string | null,
  amount: number | null,
  more: Partial<
    Pick<
      LedgerDraft["lines"][number],
      "subAccountCode" | "taxCategory" | "memo"
    >
  > = {},
): LedgerDraft["lines"][number] {
  return {
    accountCode,
    subAccountCode: more.subAccountCode ?? null,
    side,
    amount,
    taxCategory: more.taxCategory ?? null,
    taxAmount: null,
    memo: more.memo ?? "",
  };
}

/** The row in the journal of each statement line with no entry. */
export function demoStatementDrafts(month: string): LedgerDraft[] {
  return waitingLines(month).map((line) => {
    const bank = line.subAccountCode === DEMO_BANK;
    const amount = Math.abs(line.amount);
    // The bank grows on the debit side, the card on the credit side.
    const own = draftLine(
      bank === line.amount > 0 ? "debit" : "credit",
      bank ? "ordinary_deposits" : "other_payables",
      amount,
      { subAccountCode: line.subAccountCode, memo: line.text },
    );
    const other =
      line.state === "fee"
        ? [
            draftLine("debit", "fees", null, {
              subAccountCode: KOMOJU,
              memo: "KOMOJU 手数料",
            }),
            draftLine("credit", "accounts_receivable", null, {
              subAccountCode: KOMOJU,
              memo: "KOMOJU 売上の入金",
            }),
          ]
        : [
            draftLine(own.side === "debit" ? "credit" : "debit", null, amount, {
              memo: line.text,
            }),
          ];
    const createdAt =
      line.ask?.kind === "asked"
        ? line.ask.askedAt
        : `${ledgerNextMonth(month)}-01T00:30:00.000Z`;
    return {
      draftId: draftIdOf(line.number),
      state: "waiting",
      version: 1,
      bookDate: line.date,
      source: { kind: LEDGER_STATEMENT_LINE_SOURCE, id: lineIdOf(line.number) },
      memo: line.state === "fee" ? `KOMOJU 入金 ${line.date}` : line.text,
      counterparty: line.text,
      registrationNumber: null,
      reason: booksReason(
        "statement",
        line.state === "fee" ? ["provider_fee"] : [],
      ),
      lines: [own, ...other],
      documentIds: [],
      actor: { kind: "person", id: DEMO_PERSON.userId },
      createdAt,
      entryId: null,
      decidedBy: null,
      decidedAt: null,
      dismissReason: null,
    };
  });
}

function account(code: string): BooksStatementAccount {
  const bank = code === DEMO_BANK;
  return {
    accountCode: bank ? "ordinary_deposits" : "other_payables",
    subAccountCode: code,
    kind: bank ? "bank" : "card",
    nameJa: bank ? BANK_NAME : CARD_NAME,
    nameEn: bank ? BANK_NAME : CARD_NAME,
    closingDay: bank ? null : CARD_CLOSING_DAY,
    hasColumns: true,
    holder: bank
      ? null
      : { userId: DEMO_BAKER.userId, name: DEMO_BAKER.displayName },
  };
}

/** The bank account and the card, and the members who may hold a card. */
export function demoStatementAccounts(): BooksStatementAccounts {
  return {
    accounts: [account(DEMO_BANK), account(DEMO_CARD)],
    members: [DEMO_PERSON, DEMO_BAKER].map((member) => ({
      userId: member.userId,
      name: member.displayName,
    })),
    // One bank account: the payouts reach it with no choice.
    payoutBanks: [{ provider: "square", subAccountCode: null }],
  };
}

function live(entry: LedgerEntry): boolean {
  return entry.reversesEntryId === null && entry.reversedByEntryId === null;
}

/** The change that an entry makes to the bank or to what the card owes. */
function change(entry: LedgerEntry, code: string): number {
  return entry.lines.reduce((sum, line) => {
    if (code === DEMO_BANK && line.accountCode === "ordinary_deposits")
      return sum + (line.side === "debit" ? line.amount : -line.amount);
    if (line.subAccountCode === code && line.accountCode === "other_payables")
      return sum + (line.side === "credit" ? line.amount : -line.amount);
    return sum;
  }, 0);
}

function periodOf(
  code: string,
  month: string,
): Readonly<{ from: string; to: string }> {
  if (code === DEMO_BANK)
    return { from: `${month}-01`, to: ledgerLastDay(month) };
  const day = String(CARD_CLOSING_DAY).padStart(2, "0");
  return {
    from: `${ledgerPreviousMonth(month)}-${String(CARD_CLOSING_DAY + 1).padStart(2, "0")}`,
    to: `${month}-${day}`,
  };
}

/** The text of the statement line of an entry of the books. */
function textOf(
  entry: LedgerEntry,
  purchases: readonly CardPurchase[],
): string {
  if (entry.source.kind === CARD_PURCHASE_SOURCE)
    return (
      purchases.find((each) => each.date === entry.source.id)?.text ??
      entry.counterparty
    );
  return (
    BANK_TEXT[`${entry.source.kind}:${entry.source.id.split("-")[0]}`] ??
    `振込 ${entry.counterparty}`
  );
}

type Unrun = Omit<BooksStatementLine, "balance">;

/**
 * The statement of an account for `month`. Only the month that has ended
 * (`ended`) has its file; another month has no line.
 */
export function demoStatement(
  input: Readonly<{
    entries: readonly LedgerEntry[];
    code: string;
    month: string;
    ended: string;
    atClose: readonly AtClose[];
  }>,
): BooksStatementView | null {
  const { entries, code, month } = input;
  if (code !== DEMO_BANK && code !== DEMO_CARD) return null;
  const { from, to } = periodOf(code, month);
  const view = {
    account: account(code),
    month,
    from,
    to,
  };
  if (month !== input.ended)
    return {
      ...view,
      files: [],
      openingBalance: null,
      closingBalance: null,
      lines: [],
    };
  const purchases = demoCardPurchases(month);
  const opening = entries
    .filter((entry) => entry.bookDate < from)
    .reduce((sum, entry) => sum + change(entry, code), 0);
  const fromBooks: Unrun[] = entries
    .filter(
      (entry) =>
        live(entry) &&
        entry.bookDate >= from &&
        entry.bookDate <= to &&
        change(entry, code) !== 0,
    )
    .map((entry) => ({
      lineId: `stl_${entry.entryId.slice(4)}`,
      date: entry.bookDate,
      text: textOf(entry, purchases),
      amount: change(entry, code),
      state: "matched",
      entries: [{ entryId: entry.entryId, memo: entry.memo }],
      draftId: null,
      draftVersion: null,
      ask: null,
    }));
  const atClose: Unrun[] =
    code === DEMO_BANK
      ? input.atClose.map((post, index) => ({
          lineId: lineIdOf(10 + index),
          date: post.bookDate,
          text: "口座振替 ヒカリツウシン",
          amount: -post.amount,
          state: "at_close",
          entries: [],
          draftId: null,
          draftVersion: null,
          ask: null,
        }))
      : [];
  const waiting: Unrun[] = waitingLines(month)
    .filter((line) => line.subAccountCode === code)
    .map((line) => ({
      lineId: lineIdOf(line.number),
      date: line.date,
      text: line.text,
      amount: line.amount,
      state: line.state,
      entries: [],
      draftId: draftIdOf(line.number),
      draftVersion: 1,
      ask: line.ask,
    }));
  let balance = opening;
  const lines = [...fromBooks, ...atClose, ...waiting]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((line): BooksStatementLine => {
      balance += line.amount;
      return { ...line, balance };
    });
  const importedAt =
    code === DEMO_BANK
      ? `${ledgerNextMonth(month)}-01T00:30:00.000Z`
      : `${to}T23:30:00.000Z`;
  return {
    ...view,
    files: [
      {
        documentId: `doc_${String(code === DEMO_BANK ? 900 : 901).padStart(32, "0")}`,
        lineCount: lines.length,
        addedCount: lines.length,
        importedAt,
      },
    ],
    openingBalance: opening,
    closingBalance: balance,
    lines,
  };
}

/**
 * The bank and card checks of the close of `month`: the books after the
 * close posts against the closing balance of each statement.
 */
export function demoStatementChecks(
  input: Readonly<{
    entries: readonly LedgerEntry[];
    month: string;
    atClose: readonly AtClose[];
  }>,
): BooksMonthCloseCheck[] {
  return [DEMO_BANK, DEMO_CARD].map((code) => {
    const statement = demoStatement({ ...input, code, ended: input.month })!;
    const posted = input.entries
      .filter((entry) => entry.bookDate <= statement.to)
      .reduce((sum, entry) => sum + change(entry, code), 0);
    const books =
      code === DEMO_BANK
        ? posted - input.atClose.reduce((sum, post) => sum + post.amount, 0)
        : posted;
    const expected = statement.closingBalance;
    return {
      code: code === DEMO_BANK ? "bank" : "cards",
      state: expected === books ? "ok" : "fail",
      dates: [statement.to],
      month: null,
      count: statement.lines.length,
      books,
      expected,
      account: {
        subAccountCode: code,
        nameJa: statement.account.nameJa,
        nameEn: statement.account.nameEn,
      },
      accountCode: null,
    };
  });
}
