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

export type DraftLine = Readonly<{
  key: string;
  accountCode: string;
  subAccountCode: string;
  taxCategory: string;
  debit: string;
  credit: string;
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

export type LineAccount = Named & Readonly<{ subAccounts: readonly Named[] }>;

export const NO_SUB_ACCOUNT = "";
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

function amountOf(text: string): number | null {
  const value = wholeYen(text);
  return value !== null && value > 0 ? value : null;
}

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

type WaitingRef = Readonly<{ draftId: string; version: number }>;

export type EntryDraft = Readonly<{
  entryId: string | null;
  waiting: WaitingRef | null;
  bookDate: string;
  memo: string;
  reason: string;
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

export function typedRegistrationNumber(
  draft: Pick<EntryDraft, "registrationNumber">,
): string | null | undefined {
  const number = typedCellText(draft.registrationNumber)
    .replace(/[\s-]/gu, "")
    .toUpperCase();
  if (number === "") return null;
  return T_NUMBER.test(number) ? number : undefined;
}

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

export function defaultBookDate(month: string, today: string): string {
  const todayMonth = today.slice(0, 7);
  if (month === todayMonth) return today;
  if (month > todayMonth) return `${month}-01`;
  return ledgerLastDay(month);
}
