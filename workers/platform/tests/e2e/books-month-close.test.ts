// Plan 110 phase 7, part 1: the month close. A café with Square, its hours
// and its books closes the month before last. Through product routes: the
// barista closes two days of that month on the Close the day sheet (the
// Commerce fixture pins the shop's clock to each evening, because a day
// closes only on its own day); the first day closes before the books exist,
// so its delivery posts nothing and the day has no entry; the second posts.
// Square pays a card charge in that month, the admin adds the rent as a
// fixed entry, butter has a standing price, so the stock has a value at the
// month end, and a receipt waits in the journal.
//
// The first close of the admin is refused: a row waits and the count of the
// safe is ¥300 short. It posts nothing, and the month stays open. The admin
// sets the row aside and counts ¥100 short; the second close posts the
// missing day, the payout, the rent, the stock and the difference of the
// safe, empties 現金過不足 into 雑収入, and closes the month with its proof. A
// repeat answers the closed month; a later entry of that month is refused;
// an operator is refused. The owner asks the agent to close the next month
// with a wrong count: `books_month_close` answers its failed checks and
// changes nothing. The model answers from a script and only chooses the tool
// call; Square is a fake that only answers. The artifact is
// `output/plan-110/month-close.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  parseBooksMonthCloseResult,
  parseBooksMonthCloseView,
  type BooksMonthCloseResult,
  type BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  ledgerLocalDate,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { parseShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import { previousMonth } from "./books-pack-support";
import { addReceipt, books, draftOf, month, photo, row } from "./books-support";
import { required } from "./cafe-order-support";
import { standingPrice } from "./costs-support";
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
  refreshResources,
  squareAccount,
  useSquareProduction,
} from "./square-cafe-support";

const OPEN = { closed: false, opensAtMinute: 0, closesAtMinute: 1440 };
const HOURS = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
  specialDays: [],
};

it(
  "closes a month only when its checks pass: a refused close posts nothing, the second posts the missing day, the payout, the rent, the stock and the safe, and closes the month with its proof",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const square = new FakeSquare();
    network.use(
      http.all(`${SQUARE}/*`, ({ request }) => square.answer(request)),
    );
    const sandboxApplication = useSquareProduction();
    try {
      const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
      // The month to close, and the next month, which has ended too.
      const next = previousMonth(today.slice(0, 7));
      const closing = previousMonth(next);

      // 1. A café with Square, its hours and its people.
      const client = await commerceClient(`close-cafe-${crypto.randomUUID()}`);
      const organisationId = await commerceWorkspace(
        client,
        "Month close café",
        "production",
      );
      await ensureCreatedOrganisationActor({
        env,
        organisationId,
        now: Date.now(),
      });
      const merchantId = `merchant_close_${crypto.randomUUID().replaceAll("-", "")}`;
      await connectCommerceFixture(
        organisationId,
        client.identity.userId,
        merchantId,
        { environment: "production" },
      );
      await openCafeCounter(organisationId, merchantId, client);
      await connectSquare(organisationId, client.session);
      await refreshResources(
        organisationId,
        client.session,
        await squareAccount(organisationId),
      );
      const fixture = await chatFixture(organisationId, client);
      const owner = fixture.author;
      const admin = fixture.reviewer;
      const operator = await joinMember(
        organisationId,
        "close-barista",
        "operator",
      );
      const operatorCommerce = createCommerceClient(env, undefined, {
        kind: "operator",
      });
      if (operatorCommerce === null) throw new Error("No Commerce client");
      await required(
        operatorCommerce.setShopHours(merchantId, { hours: HOURS }),
      );
      const shop = { organisationId, owner };

      // 2. The first day of the month to close: the drawer starts with
      //    ¥10,000, the count is ¥200 short, ¥9,000 stays as the float and
      //    ¥800 goes to the safe. The books do not exist yet, so its
      //    delivery posts nothing.
      const dayA = await closeDayAt(shop, operator, merchantId, {
        at: `${closing}-10T11:00:00.000Z`,
        countedCashMinor: 9_800,
        nextFloatMinor: 9_000,
        openingFloatMinor: 10_000,
      });
      expect(dayA.businessDate).toBe(`${closing}-10`);
      await drainCommerceFeed(organisationId);

      // 3. The books, from the month to close: the drawer holds the float
      //    of the first day and the safe ¥50,000.
      const setUp = await books(shop, owner, "POST", "/setup", {
        form: "company",
        businessYearStartMonth: Number(closing.slice(5)),
        firstMonth: closing,
        taxMethod: "standard",
        openingMemo: "Opening balances",
        openingLines: [
          {
            accountCode: "cash",
            subAccountCode: "drawer",
            side: "debit",
            amount: 10_000,
          },
          {
            accountCode: "cash",
            subAccountCode: "safe",
            side: "debit",
            amount: 50_000,
          },
          {
            accountCode: "ordinary_deposits",
            side: "debit",
            amount: 1_000_000,
          },
          { accountCode: "capital_stock", side: "credit", amount: 1_060_000 },
        ],
      });
      expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

      // 4. The second day: the count is ¥500 over, the float stays ¥9,000
      //    and ¥500 goes to the safe. The books post it from the feed.
      const dayB = await closeDayAt(shop, operator, merchantId, {
        at: `${closing}-20T11:00:00.000Z`,
        countedCashMinor: 9_500,
        nextFloatMinor: 9_000,
      });
      await drainCommerceFeed(organisationId);
      await expect
        .poll(async () => dayEntry(await entriesOf(shop, owner, closing), dayB))
        .toBeDefined();
      expect(
        dayEntry(await entriesOf(shop, owner, closing), dayA),
      ).toBeUndefined();

      // 5. Square pays a card charge less its fee on the 25th; the rent is
      //    a fixed entry of the 25th; the butter of the shop's stock has a
      //    standing price of ¥900 for 450 g.
      square.pay({
        id: "po_close_month",
        status: "PAID",
        arrivalDate: `${closing}-25`,
        createdAt: `${closing}-24T00:00:00.000Z`,
        entries: [{ type: "CHARGE", gross: 3_000, fee: 98 }],
      });
      const rent = await books(
        shop,
        admin,
        "POST",
        "/fixed-entries",
        {
          kind: "rent",
          memo: "Rent of the shop",
          counterparty: "Sakura Estate",
          amount: 100_000,
          dayOfMonth: 25,
          firstMonth: closing,
        },
        "close-journey-rent",
      );
      expect(rent.status, JSON.stringify(rent.body)).toBe(200);
      await standingPrice(fixture, owner, "inventory_butter", 450, 900);

      // 6. A receipt of the month waits in the journal for a person.
      const added = await addReceipt(
        shop,
        admin,
        photo(1_200, 1_600, 7),
        `${closing}-15`,
      );
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      const receiptRow = draftOf(added.body);

      // 7. An operator reads no close and closes nothing.
      const byOperator = await books(
        shop,
        operator,
        "GET",
        `/months/${closing}/close`,
      );
      expect(byOperator.status).not.toBe(200);
      const closeByOperator = await books(
        shop,
        operator,
        "POST",
        `/months/${closing}/close`,
        { safeCount: 51_300, postSafeDifference: false },
      );
      expect(closeByOperator.status).not.toBe(200);

      // 8. The checks before the close: the day with no entry posts at the
      //    close, a row waits, and the safe waits for its count.
      const checks = await closeView(shop, admin, closing);
      expect(checks.state).toBe("open");
      expect(stateOf(checks)).toEqual({
        earlier: "ok",
        opening: "ok",
        days: "ok",
        day_entries: "ok",
        nothing_waits: "fail",
        drawer: "ok",
        safe: "todo",
        bank: "todo",
        cards: "todo",
      });
      expect(check(checks, "day_entries").dates).toEqual([dayA.businessDate]);
      expect(check(checks, "drawer")).toMatchObject({
        books: 9_000,
        expected: 9_000,
      });
      expect(checks.safeBalance).toBe(51_300);
      expect(checks.posts.map((each) => each.kind).sort()).toEqual([
        "cash_over_short",
        "day",
        "fixed_entry",
        "payout",
        "stock",
      ]);

      // 9. The first close: a row waits and the count is ¥300 short. It is
      //    refused, posts nothing, and the month stays open.
      const before = (await entriesOf(shop, owner, closing)).map(
        (entry) => entry.entryId,
      );
      const refused = await closeMonth(shop, admin, closing, {
        safeCount: 51_000,
        postSafeDifference: false,
      });
      expect(refused.outcome).toBe("refused");
      expect(failed(refused.close)).toEqual(["nothing_waits", "safe"]);
      expect(
        (await entriesOf(shop, owner, closing)).map((entry) => entry.entryId),
      ).toEqual(before);
      expect(await stateOfMonth(shop, owner, closing)).toBe("open");

      // 10. The admin sets the row aside and counts again: ¥100 short,
      //     which the close posts to 現金過不足.
      const waiting = (await month(shop, owner, closing)).drafts.find(
        (each) => each.draftId === receiptRow.draftId,
      );
      if (waiting === undefined) throw new Error("The receipt row is gone");
      const dismissed = await books(
        shop,
        admin,
        "POST",
        `/drafts/${receiptRow.draftId}/dismiss`,
        { version: waiting.version, reason: "Not for the shop" },
        "close-journey-dismiss",
      );
      expect(dismissed.status, JSON.stringify(dismissed.body)).toBe(200);
      const closed = await closeMonth(shop, admin, closing, {
        safeCount: 51_200,
        postSafeDifference: true,
      });
      expect(closed.outcome).toBe("closed");
      expect(closed.close).toMatchObject({
        state: "closed",
        closedBy: { kind: "person", id: admin.userId },
        proof: {
          balances: [
            {
              accountCode: "cash",
              subAccountCode: "drawer",
              balance: 9_000,
              basis: "next_float",
            },
            {
              accountCode: "cash",
              subAccountCode: "safe",
              balance: 51_200,
              basis: "counted",
            },
          ],
        },
      });
      const after = await entriesOf(shop, owner, closing);
      const source = (kind: string, id: string) =>
        after.find(
          (entry) => entry.source.kind === kind && entry.source.id === id,
        );
      const fixedId = String(
        (rent.body as { fixedEntryId: string }).fixedEntryId,
      );
      const posted = {
        day: dayEntry(after, dayA),
        payout: source("payout", "square:po_close_month"),
        rent: source("fixed_entry", `${fixedId}.${closing}`),
        stock: source("pantry.stock", `${closing}/closing`),
        safe: source("month_close", `${closing}.safe.51200`),
        overShort: source("period_close", `${closing}.cash_over_short`),
      };
      for (const [name, entry] of Object.entries(posted))
        expect(entry, name).toBeDefined();
      expect(posted.overShort?.lines).toMatchObject([
        { accountCode: "cash_over_short", side: "debit", amount: 200 },
        { accountCode: "miscellaneous_income", side: "credit", amount: 200 },
      ]);
      const trial = await month(shop, owner, closing);
      expect(row(trial, "cash_over_short")?.closing ?? 0).toBe(0);
      expect(row(trial, "miscellaneous_income")?.closing).toBe(200);
      expect(await stateOfMonth(shop, owner, closing)).toBe("closed");

      // 11. A repeat answers the closed month and posts nothing; a later
      //     entry of the closed month is refused.
      const repeat = await closeMonth(shop, admin, closing, {
        safeCount: 51_200,
        postSafeDifference: true,
      });
      expect(repeat).toEqual(closed);
      expect((await entriesOf(shop, owner, closing)).length).toBe(after.length);
      const late = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate: `${closing}-28`,
          memo: "Flour",
          lines: [
            { accountCode: "supplies", side: "debit", amount: 1_000 },
            {
              accountCode: "cash",
              subAccountCode: "safe",
              side: "credit",
              amount: 1_000,
            },
          ],
        },
        "close-journey-late",
      );
      expect(late).toMatchObject({
        status: 409,
        body: { error: "period_closed" },
      });

      // 12. The owner asks the agent to close the next month with a count
      //     that is wrong: the tool answers the check that fails, and the
      //     month stays open with no entry of its close.
      const journey = installScriptedModel({
        CLOSENEXT: {
          tool: "books_month_close",
          args: { month: next, safeCount: 1, postSafeDifference: false },
          ask: ["books.month.close"],
        },
      });
      await scriptedChat(fixture, owner, "CLOSENEXT");
      const agentAnswer = lastScriptedOutput(journey, "CLOSENEXT");
      expect(agentAnswer).toContain(`${next} is not closed`);
      expect(agentAnswer).toContain("現金 (金庫)");
      expect(await stateOfMonth(shop, owner, next)).toBe("open");
      expect(
        (await entriesOf(shop, owner, next)).filter(
          (entry) => entry.source.kind === "fixed_entry",
        ),
      ).toEqual([]);

      await writeArtifact("plan-110/month-close.json", {
        journey: "books-month-close",
        month: closing,
        days: [dayA, dayB].map((day) => ({
          businessDate: day.businessDate,
          difference: day.difference.amountMinor,
          nextFloat: day.nextFloat.amountMinor,
        })),
        checksBefore: stateOf(checks),
        refused: {
          failed: failed(refused.close),
          entriesUnchanged: true,
        },
        closed: {
          proof: closed.close.proof,
          entries: Object.fromEntries(
            Object.entries(posted).map(([name, entry]) => [
              name,
              entry === undefined
                ? null
                : {
                    source: entry.source,
                    bookDate: entry.bookDate,
                    lines: entry.lines.map((line) => [
                      line.accountCode,
                      line.subAccountCode,
                      line.side,
                      line.amount,
                    ]),
                  },
            ]),
          ),
          miscellaneousIncome: row(trial, "miscellaneous_income")?.closing,
        },
        lateEntry: late.body,
        operator: { read: byOperator.status, close: closeByOperator.status },
        agent: { month: next, answer: agentAnswer },
      });
    } finally {
      sandboxApplication();
    }
  },
);

type Shop = Parameters<typeof books>[0];

/**
 * The barista closes the open day on the Close the day sheet while the
 * Commerce fixture holds the shop's clock at `at`.
 */
async function closeDayAt(
  shop: Shop,
  person: Member,
  merchantId: string,
  input: Readonly<{
    at: string;
    countedCashMinor: number;
    nextFloatMinor: number;
    openingFloatMinor?: number;
  }>,
) {
  await pinClock(merchantId, input.at);
  try {
    const base = controlBase(shop.organisationId);
    const read = await send(`${base}/bakes/shop-day`, person.session, "GET");
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const open = parseShopDayView(read.body);
    if (open.state !== "open") throw new Error(`The day is ${open.state}`);
    const closed = await send(
      `${base}/bakes/shop-day/close`,
      person.session,
      "POST",
      {
        countedCashMinor: input.countedCashMinor,
        cashPaidOutMinor: 0,
        nextFloatMinor: input.nextFloatMinor,
        ...(input.openingFloatMinor === undefined
          ? {}
          : { openingFloatMinor: input.openingFloatMinor }),
        expectedBeforePaidOutMinor: open.expectedBeforePaidOutMinor,
      },
      `close_${merchantId}_${input.at.slice(0, 10)}`,
    );
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const day = parseShopDayView(closed.body);
    if (day.state !== "closed") throw new Error(`The day is ${day.state}`);
    return day.close;
  } finally {
    await pinClock(merchantId, null);
  }
}

async function pinClock(merchantId: string, at: string | null) {
  const pinned = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: "pin_clock", at }),
    },
  );
  expect(pinned.status, await pinned.clone().text()).toBe(200);
}

async function entriesOf(
  shop: Shop,
  person: Member,
  value: string,
): Promise<readonly LedgerEntry[]> {
  return (await month(shop, person, value)).entries;
}

function dayEntry(
  entries: readonly LedgerEntry[],
  close: Readonly<{ closeId: string }>,
): LedgerEntry | undefined {
  return entries.find(
    (entry) =>
      entry.source.kind === "pantry.day_close" &&
      entry.source.id === close.closeId,
  );
}

async function stateOfMonth(
  shop: Shop,
  person: Member,
  value: string,
): Promise<string> {
  const read = await books(shop, person, "GET", "");
  const periods = (read.body as { periods: { month: string; state: string }[] })
    .periods;
  return periods.find((each) => each.month === value)?.state ?? "none";
}

async function closeView(
  shop: Shop,
  person: Member,
  value: string,
): Promise<BooksMonthCloseView> {
  const read = await books(shop, person, "GET", `/months/${value}/close`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksMonthCloseView(read.body);
  if (!parsed.ok) throw new Error("The close answer is not valid.");
  return parsed.value;
}

async function closeMonth(
  shop: Shop,
  person: Member,
  value: string,
  request: Readonly<{ safeCount: number; postSafeDifference: boolean }>,
): Promise<BooksMonthCloseResult> {
  const closed = await books(
    shop,
    person,
    "POST",
    `/months/${value}/close`,
    request,
    `close-journey-${value}-${request.safeCount}-${crypto.randomUUID()}`,
  );
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  const parsed = parseBooksMonthCloseResult(closed.body);
  if (!parsed.ok) throw new Error("The close result is not valid.");
  return parsed.value;
}

function check(view: BooksMonthCloseView, code: string) {
  const found = view.checks.find((each) => each.code === code);
  if (found === undefined) throw new Error(`No check ${code}`);
  return found;
}

function stateOf(view: BooksMonthCloseView) {
  return Object.fromEntries(view.checks.map((each) => [each.code, each.state]));
}

function failed(view: BooksMonthCloseView): string[] {
  return view.checks
    .filter((each) => each.state === "fail")
    .map((each) => each.code);
}
