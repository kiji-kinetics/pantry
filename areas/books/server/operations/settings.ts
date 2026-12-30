import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { parseBooksOfficeRuleRequest } from "@kiji-kinetics/area-books-contract/ui/office-rule";
import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import { setReceiptPostLimit } from "../books";
import { adoptOfficeRule } from "../office-rule";
import {
  BOOKS_REFUSALS,
  BOOK_DATE,
  afterChange,
  booksScope,
  cardBooks,
  fact,
  setUpBooksOf,
  writtenFact,
  yen,
} from "./parts";

/**
 * The two settings of the receipts (Plan 110, BKS-01), as operations
 * (FND-12): the limit under which a receipt posts by itself (D4), and the
 * office rule of the receipt photos (事務処理規程).
 */

type Step = OperationCardContext<Env>;

const SETTINGS_AUTHORITY = {
  capability: CAPABILITY_KEYS.booksSettingsChange,
  role: "admin",
  readRole: "admin",
} as const;

const LIMIT = Type.Integer({ minimum: 0, maximum: BOOKS_SMALL_AMOUNT_LIMIT });

const limitOutcome = Type.Object(
  { receiptPostLimit: LIMIT, previousLimit: LIMIT },
  { additionalProperties: false },
);

export const ledgerReceiptLimitSet = defineOperation({
  id: "ledger_receipt_limit.set",
  title: {
    en: "Change the limit under which a receipt posts by itself",
    ja: "領収書を自動で記帳する上限を変更",
  },
  description:
    "Change the limit under which a receipt posts by itself, as on the Books page. Sous Chef reads each receipt photo that a member adds; the receipt posts with no person when its shop is in earlier entries, the member said who paid and the total is under the limit. Each other receipt waits on the Books page. " +
    `Give receiptPostLimit in yen with tax, from 0 (each receipt waits for a person) to ${String(BOOKS_SMALL_AMOUNT_LIMIT)}. ledger_read view overview gives the limit of now.`,
  input: Type.Object(
    { receiptPostLimit: LIMIT },
    { additionalProperties: false },
  ),
  outcome: limitOutcome,
  refusals: BOOKS_REFUSALS,
  subject: () => ({ type: "books_settings", id: null }),
  authority: SETTINGS_AUTHORITY,
  // One amount: the input holds no text.
  content: {
    scope: "books:settings",
    reaches: "organisation",
    readers: "asker",
  },
  // Under a higher limit, receipts post with no person. The same step with
  // the limit of before takes the change back; the entries of between stay.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "ledger_receipt_limit.set",
    input: (_input, { previousLimit }) => ({ receiptPostLimit: previousLimit }),
  },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { receiptPostLimit },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    if (books.receiptPostLimit === receiptPostLimit)
      return refused("books_limit_unchanged");
    return {
      kind: "card",
      facts: [
        {
          label: {
            en: "A receipt posts by itself under",
            ja: "自動で記帳する上限",
          },
          before: yen(books, books.receiptPostLimit),
          after: yen(books, receiptPostLimit),
        },
      ],
    };
  },
  say: {
    en: ({ receiptPostLimit }) =>
      receiptPostLimit === 0
        ? "Each receipt now waits for a person."
        : `A receipt now posts by itself under ${String(receiptPostLimit)} yen.`,
    ja: ({ receiptPostLimit }) =>
      receiptPostLimit === 0
        ? "すべての領収書が、確認を待つようになりました。"
        : `${String(receiptPostLimit)}円未満の領収書は、自動で記帳されます。`,
  },
  run: async (
    context: OperationContext<Env>,
    { receiptPostLimit },
  ): Promise<OperationRun<Static<typeof limitOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    // The limit is a value of Pantry's own record of the books.
    const set = await setReceiptPostLimit(
      booksScope(context),
      receiptPostLimit,
    );
    if (!set.ok) return afterChange(set.error);
    return {
      kind: "done",
      outcome: {
        receiptPostLimit: set.value.receiptPostLimit,
        previousLimit: books.receiptPostLimit,
      },
    };
  },
});

const NAME = textLimit(Type.String({ minLength: 1, maxLength: 80 }));

const ruleInput = Type.Object(
  { business: NAME, manager: NAME, operator: NAME },
  { additionalProperties: false },
);

const ruleOutcome = Type.Object(
  {
    /** The first day of the first version of the rule. */
    fromDate: BOOK_DATE,
    documentId: Type.String({ pattern: "^doc_[0-9a-f]{32}$" }),
    /** False: the books had the rule with these names already. */
    changed: Type.Boolean(),
    /** The version of before, when this one replaced it. */
    replacedDocumentId: orNull(Type.String({ pattern: "^doc_[0-9a-f]{32}$" })),
  },
  { additionalProperties: false },
);

export const ledgerOfficeRuleAdopt = defineOperation({
  id: "ledger_office_rule.adopt",
  title: {
    en: "Adopt the office rule of the receipt photos",
    ja: "スキャナ保存の事務処理規程を定める",
  },
  description:
    "Adopt the office rule of the receipt photos (スキャナ保存の事務処理規程), as on the Documents sheet of the Books page. Without the rule, a receipt photo stays the original only when a member adds it within about 7 business days after its date; with the rule, each receipt from the rule's first day has the business cycle (about 2 months) and then about 7 business days. A photo out of its period is a copy, and the shop keeps the paper. " +
    "The rule names the business, the manager who checks each photo (管理責任者) and the person who takes the photos (作業担当者); in a shop of one person, both are the owner. Ask the person for names that you do not know. ledger_read view overview gives officeRule: null, or the first day of the rule. A second rule is a new version with other names; its first day stays.",
  input: ruleInput,
  outcome: ruleOutcome,
  check: (input) =>
    parseBooksOfficeRuleRequest(input).ok ? null : "books_request_invalid",
  refusals: BOOKS_REFUSALS,
  subject: (_input, outcome) => ({
    type: "books_office_rule",
    id: outcome?.documentId ?? null,
  }),
  authority: SETTINGS_AUTHORITY,
  // The names are text of a person in a document of the books.
  content: {
    scope: "books:settings",
    reaches: "organisation",
    readers: "every_member",
  },
  // Each version of the rule is a document that the books keep.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { business, manager, operator },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    return {
      kind: "card",
      facts: [
        fact(
          { en: "Office rule", ja: "事務処理規程" },
          books.officeRule === null
            ? { en: "The first version", ja: "最初の版" }
            : { en: "A new version", ja: "新しい版" },
        ),
        writtenFact({ en: "Business", ja: "事業者" }, business),
        writtenFact({ en: "Manager", ja: "管理責任者" }, manager),
        writtenFact({ en: "Takes the photos", ja: "作業担当者" }, operator),
      ],
    };
  },
  say: {
    en: ({ changed, fromDate }) =>
      changed
        ? `The office rule is in the books. Its first day is ${fromDate}.`
        : "The books had this office rule already.",
    ja: ({ changed, fromDate }) =>
      changed
        ? `事務処理規程を帳簿に保存しました。適用開始日は${fromDate}です。`
        : "この事務処理規程は、すでに帳簿にあります。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof ruleOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const adopted = await adoptOfficeRule(booksScope(context), {
      userId: context.actor.member.userId,
      request: input,
      confirmedAt: context.now,
    });
    if (!adopted.ok) return afterChange(adopted.error);
    const rule = adopted.value.officeRule;
    // The engine keeps the document that it just took.
    if (rule === null) throw new Error("The books kept no office rule");
    const before = books.officeRule?.documentId ?? null;
    return {
      kind: "done",
      outcome: {
        fromDate: rule.fromDate,
        documentId: rule.documentId,
        changed: rule.documentId !== before,
        replacedDocumentId: rule.documentId === before ? null : before,
      },
    };
  },
});
