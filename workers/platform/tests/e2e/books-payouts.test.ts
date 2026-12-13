// Plan 110 phase 3, slice 2: the payouts of Square in the books. A café
// connects Square in Commerce, pairs its Terminal and sells a cookie by
// card. The barista's colleague closes the day on the Close the day sheet,
// and the books post the day with the card sale in 売掛金 of Square. Square
// then pays the café: one payout of the day's charge less Square's fee, and
// one that takes a Square Capital payment, an entry type that the books do
// not know. An operator cannot post the payouts. An admin posts the month:
// the first payout is one entry of 普通預金 (the net), 支払手数料 of Square
// at `purchase_non_taxable` (the fee) and 売掛金 of Square (the charge), so
// 売掛金 of Square is back to 0 and the day's line is cleared (no open item);
// the second waits with `payout_type`. A
// second post writes nothing and reads no entry of Square again. The owner
// confirms the row with 借入金, and the next post finds both in the books.
// Then Square takes a fee in a payout of its own: the owner asks the chat
// agent, the card posts nothing until a person confirms it, an operator
// cannot confirm it, and the owner's confirmation posts the fee. The model
// answers from a script and only chooses the tool call; product code reads
// the payouts and posts them. Square is a fake that only answers. The
// artifact is `output/plan-110/payouts.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  booksReason,
  parseBooksPayoutsResult,
  type BooksMonthView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  CommerceAdminClient,
  CommerceShopDayCloseV1,
} from "@kiji-kinetics/commerce-client";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";
import { parseShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import { books, month, setUpBooks, view } from "./books-support";
import { required } from "./cafe-order-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
  drainCommerceFeed,
} from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { chatFixture, joinMember, type Member } from "./memory-support";
import { network } from "./network";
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

/** Square's fee on a card payment in Japan: 3.25%, rounded. */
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
      // 1. A café with Square, its Terminal, its books and its hours.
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
      // The chat fixture activates the café, and only an active café's
      // counter takes a Terminal.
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
      await setUpBooks(shop);

      // 2. A barista sells a cookie; the Terminal takes the card.
      const { quote } = await sellCookieOnTerminal(
        organisationId,
        client.session,
      );
      const charged = Number(record(quote.amount).amountMinor);
      expect(charged).toBeGreaterThan(0);

      // 3. The day closes on the Close the day sheet, and the books post it
      //    with the card sale in 売掛金 of Square.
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

      // 4. Square pays the café: the day's charge less its fee, and a
      //    Square Capital payment that it takes from the balance.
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

      // 5. An operator cannot post the payouts; nothing is read.
      const byOperator = await books(shop, operator, "POST", "/payouts", {
        month: businessMonth,
      });
      expect(byOperator.status).not.toBe(200);
      expect(square.payoutEntryReads).toBe(0);

      // 6. An admin posts the payouts of the month.
      const first = await postPayouts(shop, admin, businessMonth);
      expect(first).toEqual({
        month: businessMonth,
        posted: 1,
        waiting: 1,
        inBooks: 0,
        unread: 0,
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
          sub: null,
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
      // The day's charge is cleared: 売掛金 of Square is back to 0.
      const afterFirst = await month(shop, owner, businessMonth);
      expect(subBalance(afterFirst, "accounts_receivable", "square")).toBe(0);
      // The payout's 売掛金 line clears the day's sale line (the open items):
      // no line of 売掛金 of Square is open after it.
      const openItems = await send(
        `${controlBase(organisationId)}/books/open-items?accountCode=accounts_receivable&subAccountCode=square`,
        owner.session,
        "GET",
      );
      expect(openItems.status, JSON.stringify(openItems.body)).toBe(200);
      expect(openItems.body).toMatchObject({ items: [] });
      // The fee sub-account carries the category of Square's fees.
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

      // 7. The Square Capital payment waits with its check.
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
          side: line.side,
          amount: line.amount,
        })),
      ).toEqual([
        { account: "ordinary_deposits", side: "credit", amount: 500 },
        { account: null, side: "debit", amount: 500 },
      ]);

      // 8. A second post writes nothing and reads no entry of Square again.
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

      // 9. The owner books the Square Capital payment as a repayment of the
      //    loan and confirms; the next post finds both in the books.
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
            { accountCode: "ordinary_deposits", side: "credit", amount: 500 },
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

      // 10. Square takes a fee in a payout of its own. The owner asks the
      //     agent: the card posts nothing until a person confirms it, and
      //     an operator cannot confirm it.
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
        "configuration_drafted",
      );
      const card = await onlyDraft(fixture, owner, chat);
      expect(card).toMatchObject({
        state: "pending",
        actionLabel: "Post the payouts",
        staffMayConfirm: false,
        summary: `Post the payouts that Square sent to the bank in ${businessMonth} to the books.`,
      });
      const feeSource = "square:po_cafe_fee";
      const feeEntries = async () =>
        (await month(shop, owner, businessMonth)).entries.filter(
          (each) =>
            each.source.kind === "payout" && each.source.id === feeSource,
        );
      expect(await feeEntries()).toHaveLength(0);
      const cardByOperator = await draftAction(
        fixture,
        operator,
        chat,
        card,
        "confirm",
      );
      expect(cardByOperator.status).not.toBe(200);
      expect(await feeEntries()).toHaveLength(0);
      const cardConfirmed = await draftAction(
        fixture,
        owner,
        chat,
        card,
        "confirm",
      );
      expect(cardConfirmed.status, await cardConfirmed.clone().text()).toBe(
        200,
      );
      expect(await cardConfirmed.json()).toMatchObject({
        draft: { state: "settled", receiptCode: "accepted" },
      });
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
          sub: null,
          side: "credit",
          amount: 200,
        },
        { account: "fees", sub: "square", side: "debit", amount: 200 },
      ]);

      await writeArtifact("plan-110/payouts.json", {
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
          card: { actionLabel: card.actionLabel, summary: card.summary },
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

/**
 * A person closes the shop's day on the Close the day sheet: the drawer
 * started empty and stays empty.
 */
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
    `${base}/bakes/shop-day/close`,
    person.session,
    "POST",
    {
      countedCashMinor: open.expectedBeforePaidOutMinor,
      cashPaidOutMinor: 0,
      nextFloatMinor: open.expectedBeforePaidOutMinor,
      openingFloatMinor: 0,
      expectedBeforePaidOutMinor: open.expectedBeforePaidOutMinor,
    },
    `close_${merchantId}`,
  );
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  const day = parseShopDayView(closed.body);
  if (day.state !== "closed") throw new Error(`The day is ${day.state}`);
  return day.close as CommerceShopDayCloseV1;
}

/** The payouts of a month as an admin posts them on the Books page. */
async function postPayouts(
  shop: Parameters<typeof books>[0],
  person: Member,
  value: string,
) {
  const posted = await books(shop, person, "POST", "/payouts", {
    month: value,
  });
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  const parsed = parseBooksPayoutsResult(posted.body);
  if (!parsed.ok) throw new Error("The payouts answer is not valid.");
  return parsed.value;
}

/** The one live entry of a source, once it is in the books. */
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

/** The debits less the credits of one sub-account in the month's entries. */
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
