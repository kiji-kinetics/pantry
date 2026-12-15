import {
  ledgerLastDay,
  type AddLedgerAccount,
  type LedgerDraft,
  type LedgerEntry,
  type LedgerLine,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { typedCellText } from "@kiji-kinetics/ui/index";
import { BOOKS_T_NUMBER_PATTERN } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  BOOKS_STATEMENT_ACCOUNT,
  booksStatementSubAccountCode,
} from "@kiji-kinetics/area-books-contract/ui/statements";

/*
 * The lines of an entry as a person types them in the Books workbook (Plan
 * 110). A line is a row of the grid: an account, a sub-account, a tax
 * category, and an amount in its debit or its credit cell. An amount stays
 * text until it posts.
 */

export type DraftLine = Readonly<{
  key: string;
  accountCode: string;
  subAccountCode: string;
  /** The tax category of the line; empty for the default of its account. */
  taxCategory: string;
  debit: string;
  credit: string;
  /**
   * The tax that the source gave the line, such as the sum of the tax of
   * each receipt of a day (積上げ), or the tax of a posted line. The line
   * keeps it while the person changes neither its amount nor its category;
   * null for a line with none.
   */
  givenTax: GivenTax | null;
}>;

type GivenTax = Readonly<{
  side: "debit" | "credit";
  amount: number;
  taxCategory: string;
  taxAmount: number;
}>;

type Named = Readonly<{
  code: string;
  nameJa: string;
  nameEn: string;
  defaultTaxCategory?: string | null;
}>;

/** An account that a line may name, with its sub-accounts. */
export type LineAccount = Named & Readonly<{ subAccounts: readonly Named[] }>;

export const NO_SUB_ACCOUNT = "";
/** The tax category of a line that takes the default of its account. */
export const DEFAULT_TAX = "";

export function blankLine(accountCode = ""): DraftLine {
  return {
    key: crypto.randomUUID(),
    accountCode,
    subAccountCode: NO_SUB_ACCOUNT,
    taxCategory: DEFAULT_TAX,
    debit: "",
    credit: "",
    givenTax: null,
  };
}

/** A typed line of a posted line or of a line that waits. */
function draftLineOf(
  key: string,
  line: Readonly<{
    accountCode: string | null;
    subAccountCode: string | null;
    taxCategory: string | null;
    side: "debit" | "credit";
    amount: number | null;
    taxAmount: number | null;
  }>,
): DraftLine {
  const amount = line.amount === null ? "" : String(line.amount);
  return {
    key,
    accountCode: line.accountCode ?? "",
    subAccountCode: line.subAccountCode ?? NO_SUB_ACCOUNT,
    taxCategory: line.taxCategory ?? DEFAULT_TAX,
    debit: line.side === "debit" ? amount : "",
    credit: line.side === "credit" ? amount : "",
    givenTax:
      line.amount === null ||
      line.taxCategory === null ||
      line.taxAmount === null
        ? null
        : {
            side: line.side,
            amount: line.amount,
            taxCategory: line.taxCategory,
            taxAmount: line.taxAmount,
          },
  };
}

/**
 * The whole yen of a typed amount, or null when it is not one. Full-width
 * digits and commas of a Japanese input method count (１，２００).
 */
function amountOf(text: string): number | null {
  const value = wholeYen(text);
  return value !== null && value > 0 ? value : null;
}

/**
 * The whole yen of a typed figure, 0 too, or null when it is not one, such
 * as the count of the safe. Full-width digits, commas and a yen sign count.
 */
export function wholeYen(text: string): number | null {
  const digits = typedCellText(text).replace(/[,\s¥円]/gu, "");
  return /^[0-9]{1,13}$/u.test(digits) ? Number(digits) : null;
}

export function accountName(
  account: Pick<AddLedgerAccount, "nameJa" | "nameEn">,
): string {
  return portalLanguage() === "ja" ? account.nameJa : account.nameEn;
}

function isBlank(line: DraftLine): boolean {
  return (
    line.accountCode === "" &&
    line.debit.trim() === "" &&
    line.credit.trim() === ""
  );
}

/** The sum of the typed amounts on each side; text that is no amount counts 0. */
export function draftTotals(
  lines: readonly DraftLine[],
): Readonly<{ debit: number; credit: number }> {
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    debit += amountOf(line.debit) ?? 0;
    credit += amountOf(line.credit) ?? 0;
  }
  return { debit, credit };
}

/**
 * The lines that can post: each line that is not blank has an account and
 * one amount, debit or credit, and the debits equal the credits. Null when
 * they cannot post.
 */
export function postableLines(
  lines: readonly DraftLine[],
): LedgerLineInput[] | null {
  const posted: LedgerLineInput[] = [];
  for (const line of lines) {
    if (isBlank(line)) continue;
    const debit = amountOf(line.debit);
    const credit = amountOf(line.credit);
    if (line.accountCode === "" || (debit === null) === (credit === null))
      return null;
    const side = debit === null ? "credit" : "debit";
    const amount = debit ?? credit ?? 0;
    const given = line.givenTax;
    posted.push({
      accountCode: line.accountCode,
      ...(line.subAccountCode === NO_SUB_ACCOUNT
        ? {}
        : { subAccountCode: line.subAccountCode }),
      ...(line.taxCategory === DEFAULT_TAX
        ? {}
        : { taxCategory: line.taxCategory }),
      side,
      amount,
      ...(given !== null &&
      given.side === side &&
      given.amount === amount &&
      given.taxCategory === line.taxCategory
        ? { taxAmount: given.taxAmount }
        : {}),
    });
  }
  const totals = draftTotals(lines);
  return posted.length >= 2 &&
    totals.debit > 0 &&
    totals.debit === totals.credit
    ? posted
    : null;
}

/**
 * The banks of the setup and the opening lines that name them. In the setup,
 * a line of 普通預金 holds the typed name of its bank in `subAccountCode`.
 * Each name becomes a bank, `bank-1`, `bank-2`, … in the order of the lines,
 * and the lines name its code; a line with no name names no bank.
 */
export function openingBanks(lines: readonly LedgerLineInput[]): Readonly<{
  banks: string[];
  lines: LedgerLineInput[];
}> {
  const banks: string[] = [];
  const named = lines.map((line): LedgerLineInput => {
    if (line.accountCode !== BOOKS_STATEMENT_ACCOUNT.bank) return line;
    const { subAccountCode, ...rest } = line;
    const name = subAccountCode?.trim() ?? "";
    if (name === "") return rest;
    if (!banks.includes(name)) banks.push(name);
    return {
      ...rest,
      subAccountCode: booksStatementSubAccountCode(
        "bank",
        banks.indexOf(name) + 1,
      ),
    };
  });
  return { banks, lines: named };
}

/** A row that waits in the journal, as the page read it. */
type WaitingRef = Readonly<{ draftId: string; version: number }>;

/**
 * An entry as a person types it: a new entry, a posted one in edit, or a
 * row that waits for the person to confirm it.
 */
export type EntryDraft = Readonly<{
  /** The entry that the draft corrects; null for a new entry. */
  entryId: string | null;
  /** The row that waits, which a confirm posts; null for the others. */
  waiting: WaitingRef | null;
  bookDate: string;
  memo: string;
  /** Why the entry changes: asked for a correction only. */
  reason: string;
  /**
   * The T-number of the seller as typed, from the paper of a purchase; empty
   * for none. A person corrects a misread one or clears it.
   */
  registrationNumber: string;
  lines: readonly DraftLine[];
}>;

export function newEntryDraft(bookDate: string): EntryDraft {
  return {
    entryId: null,
    waiting: null,
    bookDate,
    memo: "",
    reason: "",
    registrationNumber: "",
    lines: [blankLine(), blankLine()],
  };
}

export function correctionDraft(entry: LedgerEntry): EntryDraft {
  return {
    entryId: entry.entryId,
    waiting: null,
    bookDate: entry.bookDate,
    memo: entry.memo,
    reason: "",
    registrationNumber: entry.registrationNumber ?? "",
    lines: entry.lines.map((line: LedgerLine) =>
      draftLineOf(crypto.randomUUID(), line),
    ),
  };
}

/**
 * A row that waits, as its draft has it. The keys of its lines come from the
 * draft, so the row keeps its cells from one read to the next.
 */
export function waitingDraft(draft: LedgerDraft): EntryDraft {
  return {
    entryId: null,
    waiting: { draftId: draft.draftId, version: draft.version },
    bookDate: draft.bookDate,
    memo: draft.memo === "" ? draft.counterparty : draft.memo,
    reason: "",
    registrationNumber: draft.registrationNumber ?? "",
    lines: draft.lines.map((line, index) =>
      draftLineOf(`${draft.draftId}:${index}`, line),
    ),
  };
}

const T_NUMBER = new RegExp(BOOKS_T_NUMBER_PATTERN, "u");

/**
 * The T-number of a draft: null for an empty field, undefined while it is not
 * `T` and 13 digits. Full-width forms, spaces and hyphens do not count.
 */
export function typedRegistrationNumber(
  draft: Pick<EntryDraft, "registrationNumber">,
): string | null | undefined {
  const number = typedCellText(draft.registrationNumber)
    .replace(/[\s-]/gu, "")
    .toUpperCase();
  if (number === "") return null;
  return T_NUMBER.test(number) ? number : undefined;
}

/**
 * A draft that the post or the save can send, or null when it is not one.
 * Its T-number is null when the field is empty.
 */
export function readyEntry(draft: EntryDraft): Readonly<{
  bookDate: string;
  memo: string;
  registrationNumber: string | null;
  lines: LedgerLineInput[];
}> | null {
  const lines = postableLines(draft.lines);
  const memo = draft.memo.trim();
  const registrationNumber = typedRegistrationNumber(draft);
  if (lines === null || memo === "" || registrationNumber === undefined)
    return null;
  if (draft.entryId !== null && draft.reason.trim() === "") return null;
  return { bookDate: draft.bookDate, memo, registrationNumber, lines };
}

/**
 * The date in a month that a new entry takes: today (`YYYY-MM-DD` on the
 * clock of the books) in the month of today, else the month's first or last
 * day.
 */
export function defaultBookDate(month: string, today: string): string {
  const todayMonth = today.slice(0, 7);
  if (month === todayMonth) return today;
  if (month > todayMonth) return `${month}-01`;
  return ledgerLastDay(month);
}
