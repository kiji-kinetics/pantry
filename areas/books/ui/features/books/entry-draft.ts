import type {
  AddLedgerAccount,
  LedgerEntry,
  LedgerLine,
  LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The lines of an entry as a person types them in the Books workbook (Plan
 * 110). A line is a row of the grid: an account, a sub-account, and an
 * amount in its debit or its credit cell. An amount stays text until it posts.
 */

export type DraftLine = Readonly<{
  key: string;
  accountCode: string;
  subAccountCode: string;
  debit: string;
  credit: string;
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

export function blankLine(accountCode = ""): DraftLine {
  return {
    key: crypto.randomUUID(),
    accountCode,
    subAccountCode: NO_SUB_ACCOUNT,
    debit: "",
    credit: "",
  };
}

function draftLineOf(line: LedgerLine): DraftLine {
  const amount = String(line.amount);
  return {
    key: crypto.randomUUID(),
    accountCode: line.accountCode,
    subAccountCode: line.subAccountCode ?? NO_SUB_ACCOUNT,
    debit: line.side === "debit" ? amount : "",
    credit: line.side === "credit" ? amount : "",
  };
}

/** The whole yen of a typed amount, or null when it is not one. */
function amountOf(text: string): number | null {
  const digits = text.replace(/[,\s¥円]/gu, "");
  if (!/^[0-9]{1,13}$/u.test(digits)) return null;
  const value = Number(digits);
  return value > 0 ? value : null;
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
    posted.push({
      accountCode: line.accountCode,
      ...(line.subAccountCode === NO_SUB_ACCOUNT
        ? {}
        : { subAccountCode: line.subAccountCode }),
      side: debit === null ? "credit" : "debit",
      amount: debit ?? credit ?? 0,
    });
  }
  const totals = draftTotals(lines);
  return posted.length >= 2 &&
    totals.debit > 0 &&
    totals.debit === totals.credit
    ? posted
    : null;
}

/** An entry as a person types it: a new entry, or a posted one in edit. */
export type EntryDraft = Readonly<{
  /** The entry that the draft corrects; null for a new entry. */
  entryId: string | null;
  bookDate: string;
  memo: string;
  /** Why the entry changes: asked for a correction only. */
  reason: string;
  lines: readonly DraftLine[];
}>;

export function newEntryDraft(bookDate: string): EntryDraft {
  return {
    entryId: null,
    bookDate,
    memo: "",
    reason: "",
    lines: [blankLine(), blankLine()],
  };
}

export function correctionDraft(entry: LedgerEntry): EntryDraft {
  return {
    entryId: entry.entryId,
    bookDate: entry.bookDate,
    memo: entry.memo,
    reason: "",
    lines: entry.lines.map(draftLineOf),
  };
}

/** A draft that the post or the save can send, or null when it is not one. */
export function readyEntry(draft: EntryDraft): Readonly<{
  bookDate: string;
  memo: string;
  lines: LedgerLineInput[];
}> | null {
  const lines = postableLines(draft.lines);
  const memo = draft.memo.trim();
  if (lines === null || memo === "") return null;
  if (draft.entryId !== null && draft.reason.trim() === "") return null;
  return { bookDate: draft.bookDate, memo, lines };
}

/** The date in a month that a new entry takes: today in the month of today. */
export function defaultBookDate(month: string, today: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const todayDate = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const todayMonth = todayDate.slice(0, 7);
  if (month === todayMonth) return todayDate;
  if (month > todayMonth) return `${month}-01`;
  const [year = 0, number = 1] = month.split("-").map(Number);
  return `${month}-${pad(new Date(year, number, 0).getDate())}`;
}
