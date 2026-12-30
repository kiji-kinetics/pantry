import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  defineBooksTool,
  type LedgerDraftProposeRequest,
  type LedgerReadRequest,
} from "./services";

/** The books of the Books page for the Portal chat agent (Plan 110). */

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const DATE = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u;
const LINE_ID = /^stl_[0-9a-f]{32}$/u;

export const ledgerRead = defineBooksTool({
  name: "ledger_read",
  description:
    "Read the books of the shop, as the Books page shows them. Only an admin or the owner may read them; an operator reads view open_lines only. view overview: the setup, the chart of accounts, the months with their state and entry count, and receiptPostLimit: a receipt that a member adds posts by itself under it (0: never). " +
    "view trial_balance: the 残高試算表 of month (YYYY-MM): for each account the balance before the month, the debits, the credits and the balance after it. " +
    "view account_ledger: the 総勘定元帳 of accountCode in month, with a running balance. view entries: each entry of month with its lines. " +
    "view source: the entries of one source (sourceKind and sourceId), such as a reversal and its replacement. " +
    "view drafts: the rows that wait for a person on the Books page, of every month, such as a receipt that a person added; a line may lack its account or its amount. A person fills them in and confirms them on the Books page: say what waits, and what to fill in. " +
    "view documents: the receipts and bills of the books, with the date, the amount and the counterparty of the entry that each one proves; search with from and to (YYYY-MM-DD), minAmount and maxAmount (yen), and part of counterparty, alone or together. mark copy means that the paper stays the original. " +
    "view fixed_entries: the contracts that the books post each month (rent, insurance, subscriptions, loans), with the account, the amount or the repayment schedule, the day, the first and the end month, and the state (active or ended). " +
    "view open_items: the lines that are not paid or cleared yet, with the amount that stays open; by default the suppliers' bills (買掛金, accounts_payable) with the sub-account of each supplier. Give accountCode for another account, such as other_payables, and subAccountCode for one supplier or card, such as supplier-<supplier id>; else null. " +
    "view stock: the month-end stock of month as the books keep it: the stock list (each item, its kind, quantity, unit cost at the last purchase cost, value and cost basis; CSV text) and the stock entries; stockList null when an admin has not posted the stock of that month on the Books page. " +
    "view statement: the bank or card statement of subAccountCode (a bank account or a card, such as bank-1 or card-1; view overview lists the sub-accounts of ordinary_deposits and other_payables) for month: its period, its files, its closing balance and each line with its state (matched, at_close: a fixed entry posts at the month close, waiting: a row waits for a receipt or No receipt, fee: a KOMOJU or GMO payout waits for its fee, open) and the entries that it matches. " +
    "view statement_accounts: the bank accounts and the cards of the shop with statements, each with its subAccountCode, its kind, its name, the closing day of a card and the holder of a card; members, the people who may hold a card (userId and name); and payoutBanks, the bank account that the payouts of each provider reach, or null. " +
    "view open_lines: each bank or card line that no entry proves yet, the oldest first, with its row (draftId) when one waits, and askedOf: whom Sous Chef asked for its receipt, or null. An operator reads this view only, and only the lines that Sous Chef asked them about. With the person's answer, stage the expense on the line's row with ledger_draft_propose and statementLineId. " +
    "Amounts are yen, with tax. Answer where the person asks: Pantry itself holds an answer that would reach a person who may not read the books, until a person who may read them allows it.",
  input: Type.Object(
    {
      view: Type.Union([
        Type.Literal("overview"),
        Type.Literal("trial_balance"),
        Type.Literal("account_ledger"),
        Type.Literal("entries"),
        Type.Literal("source"),
        Type.Literal("drafts"),
        Type.Literal("documents"),
        Type.Literal("open_items"),
        Type.Literal("stock"),
        Type.Literal("fixed_entries"),
        Type.Literal("statement"),
        Type.Literal("statement_accounts"),
        Type.Literal("open_lines"),
      ]),
      month: Type.Union([
        textLimit(Type.String({ maxLength: 7 })),
        Type.Null(),
      ]),
      accountCode: Type.Union([
        textLimit(Type.String({ maxLength: 64 })),
        Type.Null(),
      ]),
      subAccountCode: Type.Optional(
        Type.Union([textLimit(Type.String({ maxLength: 64 })), Type.Null()]),
      ),
      sourceKind: Type.Union([
        textLimit(Type.String({ maxLength: 64 })),
        Type.Null(),
      ]),
      sourceId: Type.Union([
        textLimit(Type.String({ maxLength: 128 })),
        Type.Null(),
      ]),
      from: Type.Union([
        textLimit(Type.String({ maxLength: 10 })),
        Type.Null(),
      ]),
      to: Type.Union([textLimit(Type.String({ maxLength: 10 })), Type.Null()]),
      minAmount: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
      maxAmount: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
      counterparty: Type.Union([
        textLimit(Type.String({ maxLength: 120 })),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerReadRequest => {
    const month = () => {
      if (input.month === null || !MONTH.test(input.month))
        throw new ProposalArgumentError(
          `ledger_read view ${input.view} needs month as YYYY-MM, such as 2026-12.`,
        );
      return input.month;
    };
    switch (input.view) {
      case "overview":
        return { view: "overview" };
      case "drafts":
        return { view: "drafts" };
      case "fixed_entries":
        return { view: "fixed_entries" };
      case "open_lines":
        return { view: "open_lines" };
      case "statement_accounts":
        return { view: "statement_accounts" };
      case "statement": {
        const sub = input.subAccountCode ?? null;
        if (sub === null || !CODE.test(sub))
          throw new ProposalArgumentError(
            "ledger_read view statement needs subAccountCode, a bank account or a card such as bank-1 or card-1. Read view overview for the sub-accounts.",
          );
        return { view: "statement", subAccountCode: sub, month: month() };
      }
      case "open_items": {
        const sub = input.subAccountCode ?? null;
        for (const code of [input.accountCode, sub])
          if (code !== null && !CODE.test(code))
            throw new ProposalArgumentError(
              "ledger_read view open_items needs accountCode and subAccountCode as codes of the chart, such as accounts_payable and supplier-flour-mill, or null.",
            );
        return {
          view: "open_items",
          accountCode: input.accountCode,
          subAccountCode: sub,
        };
      }
      case "documents": {
        for (const date of [input.from, input.to])
          if (date !== null && !DATE.test(date))
            throw new ProposalArgumentError(
              "ledger_read view documents needs from and to as YYYY-MM-DD, such as 2026-12-01, or null.",
            );
        return {
          view: "documents",
          query: {
            ...(input.from === null ? {} : { from: input.from }),
            ...(input.to === null ? {} : { to: input.to }),
            ...(input.minAmount === null ? {} : { minAmount: input.minAmount }),
            ...(input.maxAmount === null ? {} : { maxAmount: input.maxAmount }),
            ...(input.counterparty === null || input.counterparty.trim() === ""
              ? {}
              : { counterparty: input.counterparty.trim() }),
          },
        };
      }
      case "trial_balance":
        return { view: "trial_balance", month: month() };
      case "entries":
        return { view: "entries", month: month() };
      case "stock":
        return { view: "stock", month: month() };
      case "account_ledger":
        if (input.accountCode === null || !CODE.test(input.accountCode))
          throw new ProposalArgumentError(
            "ledger_read view account_ledger needs accountCode, a code of the chart such as cash. Read view overview for the chart.",
          );
        return {
          view: "account_ledger",
          month: month(),
          accountCode: input.accountCode,
        };
      case "source":
        if (
          input.sourceKind === null ||
          !CODE.test(input.sourceKind) ||
          input.sourceId === null ||
          input.sourceId.length === 0
        )
          throw new ProposalArgumentError(
            "ledger_read view source needs sourceKind and sourceId, as an entry names them.",
          );
        return {
          view: "source",
          sourceKind: input.sourceKind,
          sourceId: input.sourceId,
        };
    }
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksLedgerRead,
  },
  unavailable: "the books read is unavailable",
  handler: ({ readLedger }) =>
    readLedger === undefined ? undefined : (request) => readLedger(request),
});

const nullableText = (maxLength: number) =>
  Type.Union([
    textLimit(Type.String({ minLength: 1, maxLength })),
    Type.Null(),
  ]);

export const ledgerDraftPropose = defineBooksTool({
  name: "ledger_draft_propose",
  description:
    'Put an expense of the shop in the books from the words of the person who asked, such as "I paid 1,200 for milk from the drawer". It posts nothing: the expense waits as a row on the Books page, and an admin or the owner checks it and confirms it. An operator, an admin or the owner may ask. ' +
    "Give bookDate (YYYY-MM-DD, the day of the payment), memo (what it was for, in the person's words), counterparty (the shop or the person who was paid, or null), and paidBy: drawer for cash from the register drawer, card for the shop's card, me when the person who asked paid, on_account for a supplier's bill that the shop pays later (give supplierId, the id of the supplier that supplier_read gives), or null when the person did not say. " +
    "Give lines: one line for each kind of expense, with amount in yen with tax, accountCode from ledger_read view overview or null when you do not know it, and taxCategory or null for the account's own. The books add the line of who paid. " +
    "Ask the person for the amount when they did not give it; do not guess it. " +
    "When the person's current message carries the receipt as a photo or a PDF, read the date, the counterparty and the amounts from it, and give receiptFile: the place of the receipt among the files of the message, 1 for the first. The books keep the file with the row. Give receiptFile null when no file of the message is the receipt. One call is one receipt. " +
    "When the expense is a bank or card line with no entry (ledger_read view open_lines), give statementLineId: the line's row gets the expense, with the line's date and amount; the lines must add up to the line's amount, and paidBy is null. Else give statementLineId null. " +
    `When the person answers Sous Chef's question for the receipt of such a line, read view open_lines and find the line by its date, amount and text. With a photo of the receipt, give receiptFile. With "No receipt", give receiptFile null, counterparty the payee and memo the purpose: when an admin confirms the row, its input tax is not deducted (控除不可), except 少額特例 under ¥${BOOKS_SMALL_AMOUNT_LIMIT.toLocaleString("en-US")}.`,

  input: Type.Object(
    {
      bookDate: textLimit(Type.String({ maxLength: 10 })),
      memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
      counterparty: nullableText(120),
      paidBy: Type.Union([
        Type.Literal("drawer"),
        Type.Literal("card"),
        Type.Literal("me"),
        Type.Literal("on_account"),
        Type.Null(),
      ]),
      supplierId: Type.Optional(nullableText(256)),
      lines: Type.Array(
        Type.Object(
          {
            accountCode: nullableText(64),
            taxCategory: nullableText(64),
            amount: Type.Integer({ minimum: 1, maximum: 100_000_000 }),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 20 },
      ),
      receiptFile: Type.Union([
        Type.Integer({ minimum: 1, maximum: 20 }),
        Type.Null(),
      ]),
      statementLineId: Type.Optional(nullableText(64)),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerDraftProposeRequest => {
    const lineId = input.statementLineId ?? null;
    if (lineId !== null && !LINE_ID.test(lineId))
      throw new ProposalArgumentError(
        "ledger_draft_propose needs statementLineId as ledger_read view open_lines gives it, such as stl_…, or null.",
      );
    if (!DATE.test(input.bookDate))
      throw new ProposalArgumentError(
        "ledger_draft_propose needs bookDate as YYYY-MM-DD, such as 2026-12-10.",
      );
    const code = (value: string | null) => {
      if (value !== null && !CODE.test(value))
        throw new ProposalArgumentError(
          "Give accountCode and taxCategory as ledger_read view overview gives them, or null.",
        );
      return value;
    };
    return {
      bookDate: input.bookDate,
      memo: input.memo.trim(),
      counterparty: input.counterparty?.trim() || null,
      payer: payerOf(input.paidBy, input.supplierId ?? null),
      lines: input.lines.map((line) => ({
        accountCode: code(line.accountCode),
        taxCategory: code(line.taxCategory),
        amount: line.amount,
      })),
      receiptFile: input.receiptFile,
      statementLineId: lineId,
    };
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason: "The same call or the same file again adds no second row.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksEntryPropose,
  },
  unavailable: "an expense in the books is unavailable",
  prepare: ({ proposeDraft }) =>
    proposeDraft === undefined
      ? undefined
      : (request, call) => proposeDraft(request, call.operationId),
});

export const booksMonthExport = defineBooksTool({
  name: "books_month_export",
  description:
    "The pack of one month of the books, for a shop that still has an accountant or for the archive: one ZIP file with the journal (one row for each line), the trial balance, the list of documents with their files, and the waste list. " +
    "Give month as YYYY-MM. It answers the state of the month, the counts and the totals of the pack and its files; it sends no file. An admin or the owner downloads the pack on the Books page. A month that is still open can change after the download.",
  input: Type.Object(
    { month: textLimit(Type.String({ minLength: 7, maxLength: 7 })) },
    { additionalProperties: false },
  ),
  decode: (input): LedgerReadRequest => {
    if (!MONTH.test(input.month))
      throw new ProposalArgumentError(
        "books_month_export needs month as YYYY-MM, such as 2026-11.",
      );
    return { view: "pack", month: input.month };
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksLedgerRead,
  },
  unavailable: "the pack of the books is unavailable",
  handler: ({ readLedger }) =>
    readLedger === undefined ? undefined : (request) => readLedger(request),
});

/** Who paid, with the supplier of a bill on account. */
function payerOf(
  paidBy: "drawer" | "card" | "me" | "on_account" | null,
  supplierId: string | null,
): LedgerDraftProposeRequest["payer"] {
  if (paidBy !== "on_account") return paidBy === null ? null : { paidBy };
  if (supplierId === null || supplierId.trim() === "")
    throw new ProposalArgumentError(
      "A bill on account needs supplierId: the id of the supplier, as supplier_read gives it. Ask the person which supplier sent the bill.",
    );
  return { paidBy, supplierId: supplierId.trim() };
}
