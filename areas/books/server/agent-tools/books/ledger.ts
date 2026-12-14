import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  BOOKS_FIXED_ENTRY_KINDS,
  parseBooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";

import {
  defineBooksTool,
  type LedgerBillPayRequest,
  type LedgerDraftProposeRequest,
  type LedgerFixedEntryRequest,
  type LedgerEntryReverseRequest,
  type LedgerMonthCloseRequest,
  type LedgerReadRequest,
  type LedgerOfficeRuleRequest,
  type LedgerPayoutsPostRequest,
  type LedgerReceiptLimitRequest,
} from "./services";

/** The books of the Books page for the Portal chat agent (Plan 110). */

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;
const CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const ENTRY_ID = /^ent_[0-9a-f]{32}$/u;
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

/** A corrected entry with a date, codes of the chart and equal sides. */
function decodeCorrection(
  correction: Readonly<{
    bookDate: string;
    memo: string;
    lines: readonly Readonly<{
      accountCode: string;
      subAccountCode: string | null;
      side: "debit" | "credit";
      amount: number;
    }>[];
  }>,
): NonNullable<LedgerEntryReverseRequest["correction"]> {
  if (!DATE.test(correction.bookDate))
    throw new ProposalArgumentError(
      "ledger_entry_reverse needs correction.bookDate as YYYY-MM-DD, such as 2026-12-10.",
    );
  const total = (side: "debit" | "credit") =>
    correction.lines
      .filter((line) => line.side === side)
      .reduce((sum, line) => sum + line.amount, 0);
  if (total("debit") !== total("credit"))
    throw new ProposalArgumentError(
      `The debits (${total("debit")}) and the credits (${total("credit")}) of correction.lines differ. Give lines whose debits equal the credits.`,
    );
  const lines = correction.lines.map((line) => {
    if (
      !CODE.test(line.accountCode) ||
      (line.subAccountCode !== null && !CODE.test(line.subAccountCode))
    )
      throw new ProposalArgumentError(
        "Each line of correction needs accountCode, and subAccountCode or null, as ledger_read view overview gives them.",
      );
    return {
      accountCode: line.accountCode,
      ...(line.subAccountCode === null
        ? {}
        : { subAccountCode: line.subAccountCode }),
      side: line.side,
      amount: line.amount,
    };
  });
  return { bookDate: correction.bookDate, memo: correction.memo.trim(), lines };
}

export const ledgerEntryReverse = defineBooksTool({
  name: "ledger_entry_reverse",
  description:
    "Propose the reversal of one entry of the books, or its correction. It changes nothing: an admin or the owner who asked confirms on a card, and then the books get a new entry with each line on the other side. The first entry stays. " +
    "Give entryId (ent_…) from ledger_read and reason, the person's words for why. A reversal cannot be reversed, and an entry has one reversal. " +
    "To correct the entry, as an edit on the Books page does, give correction: the whole corrected entry with bookDate (YYYY-MM-DD), memo and lines (accountCode and subAccountCode from ledger_read view overview, side debit or credit, amount in yen with tax); the debits equal the credits. The confirmation then posts the reversal and the corrected entry, which replaces the first. Give correction null for a reversal only.",
  input: Type.Object(
    {
      entryId: textLimit(Type.String({ maxLength: 64 })),
      reason: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
      correction: Type.Union([
        Type.Object(
          {
            bookDate: textLimit(Type.String({ maxLength: 10 })),
            memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
            lines: Type.Array(
              Type.Object(
                {
                  accountCode: textLimit(Type.String({ maxLength: 64 })),
                  subAccountCode: Type.Union([
                    textLimit(Type.String({ maxLength: 64 })),
                    Type.Null(),
                  ]),
                  side: Type.Union([
                    Type.Literal("debit"),
                    Type.Literal("credit"),
                  ]),
                  amount: Type.Integer({ minimum: 1 }),
                },
                { additionalProperties: false },
              ),
              { minItems: 2, maxItems: 40 },
            ),
          },
          { additionalProperties: false },
        ),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerEntryReverseRequest => {
    if (!ENTRY_ID.test(input.entryId))
      throw new ProposalArgumentError(
        "ledger_entry_reverse needs entryId as ledger_read gives it, such as ent_ and 32 hex digits.",
      );
    return {
      entryId: input.entryId,
      reason: input.reason.trim(),
      correction:
        input.correction === null ? null : decodeCorrection(input.correction),
    };
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksEntryReverse,
  },
  directOnly: true,
  unavailable: "the reversal of an entry is unavailable",
  handler: ({ proposeEntryReverse }) =>
    proposeEntryReverse === undefined
      ? undefined
      : (request) => proposeEntryReverse(request),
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

export const ledgerReceiptLimitSet = defineBooksTool({
  name: "ledger_receipt_limit_set",
  description:
    "Propose a new limit under which a receipt posts by itself, as on the Books page. Sous Chef reads each receipt photo that a member adds; the receipt posts with no person when its shop is in earlier entries, the member said who paid and the total is under the limit. Each other receipt waits on the Books page. " +
    "Give receiptPostLimit in yen with tax, from 0 (each receipt waits for a person) to 10000. ledger_read view overview gives the limit now. It changes nothing: an admin or the owner who asked confirms on a card.",
  input: Type.Object(
    {
      receiptPostLimit: Type.Integer({ minimum: 0, maximum: 10_000 }),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerReceiptLimitRequest => ({
    receiptPostLimit: input.receiptPostLimit,
  }),
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksSettingsChange,
  },
  directOnly: true,
  unavailable: "a change of the limit is unavailable",
  handler: ({ proposeReceiptLimit }) =>
    proposeReceiptLimit === undefined
      ? undefined
      : (request) => proposeReceiptLimit(request),
});

export const ledgerOfficeRuleAdopt = defineBooksTool({
  name: "ledger_office_rule_adopt",
  description:
    "Propose the office rule of the receipt photos (スキャナ保存の事務処理規程), as on the Documents sheet of the Books page. Without the rule, a receipt photo stays the original only when a member adds it within about 7 business days after its date; with the rule, each receipt from the rule's first day has the business cycle (about 2 months) and then about 7 business days. A photo out of its period is a copy, and the shop keeps the paper. " +
    "The rule names the business, the manager who checks each photo (管理責任者) and the person who takes the photos (作業担当者); in a shop of one person, both are the owner. Ask the person for names that you do not know. ledger_read view overview gives officeRule: null, or the first day of the rule. A second rule is a new version with other names; its first day stays. It changes nothing: an admin or the owner who asked confirms on a card.",
  input: Type.Object(
    {
      business: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
      manager: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
      operator: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerOfficeRuleRequest => ({
    business: input.business,
    manager: input.manager,
    operator: input.operator,
  }),
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksSettingsChange,
  },
  directOnly: true,
  unavailable: "the office rule is unavailable",
  handler: ({ proposeOfficeRule }) =>
    proposeOfficeRule === undefined
      ? undefined
      : (request) => proposeOfficeRule(request),
});

export const booksPayoutsPost = defineBooksTool({
  name: "books_payouts_post",
  description:
    "Propose the post of the payouts of one month to the books, as Post the payouts on the Books page. A payout is the money that Square sent to the shop's bank; Pantry reads each of its entries. Each payout that arrived in month becomes one entry: the money at the bank (普通預金), Square's fees (支払手数料, with no consumption tax) and the card sales that it pays out (売掛金 of Square), with a chargeback or a hold in 未収入金. " +
    "Give month as YYYY-MM. It changes nothing: an admin or the owner who asked confirms on a card. A payout in the books already does not post again, and a payout with an entry type that the books do not know waits on the Books page for a person to choose its account. KOMOJU and GMO payouts are not read.",
  input: Type.Object(
    { month: textLimit(Type.String({ minLength: 7, maxLength: 7 })) },
    { additionalProperties: false },
  ),
  decode: (input): LedgerPayoutsPostRequest => {
    if (!MONTH.test(input.month))
      throw new ProposalArgumentError(
        "books_payouts_post needs month as YYYY-MM, such as 2026-11.",
      );
    return { month: input.month };
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksPayoutsPost,
  },
  directOnly: true,
  unavailable: "the post of the payouts is unavailable",
  handler: ({ proposePayoutsPost }) =>
    proposePayoutsPost === undefined
      ? undefined
      : (request) => proposePayoutsPost(request),
});

export const booksBillPay = defineBooksTool({
  name: "books_bill_pay",
  description:
    "Propose the payment of open bills of one supplier, as Pay on the Accounts sheet of the Books page. ledger_read view open_items lists the open bills (買掛金) with the sub-account of each supplier (supplier-<supplier id>), the entry id, the line number and the open amount. " +
    "Give subAccountCode of the supplier; bills: the entryId and lineNo of each bill that the payment pays in full (at most 20), or null for each open bill of the supplier; paidFrom drawer (現金 レジ), safe (現金 金庫) or bank (普通預金; bankCode: the sub-account of the bank account, null for the shop's one account); bookDate (YYYY-MM-DD) of the payment; fee: the transfer fee (振込手数料) in yen, 0 for none and for cash, at most 1,000. " +
    "It changes nothing: an admin or the owner who asked confirms on a card. Then one entry posts, and the bills are paid. A bank line of the payment on a statement later matches the entry; it posts nothing again.",
  input: Type.Object(
    {
      subAccountCode: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
      bills: Type.Union([
        Type.Array(
          Type.Object(
            {
              entryId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
              lineNo: Type.Integer({ minimum: 1 }),
            },
            { additionalProperties: false },
          ),
          { minItems: 1, maxItems: 20 },
        ),
        Type.Null(),
      ]),
      paidFrom: Type.Union([
        Type.Literal("drawer"),
        Type.Literal("safe"),
        Type.Literal("bank"),
      ]),
      bankCode: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 64 })),
        Type.Null(),
      ]),
      bookDate: textLimit(Type.String({ minLength: 10, maxLength: 10 })),
      fee: Type.Integer({ minimum: 0, maximum: 1_000 }),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerBillPayRequest => {
    if (
      !CODE.test(input.subAccountCode) ||
      !DATE.test(input.bookDate) ||
      (input.bankCode !== null && !CODE.test(input.bankCode)) ||
      input.bills?.some((bill) => !ENTRY_ID.test(bill.entryId)) === true
    )
      throw new ProposalArgumentError(
        "books_bill_pay needs subAccountCode (supplier-<supplier id>), bookDate as YYYY-MM-DD, and entry ids as ent_ and 32 hex digits.",
      );
    if (input.fee > 0 && input.paidFrom !== "bank")
      throw new ProposalArgumentError(
        "A transfer fee comes only with a payment from a bank account: give fee 0 for the drawer or the safe.",
      );
    return {
      subAccountCode: input.subAccountCode,
      bills: input.bills,
      paidFrom:
        input.paidFrom === "bank"
          ? input.bankCode === null
            ? { kind: "bank" }
            : { kind: "bank", subAccountCode: input.bankCode }
          : { kind: input.paidFrom },
      bookDate: input.bookDate,
      fee: input.fee,
    };
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksBillsPay,
  },
  directOnly: true,
  unavailable: "the payment of bills is unavailable",
  handler: ({ proposeBillPay }) =>
    proposeBillPay === undefined
      ? undefined
      : (request) => proposeBillPay(request),
});

export const booksFixedEntryPropose = defineBooksTool({
  name: "books_fixed_entry_propose",
  description:
    "Propose a new fixed entry of the books: a contract that the books post each month, paid from the bank (普通預金). kind rent posts 地代家賃, insurance 保険料, subscription 通信費 (a phone line, a software plan), each with amount (yen with tax) on dayOfMonth (the last day of a shorter month). kind loan posts each payment of the bank's repayment schedule (返済予定表) split into 借入金 (the principal) and 支払利息 (the interest): give scheduleCsv, one row for each payment with date (YYYY-MM-DD), principal, interest and the balance after it, and amount and dayOfMonth null. " +
    "Give memo (the name of the contract), counterparty (the landlord, the insurer, the bank) and registrationNumber (T and 13 digits) when the contract prints it, firstMonth and endMonth (the last month that posts; null for no end) as YYYY-MM, and bankSubAccountCode: the bank account that pays (a sub-account of ordinary_deposits, such as bank-2; view overview lists them), needed when the shop has two or more, else null. ledger_read view fixed_entries lists the fixed entries. It changes nothing: an admin or the owner who asked confirms on a card. Nothing posts until Post the fixed entries on the Books page posts a month that has ended. A contract file is added on the Books page only.",
  input: Type.Object(
    {
      kind: Type.Union(
        BOOKS_FIXED_ENTRY_KINDS.map((kind) => Type.Literal(kind)),
      ),
      memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
      counterparty: Type.Union([
        textLimit(Type.String({ maxLength: 120 })),
        Type.Null(),
      ]),
      registrationNumber: Type.Union([
        textLimit(Type.String({ maxLength: 14 })),
        Type.Null(),
      ]),
      amount: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
      dayOfMonth: Type.Union([
        Type.Integer({ minimum: 1, maximum: 31 }),
        Type.Null(),
      ]),
      firstMonth: textLimit(Type.String({ minLength: 7, maxLength: 7 })),
      endMonth: Type.Union([
        textLimit(Type.String({ minLength: 7, maxLength: 7 })),
        Type.Null(),
      ]),
      scheduleCsv: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 60_000 })),
        Type.Null(),
      ]),
      bankSubAccountCode: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 64 })),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerFixedEntryRequest => {
    const optional = <Name extends string, Value>(
      name: Name,
      value: Value | null,
    ) => (value === null ? {} : ({ [name]: value } as Record<Name, Value>));
    const parsed = parseBooksFixedEntryRequest({
      kind: input.kind,
      memo: input.memo,
      firstMonth: input.firstMonth,
      ...optional("counterparty", input.counterparty),
      ...optional("registrationNumber", input.registrationNumber),
      ...optional("amount", input.amount),
      ...optional("dayOfMonth", input.dayOfMonth),
      ...optional("endMonth", input.endMonth),
      ...optional("scheduleCsv", input.scheduleCsv),
      ...optional("bankSubAccountCode", input.bankSubAccountCode),
    });
    if (!parsed.ok)
      throw new ProposalArgumentError(
        "books_fixed_entry_propose needs firstMonth and endMonth as YYYY-MM, registrationNumber as T and 13 digits or null, and a whole amount. Nothing changed.",
      );
    const loan = input.kind === "loan";
    if (
      loan
        ? input.scheduleCsv === null || input.amount !== null
        : input.amount === null || input.dayOfMonth === null
    )
      throw new ProposalArgumentError(
        loan
          ? "A loan needs scheduleCsv, the rows of the bank's repayment schedule, and amount null. Ask the person for the schedule."
          : "A fixed entry needs amount (yen with tax) and dayOfMonth. Ask the person.",
      );
    return parsed.value;
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksSettingsChange,
  },
  directOnly: true,
  unavailable: "a new fixed entry is unavailable",
  handler: ({ proposeFixedEntry }) =>
    proposeFixedEntry === undefined
      ? undefined
      : (request) => proposeFixedEntry(request),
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

export const booksMonthClose = defineBooksTool({
  name: "books_month_close",
  description:
    "Close a month of the books that has ended, as the Close sheet of the Books page does. Give month as YYYY-MM, and safeCount: the cash in the safe in yen that the person counted. Ask the person for the count; do not guess it. Give postSafeDifference true only when the person said to post a difference of the safe to 現金過不足. " +
    "The close runs its checks: the months before are closed, the opening entry, a close of each day with sales, no row that waits, the drawer holds the next float of the last close, and the safe holds the count. When each passes, it posts the entries of the close (the days with no entry, the payouts, the fixed entries, the month-end stock, a difference of the safe) and closes the month; a closed month never opens again. When a check fails, nothing changes, and it answers the checks that fail. The bank and the cards are not checked yet. Only an admin or the owner may ask.",
  input: Type.Object(
    {
      month: textLimit(Type.String({ minLength: 7, maxLength: 7 })),
      safeCount: Type.Integer({ minimum: 0, maximum: 100_000_000_000 }),
      postSafeDifference: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  decode: (input): LedgerMonthCloseRequest => {
    if (!MONTH.test(input.month))
      throw new ProposalArgumentError(
        "books_month_close needs month as YYYY-MM, such as 2026-11.",
      );
    return input;
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "A closed month answers its close, and a refused close changed nothing.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksMonthClose,
  },
  unavailable: "the month close of the books is unavailable",
  prepare: ({ closeMonth }) =>
    closeMonth === undefined ? undefined : (request) => closeMonth(request),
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
