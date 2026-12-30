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
// The admin posts a loan of ¥2,000 from the owner to 現金 with no place, so
// 現金 holds more than its drawer and its safe. The first close of the admin
// is refused: a row waits, 現金 is ¥2,000 outside its sub-accounts, and the
// count of the safe is ¥300 short. It posts nothing, and the month stays
// open. The owner paid the packing with that money, so the admin corrects
// the entry to 消耗品費, sets the row aside and counts ¥100 short. The next close posts the
// missing day, the payout, the rent, the stock and the difference of the
// safe, but the ledger engine fails its finish: the close stops, the month is
// open, not stuck in `closing`, and the answer does not say that nothing
// changed (`books_close_unconfirmed`). The admin then finds the receipt
// of ¥100 that the safe paid and posts it; the next close with the same
// count posts the new difference of the safe under the key of its own
// attempt, empties 現金過不足 into 雑収入, and closes the month with its
// proof. A repeat answers the closed month; a later entry of that month is
// refused; an operator is refused. The owner asks the agent to close the
// next month with a wrong count: `books_month_close` answers its failed
// checks and changes nothing.
//
// The next month has a bank statement. Its transfer line matches an entry
// that the admin then corrects (the reversal ends the match). A close
// reaches its finish, which the journey holds: an Add a receipt of the month
// then makes a row that waits, so the engine refuses the finish, the close
// stops, answers the row and says that its entries are in the books. After
// the admin sets the row aside, a second
// close holds the month while the admin's second close of the same month is
// refused (`close_running`); the first closes the month, the transfer line
// matches the corrected entry, and no entry of the close posts twice. The
// failed and held calls go to the close function with a ledger binding that
// fails or holds one call, as the books journeys do. The model answers from
// a script and only chooses the tool call; Square is a fake that only
// answers. The artifact is `output/plan-110/month-close.json`.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { waitingOperations } from "./operation-support";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { closeMonth as closeMonthWith } from "@kiji-kinetics/area-books/server/month-close";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import type { BooksStatementView } from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  parseBooksMonthCloseResult,
  parseBooksMonthCloseView,
  type BooksMonthCloseResult,
  type BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";
import { parseShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { writeArtifact } from "./bake-support";
import { previousMonth } from "./books-pack-support";
import {
  addReceipt,
  books,
  booksDate,
  draftOf,
  ledgerFailing,
  ledgerHolding,
  month,
  photo,
  row,
  statement,
  uploadStatement,
  utf8Csv,
} from "./books-support";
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
      const today = booksDate();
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

      // 6b. The admin posts a loan of ¥2,000 from the owner to 現金 with no
      //     place: neither the drawer nor the safe holds it.
      const loan = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate: `${closing}-16`,
          memo: "Loan of the owner",
          lines: [
            { accountCode: "cash", side: "debit", amount: 2_000 },
            { accountCode: "officer_loans", side: "credit", amount: 2_000 },
          ],
        },
        "close-journey-owner-loan",
      );
      expect(loan.status, JSON.stringify(loan.body)).toBe(200);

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
      //    close, a row waits, 現金 holds ¥2,000 outside its drawer and
      //    its safe, and the safe waits for its count.
      const checks = await closeView(shop, admin, closing);
      expect(checks.state).toBe("open");
      expect(stateOf(checks)).toEqual({
        earlier: "ok",
        opening: "ok",
        days: "ok",
        day_entries: "ok",
        nothing_waits: "fail",
        sub_accounts: "fail",
        drawer: "ok",
        safe: "todo",
        bank: "todo",
        cards: "todo",
      });
      expect(check(checks, "sub_accounts")).toMatchObject({
        accountCode: "cash",
        books: 2_000,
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

      // 9. The first close: a row waits, 現金 is outside its sub-accounts
      //    and the count is ¥300 short. It is refused, posts nothing, and
      //    the month stays open.
      const before = (await entriesOf(shop, owner, closing)).map(
        (entry) => entry.entryId,
      );
      const refused = await closeMonth(shop, admin, closing, {
        safeCount: 51_000,
        postSafeDifference: false,
      });
      expect(refused.outcome).toBe("refused");
      expect(refused.postingStarted).toBe(false);
      expect(failed(refused.close)).toEqual([
        "nothing_waits",
        "sub_accounts",
        "safe",
      ]);
      expect(
        (await entriesOf(shop, owner, closing)).map((entry) => entry.entryId),
      ).toEqual(before);
      expect(await stateOfMonth(shop, owner, closing)).toBe("open");

      // 10. The owner paid the packing with the loan, and no cash came to
      //     the shop: the admin corrects the entry to 消耗品費, and 現金 is
      //     its drawer and its safe again. The admin sets the row aside
      //     and counts again: ¥100 short, which the close posts to 現金過不足.
      const loanFixed = await books(
        shop,
        admin,
        "POST",
        `/entries/${String((loan.body as { entryId: string }).entryId)}/correct`,
        {
          reason: "The owner paid the packing",
          bookDate: `${closing}-16`,
          memo: "Loan of the owner",
          lines: [
            { accountCode: "supplies", side: "debit", amount: 2_000 },
            { accountCode: "officer_loans", side: "credit", amount: 2_000 },
          ],
        },
        "close-journey-owner-loan-fix",
      );
      expect(loanFixed.status, JSON.stringify(loanFixed.body)).toBe(200);
      expect(stateOf(await closeView(shop, admin, closing)).sub_accounts).toBe(
        "ok",
      );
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
      const count = { safeCount: 51_200, postSafeDifference: true };
      const direct = {
        db: organisationDatabase(organisationId),
        organisationId,
      };
      const failedFinish = await closeMonthWith(
        { ...direct, env: ledgerFailing("/close/finish") },
        {
          month: closing,
          userId: admin.userId,
          now: Date.now(),
          request: count,
        },
      );
      // The entries of the close are in the books, so the answer is not
      // "the books do not answer, and nothing changed".
      expect(failedFinish).toMatchObject({
        ok: false,
        error: { code: "books_close_unconfirmed" },
      });
      expect(await stateOfMonth(shop, owner, closing)).toBe("open");
      const safePosts = async () =>
        (await entriesOf(shop, owner, closing))
          .filter((entry) => entry.source.kind === "month_close")
          .map((entry) =>
            entry.lines.map((line) => [
              line.subAccountCode,
              line.side,
              line.amount,
            ]),
          );
      expect(await safePosts()).toEqual([
        [
          [null, "debit", 100],
          ["safe", "credit", 100],
        ],
      ]);

      // 11. The admin finds the receipt of ¥100 that the safe paid in the
      //     month and posts it. The next close, with the same count, posts
      //     the new difference of the safe and closes the month.
      const found = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate: `${closing}-27`,
          memo: "Baking paper",
          lines: [
            { accountCode: "supplies", side: "debit", amount: 100 },
            {
              accountCode: "cash",
              subAccountCode: "safe",
              side: "credit",
              amount: 100,
            },
          ],
        },
        "close-journey-found-receipt",
      );
      expect(found.status, JSON.stringify(found.body)).toBe(200);
      const closed = await closeMonth(shop, admin, closing, count);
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
        overShort: source("period_close", `${closing}.cash_over_short`),
      };
      for (const [name, entry] of Object.entries(posted))
        expect(entry, name).toBeDefined();
      // The safe: ¥100 short at the failed close, then ¥100 over after the
      // receipt, each under the key of its attempt.
      expect(await safePosts()).toEqual([
        [
          [null, "debit", 100],
          ["safe", "credit", 100],
        ],
        [
          [null, "credit", 100],
          ["safe", "debit", 100],
        ],
      ]);
      // The days: ¥200 short and ¥500 over.
      expect(posted.overShort?.lines).toMatchObject([
        { accountCode: "cash_over_short", side: "debit", amount: 300 },
        { accountCode: "miscellaneous_income", side: "credit", amount: 300 },
      ]);
      const trial = await month(shop, owner, closing);
      expect(row(trial, "cash_over_short")?.closing ?? 0).toBe(0);
      expect(row(trial, "miscellaneous_income")?.closing).toBe(300);
      expect(await stateOfMonth(shop, owner, closing)).toBe("closed");

      // 12. A repeat answers the closed month and posts nothing; a later
      //     entry of the closed month is refused.
      const repeat = await closeMonth(shop, admin, closing, count);
      expect(closed.postingStarted).toBe(true);
      expect(repeat).toEqual({ ...closed, postingStarted: false });
      expect((await entriesOf(shop, owner, closing)).length).toBe(after.length);
      const lateEntry = await books(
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
      expect(lateEntry).toMatchObject({
        status: 409,
        body: { error: "period_closed" },
      });

      // 13. The owner asks the agent to close the next month with a count
      //     that is wrong: the step is refused with the check that fails, and the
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
      expect(agentAnswer).toContain("The month cannot close yet");
      expect(agentAnswer).toContain("Nothing changed.");
      expect(agentAnswer).toContain("現金 (金庫)");
      // A check that fails gets no card: nobody is asked to close.
      expect(agentAnswer).not.toContain("operation_staged");
      expect(await waitingOperations(fixture, owner)).toEqual([]);
      expect(await stateOfMonth(shop, owner, next)).toBe("open");
      expect(
        (await entriesOf(shop, owner, next)).filter(
          (entry) => entry.source.kind === "fixed_entry",
        ),
      ).toEqual([]);

      // 14. The bank of the next month: the admin pays flour by transfer
      //     and uploads the statement. The transfer line matches the entry;
      //     the rent line waits for the close.
      const accounts = await books(shop, admin, "POST", "/statement-accounts", {
        kind: "bank",
        name: "みずほ銀行 普通",
      });
      expect(accounts.status, JSON.stringify(accounts.body)).toBe(200);
      const flour = await books(
        shop,
        admin,
        "POST",
        "/entries",
        {
          bookDate: `${next}-12`,
          memo: "Flour",
          lines: [
            { accountCode: "supplies", side: "debit", amount: 5_000 },
            { accountCode: "ordinary_deposits", side: "credit", amount: 5_000 },
          ],
        },
        "close-journey-flour",
      );
      expect(flour.status, JSON.stringify(flour.body)).toBe(200);
      const slash = (day: number) => `${next}/${String(day).padStart(2, "0")}`;
      const statementPath = `/statements/bank-1/${next}`;
      const uploaded = await uploadStatement(
        shop,
        admin,
        statementPath,
        utf8Csv([
          ["日付", "摘要", "お引出し", "お預入れ", "残高"],
          [slash(12), "振込 トミザワショウテン", "5000", "", "897902"],
          [slash(25), "振込 サクラエステート", "100000", "", "797902"],
        ]),
      );
      if (uploaded.outcome !== "read") throw new Error("The bank file waits");
      const lineStates = (lines: BooksStatementView["lines"]) =>
        lines.map((line) => [line.text, line.state]);
      expect(lineStates(uploaded.statement.lines)).toEqual([
        ["振込 トミザワショウテン", "matched"],
        ["振込 サクラエステート", "at_close"],
      ]);

      // 15. The admin corrects the memo of the flour: the reversal ends the
      //     match of the transfer line.
      const flourId = String((flour.body as { entryId: string }).entryId);
      const corrected = await books(
        shop,
        admin,
        "POST",
        `/entries/${flourId}/correct`,
        {
          reason: "The memo names the mill",
          bookDate: `${next}-12`,
          memo: "Flour of Tomizawa",
          lines: [
            { accountCode: "supplies", side: "debit", amount: 5_000 },
            { accountCode: "ordinary_deposits", side: "credit", amount: 5_000 },
          ],
        },
        "close-journey-flour-fix",
      );
      expect(corrected.status, JSON.stringify(corrected.body)).toBe(200);
      const correctedId = String(
        (corrected.body as { entryId: string }).entryId,
      );
      expect(
        lineStates((await statement(shop, admin, statementPath)).lines)[0],
      ).not.toEqual(["振込 トミザワショウテン", "matched"]);

      // 16. A close of the next month reaches its finish, which the journey
      //     holds. A receipt of the month added meanwhile is a row that
      //     waits: the engine refuses the finish, and the close stops.
      const nextCount = { safeCount: 51_200, postSafeDifference: false };
      const first = ledgerHolding("/close/finish");
      const firstClose = closeMonthWith(
        { ...direct, env: first.env },
        {
          month: next,
          userId: admin.userId,
          now: Date.now(),
          request: nextCount,
        },
      );
      await atFinish(first.reached, firstClose);
      expect(await stateOfMonth(shop, owner, next)).toBe("closing");
      const late = await addReceipt(
        shop,
        admin,
        photo(1_200, 1_600, 8),
        `${next}-20`,
      );
      expect(late.status, JSON.stringify(late.body)).toBe(200);
      first.release();
      const rowStops = await firstClose;
      if (!rowStops.ok) throw new Error(JSON.stringify(rowStops.error));
      expect(rowStops.value.outcome).toBe("refused");
      expect(rowStops.value.postingStarted).toBe(true);
      expect(failed(rowStops.value.close)).toEqual(["nothing_waits"]);
      expect(await stateOfMonth(shop, owner, next)).toBe("open");

      // 17. The admin sets the row aside. Two closes of the month at once:
      //     the first holds the month, the second is refused, and the first
      //     closes it.
      const lateRow = draftOf(late.body);
      const setAside = await books(
        shop,
        admin,
        "POST",
        `/drafts/${lateRow.draftId}/dismiss`,
        { version: lateRow.version, reason: "Not for the shop" },
        "close-journey-dismiss-late",
      );
      expect(setAside.status, JSON.stringify(setAside.body)).toBe(200);
      const second = ledgerHolding("/close/finish");
      const winner = closeMonthWith(
        { ...direct, env: second.env },
        {
          month: next,
          userId: admin.userId,
          now: Date.now(),
          request: nextCount,
        },
      );
      await atFinish(second.reached, winner);
      const loser = await books(
        shop,
        owner,
        "POST",
        `/months/${next}/close`,
        nextCount,
        `close-journey-loser-${crypto.randomUUID()}`,
      );
      expect(loser).toMatchObject({
        status: 409,
        body: { error: "close_running" },
      });
      second.release();
      const won = await winner;
      if (!won.ok) throw new Error(JSON.stringify(won.error));
      expect(won.value.outcome).toBe("closed");
      expect(await stateOfMonth(shop, owner, next)).toBe("closed");
      const nextEntries = await entriesOf(shop, owner, next);
      const bySource = new Map<string, number>();
      for (const entry of nextEntries) {
        const key = `${entry.source.kind}/${entry.source.id}`;
        bySource.set(key, (bySource.get(key) ?? 0) + 1);
      }
      const twice = [...bySource].filter(
        ([key, times]) => times > 1 && CLOSE_KINDS.has(key.split("/")[0]!),
      );
      expect(twice).toEqual([]);
      const nextRent = nextEntries.filter(
        (entry) => entry.source.kind === "fixed_entry",
      );
      expect(nextRent).toHaveLength(1);
      const bank = await statement(shop, admin, statementPath);
      expect(lineStates(bank.lines)).toEqual([
        ["振込 トミザワショウテン", "matched"],
        ["振込 サクラエステート", "matched"],
      ]);
      expect(
        bank.lines.map((line) => line.entries.map((each) => each.entryId)),
      ).toEqual([[correctedId], [nextRent[0]!.entryId]]);

      await writeArtifact("plan-110/month-close.json", {
        journey: "books-month-close",
        month: closing,
        days: [dayA, dayB].map((day) => ({
          businessDate: day.businessDate,
          difference: day.difference.amountMinor,
          nextFloat: day.nextFloat.amountMinor,
        })),
        checksBefore: stateOf(checks),
        outsideSubAccounts: check(checks, "sub_accounts"),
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
        failedFinish: {
          error: failedFinish.ok ? null : failedFinish.error,
          monthAfter: "open",
          safePosts: await safePosts(),
        },
        lateEntry: lateEntry.body,
        operator: { read: byOperator.status, close: closeByOperator.status },
        agent: { month: next, answer: agentAnswer },
        next: {
          rowStopsFinish: failed(rowStops.value.close),
          secondClose: { status: loser.status, body: loser.body },
          winner: won.value.outcome,
          entriesOfTheClose: [...bySource.keys()].sort(),
          bankLines: bank.lines.map((line) => ({
            text: line.text,
            state: line.state,
            entries: line.entries.map((each) => each.entryId),
          })),
          correctedEntry: correctedId,
        },
      });
    } finally {
      sandboxApplication();
    }
  },
);

type Shop = Parameters<typeof books>[0];

/** The source kinds of the entries that a month close posts. */
const CLOSE_KINDS = new Set([
  "pantry.day_close",
  "payout",
  "fixed_entry",
  "pantry.stock",
  "month_close",
  "period_close",
]);

/** Waits until a close reaches its held finish; a close that ends before it fails the journey. */
async function atFinish(
  reached: Promise<void>,
  close: Promise<unknown>,
): Promise<void> {
  await Promise.race([
    reached,
    close.then((result) => {
      throw new Error(
        `The close ended before its finish: ${JSON.stringify(result)}`,
      );
    }),
  ]);
}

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
      `${base}/operations/shop_day.close`,
      person.session,
      "POST",
      {
        input: {
          businessDate: open.summary.businessDate,
          countedCashMinor: input.countedCashMinor,
          cashPaidOutMinor: 0,
          nextFloatMinor: input.nextFloatMinor,
          openingFloatMinor: input.openingFloatMinor ?? null,
          expectedBeforePaidOutMinor: open.expectedBeforePaidOutMinor,
        },
      },
      `close_${merchantId}_${input.at.slice(0, 10)}`,
    );
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const after = await send(`${base}/bakes/shop-day`, person.session, "GET");
    const day = parseShopDayView(after.body);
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
