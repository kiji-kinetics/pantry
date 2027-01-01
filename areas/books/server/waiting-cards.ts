import type { Env } from "@kiji-kinetics/kernel/env";
import type { LedgerDraft } from "@kiji-kinetics/ledger-contracts";
import { moneyText } from "@kiji-kinetics/operations/card-text";
import {
  allCards,
  cardFact,
  NO_CARDS,
  SAID_NO,
  type WaitingCard,
  type WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  readUnlinkedSender,
  type BooksDraftConfirmRequest,
} from "../contract/ui/books-view";
import { readBooksView } from "./books";
import { ledgerLines } from "./operations/parts";
import { booksScopeOf } from "./reads/scope";
import { listWaitingDrafts } from "./receipts";

export const booksCards: readonly WaitingCardSource<Env>[] = [
  {
    kind: "books_draft",
    read: async (context) => {
      if (!roleReaches(context.member.role, "admin")) return NO_CARDS;
      const scope = booksScopeOf(context);
      const drafts = await listWaitingDrafts(scope);
      if (!drafts.ok)
        return {
          cards: [],
          more: drafts.error.code !== "books_not_set_up",
        };
      if (drafts.value.length === 0) return NO_CARDS;
      const view = await readBooksView(scope);
      if (!view.ok || view.value.state === "not_set_up")
        return { cards: [], more: true };
      const { accounts, books } = view.value;
      return allCards(
        drafts.value.map((draft) =>
          draftCard(draft, {
            currency: books.currency,
            nameOf: (code) => {
              const account = accounts.find((each) => each.code === code);
              return account === undefined
                ? { en: code, ja: code }
                : { en: account.nameEn, ja: account.nameJa };
            },
          }),
        ),
      );
    },
  },
];

function draftCard(
  draft: LedgerDraft,
  {
    currency,
    nameOf,
  }: Readonly<{
    currency: string;
    nameOf: (code: string) => Readonly<{ en: string; ja: string }>;
  }>,
): WaitingCard {
  const path = `books/drafts/${encodeURIComponent(draft.draftId)}`;
  const request = completeEntry(draft);
  return {
    id: draft.draftId,
    version: draft.version,
    title: { en: "Post an entry in the books", ja: "帳簿に仕訳を記帳" },
    facts: [
      ...cardFact(
        { en: "From or to", ja: "取引先" },
        draft.counterparty,
        "written",
      ),
      ...cardFact({ en: "Date", ja: "日付" }, draft.bookDate),
      ...draft.lines.flatMap(({ accountCode, side, amount }) =>
        side !== "debit" || accountCode === null || amount === null
          ? []
          : cardFact(nameOf(accountCode), moneyText(amount, currency)),
      ),
    ],
    level: 2,
    heardBy: "person",
    allow:
      request === null
        ? null
        : {
            path: `${path}/confirm`,
            body: request,
            done: { en: "The entry is posted.", ja: "仕訳を記帳しました。" },
          },
    refuse: {
      path: `${path}/dismiss`,
      body: { version: draft.version, reason: SAID_NO },
    },
  };
}

function completeEntry(draft: LedgerDraft): BooksDraftConfirmRequest | null {
  if (readUnlinkedSender(draft.reason) !== null) return null;
  const memo = (draft.memo === "" ? draft.counterparty : draft.memo).trim();
  const lines = ledgerLines(
    draft.lines.flatMap(({ memo: _, accountCode, amount, ...line }) =>
      accountCode === null || amount === null
        ? []
        : [{ ...line, accountCode, amount }],
    ),
  );
  const total = (side: "debit" | "credit") =>
    lines
      .filter((line) => line.side === side)
      .reduce((sum, { amount }) => sum + amount, 0);
  return memo === "" ||
    lines.length < 2 ||
    lines.length !== draft.lines.length ||
    total("debit") !== total("credit")
    ? null
    : {
        version: draft.version,
        bookDate: draft.bookDate,
        memo,
        registrationNumber: draft.registrationNumber,
        lines,
      };
}
