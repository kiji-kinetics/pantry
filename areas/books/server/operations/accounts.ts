import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import {
  BOOKS_PAYOUT_PROVIDERS,
  type BooksStatementAccounts,
} from "@kiji-kinetics/area-books-contract/ui/statements";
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
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  addStatementAccount,
  listStatementAccounts,
  setCardHolder,
  setPayoutBank,
} from "../statements";
import {
  BOOKS_REFUSALS,
  BOOKS_ROLES,
  BOOK_CODE,
  afterChange,
  beforeChange,
  booksScope,
  fact,
  writtenChange,
  writtenFact,
  type BooksRefused,
  type BooksStep,
} from "./parts";

/**
 * The bank accounts and the cards of the shop (Plan 110 phase 7, BKS-01), as
 * operations (FND-12): a new account with statements, the holder of a card,
 * and the bank account that a provider's payouts reach. An account is a name
 * of the shop's own: the books keep no account number.
 */

type Step = OperationCardContext<Env>;

const AUTHORITY = {
  capability: CAPABILITY_KEYS.booksSettingsChange,
  ...BOOKS_ROLES,
} as const;

/** Codes and ids: the input holds no text. */
const SETTINGS_FACTS = {
  scope: "books:settings",
  reaches: "organisation",
  readers: "asker",
} as const;

const USER_ID = Type.String({ pattern: "^[A-Za-z0-9_.:-]{1,128}$" });

const TEXT = {
  kind: { en: "Kind", ja: "種類" },
  bank: { en: "A bank account", ja: "銀行口座" },
  card: { en: "A card", ja: "クレジットカード" },
  name: { en: "Name", ja: "名前" },
  closingDay: { en: "Its statement closes on day", ja: "締め日" },
  holder: { en: "Holder", ja: "保有者" },
  nobody: { en: "Nobody", ja: "なし" },
  provider: { en: "Provider", ja: "決済サービス" },
  payoutBank: { en: "Its payouts reach", ja: "入金先の口座" },
  noBank: { en: "No account chosen", ja: "口座の指定なし" },
} as const satisfies Readonly<Record<string, Words>>;

/**
 * The accounts with statements of today, or the refusal of today. Null: the
 * books gave no answer.
 */
async function accountsOf(
  step: BooksStep,
): Promise<BooksStatementAccounts | BooksRefused | null> {
  const listed = await listStatementAccounts(booksScope(step));
  if (listed.ok) return listed.value;
  const failed = beforeChange(listed.error);
  return failed.kind === "unavailable" ? null : failed;
}

/** The accounts for a card. An error: a card with no read shows nothing. */
async function cardAccounts(
  step: BooksStep,
): Promise<BooksStatementAccounts | BooksRefused> {
  const accounts = await accountsOf(step);
  if (accounts === null) throw new Error("The books gave no accounts");
  return accounts;
}

const addInput = Type.Object(
  {
    kind: oneOf(["bank", "card"]),
    name: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
    closingDay: orNull(Type.Integer({ minimum: 1, maximum: 31 })),
  },
  { additionalProperties: false },
);

const addOutcome = Type.Object(
  { subAccountCode: BOOK_CODE, kind: oneOf(["bank", "card"]) },
  { additionalProperties: false },
);

export const statementAccountAdd = defineOperation({
  id: "statement_account.add",
  title: {
    en: "Name a bank account or a card",
    ja: "銀行口座またはカードを登録",
  },
  description:
    "Name a bank account or a card of the shop in the books, as on the Close sheet of the Books page: the books then keep its statements and check it at the month close. Give kind bank or card, name (the name that the shop uses, such as the name of the bank; no account number) and closingDay: the day of the month that the statement of a card closes, and null for a bank account. The same name again changes nothing. ledger_read view statement_accounts lists the accounts. A statement file is uploaded on the Books page only.",
  input: addInput,
  outcome: addOutcome,
  check: ({ kind, name, closingDay }) =>
    (kind === "card") !== (closingDay !== null) || name.trim() === ""
      ? "books_request_invalid"
      : null,
  refusals: BOOKS_REFUSALS,
  subject: (_input, outcome) => ({
    type: "books_statement_account",
    id: outcome?.subAccountCode ?? null,
  }),
  authority: AUTHORITY,
  // The name of the account is text of a person in the chart of the books.
  content: { ...SETTINGS_FACTS, readers: "every_member" },
  // The account stays in the chart: no step removes it.
  level: 2,
  // The same name again answers the account that it named.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { kind, name, closingDay },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const accounts = await cardAccounts(context);
    if ("kind" in accounts) return accounts;
    return {
      kind: "card",
      facts: [
        fact(TEXT.kind, TEXT[kind]),
        writtenFact(TEXT.name, name.trim()),
        ...(closingDay === null
          ? []
          : [fact(TEXT.closingDay, String(closingDay))]),
      ],
    };
  },
  say: {
    en: ({ kind }) =>
      kind === "bank"
        ? "The bank account is in the books. Upload its statement on the Close sheet of the Books page."
        : "The card is in the books. Upload its statement on the Close sheet of the Books page.",
    ja: ({ kind }) =>
      kind === "bank"
        ? "銀行口座を登録しました。明細は「帳簿」の「締め」シートでアップロードしてください。"
        : "カードを登録しました。明細は「帳簿」の「締め」シートでアップロードしてください。",
  },
  run: async (
    context: OperationContext<Env>,
    { kind, name, closingDay },
  ): Promise<OperationRun<Static<typeof addOutcome>, BooksRefusalCode>> => {
    const before = await accountsOf(context);
    if (before === null) return { kind: "unavailable" };
    if ("kind" in before) return before;
    const added = await addStatementAccount(booksScope(context), {
      userId: context.actor.member.userId,
      request: {
        kind,
        name,
        ...(closingDay === null ? {} : { closingDay }),
      },
    });
    if (!added.ok) return afterChange(added.error);
    const account = added.value.accounts.find(
      (each) => each.kind === kind && each.nameJa === name.trim(),
    );
    // The books answer with the account that they just named.
    if (account === undefined) throw new Error("The books named no account");
    return {
      kind: "done",
      outcome: { subAccountCode: account.subAccountCode, kind },
    };
  },
});

const holderInput = Type.Object(
  { subAccountCode: BOOK_CODE, userId: orNull(USER_ID) },
  { additionalProperties: false },
);

const holderOutcome = Type.Object(
  {
    subAccountCode: BOOK_CODE,
    userId: orNull(USER_ID),
    previousUserId: orNull(USER_ID),
  },
  { additionalProperties: false },
);

/** The name of a member, which is text of a person. */
function holderName(accounts: BooksStatementAccounts, userId: string | null) {
  return userId === null
    ? TEXT.nobody
    : (accounts.members.find((member) => member.userId === userId)?.name ??
        userId);
}

export const cardHolderSet = defineOperation({
  id: "card_holder.set",
  title: { en: "Set the holder of a card", ja: "カードの保有者を設定" },
  description:
    "Set the member who holds a card of the shop, as on the Close sheet of the Books page: Sous Chef asks that member for the receipt of a card line that has no entry. Give subAccountCode (a card of ledger_read view statement_accounts, such as card-1) and userId: a member of the list members of that view (an operator, an admin or the owner), or null for no holder; the admins and the owner are then asked. The same holder again changes nothing.",
  input: holderInput,
  outcome: holderOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ subAccountCode }) => ({
    type: "books_statement_account",
    id: subAccountCode,
  }),
  authority: AUTHORITY,
  content: SETTINGS_FACTS,
  // The holder gets the questions of Sous Chef for the card: a message goes
  // to another person, so the person who asked decides.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "card_holder.set",
    input: ({ subAccountCode }, { previousUserId }) => ({
      subAccountCode,
      userId: previousUserId,
    }),
  },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { subAccountCode, userId },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const accounts = await cardAccounts(context);
    if ("kind" in accounts) return accounts;
    const account = accounts.accounts.find(
      (each) => each.subAccountCode === subAccountCode,
    );
    if (account === undefined) return refused("statement_account_unknown");
    if (account.kind !== "card") return refused("books_request_invalid");
    if (
      userId !== null &&
      !accounts.members.some((member) => member.userId === userId)
    )
      return refused("books_holder_unknown");
    return {
      kind: "card",
      facts: [
        writtenFact(TEXT.card, account.nameJa),
        writtenChange(
          TEXT.holder,
          holderName(accounts, account.holder?.userId ?? null),
          holderName(accounts, userId),
        ),
      ],
    };
  },
  say: {
    en: ({ userId }) =>
      userId === null
        ? "The card has no holder now. Sous Chef asks the admins and the owner for its receipts."
        : "The holder of the card is set. Sous Chef asks that member for the receipt of a card line with no entry.",
    ja: ({ userId }) =>
      userId === null
        ? "カードの保有者をなしにしました。領収書の確認は、管理者とオーナーに届きます。"
        : "カードの保有者を設定しました。記帳のないカード明細の領収書は、その人に確認します。",
  },
  run: async (
    context: OperationContext<Env>,
    { subAccountCode, userId },
  ): Promise<OperationRun<Static<typeof holderOutcome>, BooksRefusalCode>> => {
    const before = await accountsOf(context);
    if (before === null) return { kind: "unavailable" };
    if ("kind" in before) return before;
    const account = before.accounts.find(
      (each) => each.subAccountCode === subAccountCode,
    );
    if (account === undefined) return refused("statement_account_unknown");
    const set = await setCardHolder(booksScope(context), {
      userId: context.actor.member.userId,
      subAccountCode,
      request: { userId },
      now: context.now,
    });
    if (!set.ok) return afterChange(set.error);
    return {
      kind: "done",
      outcome: {
        subAccountCode,
        userId,
        previousUserId: account.holder?.userId ?? null,
      },
    };
  },
});

const PROVIDER = oneOf(BOOKS_PAYOUT_PROVIDERS);

const PROVIDER_WORDS: Readonly<
  Record<(typeof BOOKS_PAYOUT_PROVIDERS)[number], Words>
> = { square: { en: "Square", ja: "Square" } };

const bankInput = Type.Object(
  { provider: PROVIDER, subAccountCode: orNull(BOOK_CODE) },
  { additionalProperties: false },
);

const bankOutcome = Type.Object(
  {
    provider: PROVIDER,
    subAccountCode: orNull(BOOK_CODE),
    previousSubAccountCode: orNull(BOOK_CODE),
  },
  { additionalProperties: false },
);

export const payoutBankSet = defineOperation({
  id: "payout_bank.set",
  title: {
    en: "Set the bank account of a provider's payouts",
    ja: "入金先の銀行口座を設定",
  },
  description:
    "Set the bank account that the payouts of a payment provider reach, as on the Close sheet of the Books page: the post of the payouts then debits that account. Give provider (square) and subAccountCode: a bank account of ledger_read view statement_accounts, such as bank-2, or null for no choice. With no choice and one bank account, the payouts go to it; with two or more, each payout waits on the Books page for a person. The same account again changes nothing.",
  input: bankInput,
  outcome: bankOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ provider }) => ({ type: "books_payout_bank", id: provider }),
  authority: AUTHORITY,
  content: SETTINGS_FACTS,
  // The payouts that post later debit the account. The same step with the
  // account of before takes the choice back; the entries of between stay.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "payout_bank.set",
    input: ({ provider }, { previousSubAccountCode }) => ({
      provider,
      subAccountCode: previousSubAccountCode,
    }),
  },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { provider, subAccountCode },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const accounts = await cardAccounts(context);
    if ("kind" in accounts) return accounts;
    const bankOf = (code: string | null) =>
      code === null
        ? TEXT.noBank
        : (accounts.accounts.find(
            (each) => each.kind === "bank" && each.subAccountCode === code,
          )?.nameJa ?? null);
    const after = bankOf(subAccountCode);
    if (after === null) return refused("statement_account_unknown");
    const current =
      accounts.payoutBanks.find((each) => each.provider === provider)
        ?.subAccountCode ?? null;
    return {
      kind: "card",
      facts: [
        fact(TEXT.provider, PROVIDER_WORDS[provider]),
        writtenChange(TEXT.payoutBank, bankOf(current) ?? TEXT.noBank, after),
      ],
    };
  },
  say: {
    en: ({ subAccountCode }) =>
      subAccountCode === null
        ? "The provider has no chosen bank account now."
        : "The payouts of the provider now post to that bank account.",
    ja: ({ subAccountCode }) =>
      subAccountCode === null
        ? "入金先の口座の指定をなしにしました。"
        : "この決済サービスの入金は、その銀行口座に記帳されます。",
  },
  run: async (
    context: OperationContext<Env>,
    { provider, subAccountCode },
  ): Promise<OperationRun<Static<typeof bankOutcome>, BooksRefusalCode>> => {
    const before = await accountsOf(context);
    if (before === null) return { kind: "unavailable" };
    if ("kind" in before) return before;
    const set = await setPayoutBank(booksScope(context), {
      userId: context.actor.member.userId,
      provider,
      request: { subAccountCode },
      now: context.now,
    });
    if (!set.ok) return afterChange(set.error);
    return {
      kind: "done",
      outcome: {
        provider,
        subAccountCode,
        previousSubAccountCode:
          before.payoutBanks.find((each) => each.provider === provider)
            ?.subAccountCode ?? null,
      },
    };
  },
});
