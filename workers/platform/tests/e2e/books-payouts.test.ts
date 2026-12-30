import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { postMonthPayouts } from "@kiji-kinetics/area-books/server/payouts";
import {
  parseBooksMonthCloseResult,
  parseBooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import { parseBooksStatementAccounts } from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  booksReason,
  type BooksMonthView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  CommerceAdminClient,
  CommerceShopDayCloseV1,
} from "@kiji-kinetics/commerce-client";
import {
  ledgerPreviousMonth,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { parseShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import {
  books,
  booksDate,
  ledgerFailing,
  ledgerHolding,
  month,
  postPayouts,
  setUpBooks,
  uploadStatement,
  utf8Csv,
  view,
} from "./books-support";
import { required } from "./cafe-order-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  waitingOperations,
} from "./operation-support";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
  drainCommerceFeed,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { chatFixture, joinMember, type Member } from "./memory-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import {
  FakeSquare,
  SQUARE,
  connectSquare,
  openCafeCounter,
  pairTerminal,
  receiveCookies,
  record,
  refreshResources,
  sellCookieOnTerminal,
  squareAccount,
  useSquareProduction,
} from "./square-cafe-support";

const OPEN = { closed: false, opensAtMinute: 0, closesAtMinute: 1440 };
const HOURS = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
  specialDays: [],
};

const feeOf = (amount: number) => Math.round(amount * 0.0325);

it(
  "posts each Square payout of a month as one entry that clears 売掛金 of Square, waits for an entry type that the books do not know, writes nothing on a second post, and posts on the agent's card that only an admin or the owner confirms",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const square = new FakeSquare();
    network.use(
      http.all(`${SQUARE}/*`, ({ request }) => square.answer(request)),
    );
    const sandboxApplication = useSquareProduction();
    try {
      const client = await commerceClient(
        `payouts-cafe-${crypto.randomUUID()}`,
      );
      const organisationId = await commerceWorkspace(
        client,
        "Payouts café",
        "production",
      );
      await ensureCreatedOrganisationActor({
        env,
        organisationId,
        now: Date.now(),
      });
      const merchantId = `merchant_payouts_${crypto.randomUUID().replaceAll("-", "")}`;
      await connectCommerceFixture(
        organisationId,
        client.identity.userId,
        merchantId,
        { environment: "production" },
      );
      await openCafeCounter(organisationId, merchantId, client);
      await connectSquare(organisationId, client.session);
      const account = await squareAccount(organisationId);
      await refreshResources(organisationId, client.session, account);
      const fixture = await chatFixture(organisationId, client);
      const owner = fixture.author;
      const admin = fixture.reviewer;
      const operator = await joinMember(
        organisationId,
        "payouts-barista",
        "operator",
      );
      await pairTerminal(organisationId, client.session, square, account);
      await receiveCookies(organisationId, merchantId, client.session);
      await required(
        operatorClient().setShopHours(merchantId, { hours: HOURS }),
      );
      const shop = { organisationId, owner };
      const today = booksDate();
      const lastMonth = ledgerPreviousMonth(today.slice(0, 7));
      const last = (day: number) =>
        `${lastMonth}-${String(day).padStart(2, "0")}`;
      await setUpBooks(shop, lastMonth);

      for (const name of ["みずほ銀行 普通", "りそな銀行 普通"]) {
        const named = await books(shop, admin, "POST", "/statement-accounts", {
          kind: "bank",
          name,
        });
        expect(named.status, JSON.stringify(named.body)).toBe(200);
      }
      const chosen = await books(shop, admin, "POST", "/payout-banks/square", {
        subAccountCode: "bank-2",
      });
      expect(chosen.status, JSON.stringify(chosen.body)).toBe(200);
      const banks = parseBooksStatementAccounts(chosen.body);
      if (!banks.ok) throw new Error(JSON.stringify(chosen.body));
      expect(banks.value.payoutBanks).toEqual([
        { provider: "square", subAccountCode: "bank-2" },
      ]);
      const rent = {
        kind: "rent",
        memo: "Rent of the shop",
        counterparty: "Kiyosumi Building",
        amount: 110_000,
        dayOfMonth: 25,
        firstMonth: lastMonth,
      };
      const noBank = await books(shop, admin, "POST", "/fixed-entries", rent);
      expect(noBank.status).toBe(422);
      expect(noBank.body).toMatchObject({ error: "books_bank_needed" });
      const rentAdded = await books(
        shop,
        admin,
        "POST",
        "/fixed-entries",
        { ...rent, bankSubAccountCode: "bank-1" },
        "payouts-journey-rent",
      );
      expect(rentAdded.status, JSON.stringify(rentAdded.body)).toBe(200);
      expect(rentAdded.body).toMatchObject({
        credit: { accountCode: "ordinary_deposits", subAccountCode: "bank-1" },
      });
      const toFirstBank = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate: last(1),
          memo: "To the first bank account",
          lines: [
            {
              accountCode: "ordinary_deposits",
              subAccountCode: "bank-1",
              side: "debit",
              amount: 300_000,
            },
            {
              accountCode: "ordinary_deposits",
              side: "credit",
              amount: 300_000,
            },
          ],
        },
        "payouts-journey-transfer",
      );
      expect(toFirstBank.status, JSON.stringify(toFirstBank.body)).toBe(200);
      square.pay({
        id: "po_last_month",
        status: "PAID",
        arrivalDate: last(20),
        createdAt: `${last(19)}T00:00:00.000Z`,
        entries: [{ type: "CHARGE", gross: 3_000, fee: 98 }],
      });

      const { quote } = await sellCookieOnTerminal(
        organisationId,
        client.session,
      );
      const charged = Number(record(quote.amount).amountMinor);
      expect(charged).toBeGreaterThan(0);

      const close = await closeTheDay(organisationId, operator, merchantId);
      expect(close.summary.tenders).toEqual([
        expect.objectContaining({
          tender: "provider",
          amount: { amountMinor: charged, currency: "JPY" },
        }),
      ]);
      await drainCommerceFeed(organisationId);
      const businessMonth = close.businessDate.slice(0, 7);
      const day = await sourceEntry(
        shop,
        owner,
        businessMonth,
        "pantry.day_close",
        close.closeId,
      );
      expect(lineSum(day, "accounts_receivable", "square", "debit")).toBe(
        charged,
      );

      const fee = feeOf(charged);
      square.pay({
        id: "po_cafe_day",
        status: "PAID",
        arrivalDate: close.businessDate,
        entries: [{ type: "CHARGE", gross: charged, fee }],
      });
      square.pay({
        id: "po_cafe_capital",
        status: "PAID",
        arrivalDate: close.businessDate,
        entries: [{ type: "SQUARE_CAPITAL_PAYMENT", gross: -500, fee: 0 }],
      });

      const byOperator = await books(shop, operator, "POST", "/payouts", {
        month: businessMonth,
      });
      expect(byOperator.status).not.toBe(200);
      expect(square.payoutEntryReads).toBe(0);

      const direct = {
        db: organisationDatabase(organisationId),
        organisationId,
      };
      const failed = await postMonthPayouts(
        { ...direct, env: ledgerFailing("/clearings", "POST") },
        { userId: admin.userId, month: businessMonth },
      );
      expect(failed.ok).toBe(false);
      const held = ledgerHolding("/clearings", "POST");
      const byOwner = postMonthPayouts(
        { ...direct, env: held.env },
        { userId: owner.userId, month: businessMonth },
      );
      await Promise.race([
        held.reached,
        byOwner.then((result) => {
          throw new Error(`The owner's post ended: ${JSON.stringify(result)}`);
        }),
      ]);
      const first = await postPayouts(shop, admin, businessMonth);
      expect(first).toEqual({
        month: businessMonth,
        posted: 0,
        waiting: 1,
        inBooks: 1,
        unread: 0,
      });
      held.release();
      const ownerPost = await byOwner;
      expect(ownerPost).toEqual({
        ok: true,
        value: {
          month: businessMonth,
          posted: 0,
          waiting: 1,
          inBooks: 1,
          unread: 0,
        },
      });
      const payout = await sourceEntry(
        shop,
        owner,
        businessMonth,
        "payout",
        "square:po_cafe_day",
      );
      expect(payout.bookDate).toBe(close.businessDate);
      expect(payout.actor).toEqual({ kind: "person", id: admin.userId });
      expect(
        payout.lines.map((line) => ({
          account: line.accountCode,
          sub: line.subAccountCode,
          side: line.side,
          amount: line.amount,
          taxCategory: line.taxCategory,
          taxAmount: line.taxAmount,
        })),
      ).toEqual([
        {
          account: "ordinary_deposits",
          sub: "bank-2",
          side: "debit",
          amount: charged - fee,
          taxCategory: "outside_scope",
          taxAmount: 0,
        },
        {
          account: "fees",
          sub: "square",
          side: "debit",
          amount: fee,
          taxCategory: "purchase_non_taxable",
          taxAmount: 0,
        },
        {
          account: "accounts_receivable",
          sub: "square",
          side: "credit",
          amount: charged,
          taxCategory: "outside_scope",
          taxAmount: 0,
        },
      ]);
      const afterFirst = await month(shop, owner, businessMonth);
      expect(subBalance(afterFirst, "accounts_receivable", "square")).toBe(0);
      const openItems = await send(
        `${controlBase(organisationId)}/books/open-items?accountCode=accounts_receivable&subAccountCode=square`,
        owner.session,
        "GET",
      );
      expect(openItems.status, JSON.stringify(openItems.body)).toBe(200);
      expect(openItems.body).toMatchObject({ items: [] });
      const chart = await view(shop, owner);
      if (chart.state !== "set_up") throw new Error("The books are not set up");
      expect(
        chart.accounts
          .find((each) => each.code === "fees")
          ?.subAccounts.find((each) => each.code === "square"),
      ).toMatchObject({
        role: "payment_provider",
        defaultTaxCategory: "purchase_non_taxable",
      });

      const waiting = afterFirst.drafts.find(
        (each) =>
          each.source.kind === "payout" &&
          each.source.id === "square:po_cafe_capital",
      );
      if (waiting === undefined) throw new Error("No row for the payout");
      expect(waiting.reason).toBe(booksReason("payout", ["payout_type"]));
      expect(
        waiting.lines.map((line) => ({
          account: line.accountCode,
          sub: line.subAccountCode,
          side: line.side,
          amount: line.amount,
        })),
      ).toEqual([
        {
          account: "ordinary_deposits",
          sub: "bank-2",
          side: "credit",
          amount: 500,
        },
        { account: null, sub: null, side: "debit", amount: 500 },
      ]);

      const entryReads = square.payoutEntryReads;
      const second = await postPayouts(shop, admin, businessMonth);
      expect(second).toEqual({
        month: businessMonth,
        posted: 0,
        waiting: 1,
        inBooks: 1,
        unread: 0,
      });
      const afterSecond = await month(shop, owner, businessMonth);
      expect(square.payoutEntryReads).toBe(entryReads);
      expect(afterSecond.entries).toEqual(afterFirst.entries);
      expect(afterSecond.drafts).toEqual(afterFirst.drafts);

      const confirmed = await books(
        shop,
        owner,
        "POST",
        `/drafts/${waiting.draftId}/confirm`,
        {
          version: waiting.version,
          bookDate: waiting.bookDate,
          memo: waiting.memo,
          lines: [
            { accountCode: "loans_payable", side: "debit", amount: 500 },
            {
              accountCode: "ordinary_deposits",
              subAccountCode: "bank-2",
              side: "credit",
              amount: 500,
            },
          ],
        },
      );
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      const third = await postPayouts(shop, admin, businessMonth);
      expect(third).toEqual({
        month: businessMonth,
        posted: 0,
        waiting: 0,
        inBooks: 2,
        unread: 0,
      });

      square.pay({
        id: "po_cafe_fee",
        status: "PAID",
        arrivalDate: close.businessDate,
        entries: [{ type: "FEE", gross: -200, fee: 0 }],
      });
      const journey = installScriptedModel({
        POSTPAYOUTS: {
          tool: "books_payouts_post",
          args: { month: businessMonth },
          ask: ["books.payouts.post"],
        },
      });
      const chat = await scriptedChat(fixture, owner, "POSTPAYOUTS");
      expect(lastScriptedOutput(journey, "POSTPAYOUTS")).toContain(
        "operation_staged",
      );
      const [card, ...otherCards] = await waitingOperations(fixture, owner);
      if (card === undefined) throw new Error("No card waits for the owner");
      expect(otherCards).toEqual([]);
      expect(card).toMatchObject({
        operation: "books_payouts.post",
        level: 2,
        title: { en: "Post the payouts of a month", ja: "月の入金を記帳" },
        facts: [{ label: { en: "Month" }, after: businessMonth }],
      });
      const feeSource = "square:po_cafe_fee";
      const feeEntries = async () =>
        (await month(shop, owner, businessMonth)).entries.filter(
          (each) =>
            each.source.kind === "payout" && each.source.id === feeSource,
        );
      expect(await feeEntries()).toHaveLength(0);
      const cardByOperator = await decideOperation(
        fixture,
        operator,
        card,
        "allow",
      );
      expect(cardByOperator.status).toBe(404);
      expect(await feeEntries()).toHaveLength(0);
      const cardConfirmed = await decideOperation(
        fixture,
        owner,
        card,
        "allow",
      );
      expect(cardConfirmed.status, JSON.stringify(cardConfirmed.body)).toBe(
        200,
      );
      expect(cardConfirmed.body).toMatchObject({
        outcome: { month: businessMonth, posted: 1, waiting: 0, unread: 0 },
      });
      await agentKnowsTheEnd(owner, chat);
      const [feePayout] = await feeEntries();
      expect(feePayout?.actor).toEqual({ kind: "person", id: owner.userId });
      expect(
        feePayout?.lines.map((line) => ({
          account: line.accountCode,
          sub: line.subAccountCode,
          side: line.side,
          amount: line.amount,
        })),
      ).toEqual([
        {
          account: "ordinary_deposits",
          sub: "bank-2",
          side: "credit",
          amount: 200,
        },
        { account: "fees", sub: "square", side: "debit", amount: 200 },
      ]);

      const bankHeader = ["日付", "摘要", "お引出し", "お預入れ", "残高"];
      const slashed = (day: number) => last(day).replaceAll("-", "/");
      const firstBank = await uploadStatement(
        shop,
        admin,
        `/statements/bank-1/${lastMonth}`,
        utf8Csv([
          bankHeader,
          [slashed(1), "振替", "", "300,000", "300,000"],
          [slashed(25), "振込 キヨスミビル", "110,000", "", "190,000"],
        ]),
      );
      expect(firstBank).toMatchObject({ outcome: "read", matched: 1 });
      const secondBank = await uploadStatement(
        shop,
        admin,
        `/statements/bank-2/${lastMonth}`,
        utf8Csv([
          bankHeader,
          [slashed(20), "振込 スクエア", "", "2,902", "2,902"],
        ]),
      );
      expect(secondBank).toMatchObject({ outcome: "read", matched: 1 });
      const checks = await books(
        shop,
        admin,
        "GET",
        `/months/${lastMonth}/close`,
      );
      expect(checks.status, JSON.stringify(checks.body)).toBe(200);
      const closeView = parseBooksMonthCloseView(checks.body);
      if (!closeView.ok) throw new Error(JSON.stringify(checks.body));
      const bankChecks = closeView.value.checks
        .filter((each) => each.code === "bank")
        .map((each) => [
          each.account?.subAccountCode,
          each.state,
          each.books,
          each.expected,
        ]);
      expect(bankChecks).toEqual([
        ["bank-1", "ok", 190_000, 190_000],
        ["bank-2", "ok", 2_902, 2_902],
      ]);
      expect(
        closeView.value.checks.filter((each) => each.code === "sub_accounts"),
      ).toMatchObject([
        { state: "todo", accountCode: "ordinary_deposits", books: 700_000 },
      ]);
      const closed = await books(
        shop,
        admin,
        "POST",
        `/months/${lastMonth}/close`,
        { safeCount: 0, postSafeDifference: false },
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const closeResult = parseBooksMonthCloseResult(closed.body);
      if (!closeResult.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        closeResult.value.outcome,
        JSON.stringify(closeResult.value.close.checks),
      ).toBe("closed");

      await writeArtifact("plan-110/payouts.json", {
        twoBanks: {
          payoutBanks: banks.value.payoutBanks,
          noBank: noBank.body,
          lastMonth,
          bankChecks,
          outcome: closeResult.value.outcome,
        },
        heal: { failedFirst: failed.ok, admin: first, owner: ownerPost },
        journey: "books-payouts",
        day: {
          businessDate: close.businessDate,
          tenders: close.summary.tenders,
          receivableSquare: lineSum(
            day,
            "accounts_receivable",
            "square",
            "debit",
          ),
        },
        payouts: square.payouts.map((each) => ({
          id: each.id,
          status: each.status,
          entries: each.entries,
        })),
        byOperator: byOperator.status,
        posts: { first, second, third },
        entry: entryText(payout),
        openReceivableSquareAfterPayout: openItems.body,
        receivableSquareAfterPayout: subBalance(
          afterFirst,
          "accounts_receivable",
          "square",
        ),
        waiting: {
          reason: waiting.reason,
          lines: waiting.lines.map((line) => ({
            account: line.accountCode,
            side: line.side,
            amount: line.amount,
            memo: line.memo,
          })),
          confirmedWith: "loans_payable",
        },
        secondPost: {
          entryReadsOfSquare: square.payoutEntryReads - entryReads,
          entriesChanged: false,
        },
        agent: {
          card: { title: card.title, facts: card.facts },
          operatorConfirm: cardByOperator.status,
          posted: feePayout === undefined ? null : entryText(feePayout),
        },
      });
    } finally {
      sandboxApplication();
    }
  },
);

function operatorClient(): CommerceAdminClient {
  const client = createCommerceClient(env, undefined, { kind: "operator" });
  if (client === null) throw new Error("No Commerce client");
  return client;
}

async function closeTheDay(
  organisationId: string,
  person: Member,
  merchantId: string,
): Promise<CommerceShopDayCloseV1> {
  const base = controlBase(organisationId);
  const read = await send(`${base}/bakes/shop-day`, person.session, "GET");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const open = parseShopDayView(read.body);
  if (open.state !== "open") throw new Error(`The day is ${open.state}`);
  const closed = await send(
    `${base}/operations/shop_day.close`,
    person.session,
    "POST",
    {
      input: {
        businessDate: open.summary.businessDate,
        countedCashMinor: open.expectedBeforePaidOutMinor,
        cashPaidOutMinor: 0,
        nextFloatMinor: open.expectedBeforePaidOutMinor,
        openingFloatMinor: 0,
        expectedBeforePaidOutMinor: open.expectedBeforePaidOutMinor,
      },
    },
    `close_${merchantId}`,
  );
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  const after = await send(`${base}/bakes/shop-day`, person.session, "GET");
  const day = parseShopDayView(after.body);
  if (day.state !== "closed") throw new Error(`The day is ${day.state}`);
  return day.close as CommerceShopDayCloseV1;
}

async function sourceEntry(
  shop: Parameters<typeof month>[0],
  person: Member,
  value: string,
  kind: string,
  id: string,
): Promise<LedgerEntry> {
  let found: LedgerEntry | undefined;
  await expect
    .poll(
      async () => {
        const entries = (await month(shop, person, value)).entries.filter(
          (each) => each.source.kind === kind && each.source.id === id,
        );
        found = entries[0];
        return entries.length;
      },
      { timeout: 30_000, interval: 500 },
    )
    .toBe(1);
  return found!;
}

function lineSum(
  entry: LedgerEntry,
  accountCode: string,
  subAccountCode: string,
  side: "debit" | "credit",
): number {
  return entry.lines
    .filter(
      (line) =>
        line.accountCode === accountCode &&
        line.subAccountCode === subAccountCode &&
        line.side === side,
    )
    .reduce((sum, line) => sum + line.amount, 0);
}

function subBalance(
  view: BooksMonthView,
  accountCode: string,
  subAccountCode: string,
): number {
  return view.entries.reduce(
    (total, entry) =>
      total +
      lineSum(entry, accountCode, subAccountCode, "debit") -
      lineSum(entry, accountCode, subAccountCode, "credit"),
    0,
  );
}

function entryText(entry: LedgerEntry) {
  return {
    source: entry.source,
    bookDate: entry.bookDate,
    lines: entry.lines.map((line) => ({
      account: line.accountCode,
      sub: line.subAccountCode,
      side: line.side,
      amount: line.amount,
      taxCategory: line.taxCategory,
      taxAmount: line.taxAmount,
    })),
  };
}
