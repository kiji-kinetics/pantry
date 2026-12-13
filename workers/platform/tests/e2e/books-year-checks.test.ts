// Plan 113 phase 3 (proofs 2 and 5): the checks of the year end and the list
// of dates, through the control routes of the Books page. A company has a
// first year of six months that ended with last month. Its books hold one
// case for each check, and each check names its entries and its rule:
// - director pay rose in the fifth month, outside the window of three
//   months: the rise of each month after it is not deductible (the answer
//   of the tax agency, 質疑応答事例 法人税 役員給与 03);
// - entertainment costs of ¥4,100,000 pass ¥8,000,000 × 6 / 12;
// - a purchase of ¥150,000 is on 消耗品費 with no asset;
// - a line of wages has a taxable purchase category;
// - 仮払金 has a balance: this one blocks the close until an entry clears it;
// - the bank balance has no proof in the close of the last month.
// The year closes only when the blocking item is gone and the admin accepts
// each other item; the proof of the year keeps what the admin accepted. The
// list of dates gives the returns of the year that ended and the next
// choices, each on or after today, with the row of the rule table.
import { expect, it } from "vitest";
import {
  ledgerLocalDate,
  ledgerPreviousMonth,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import { parseBooksTaxDatesView } from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import {
  booksYearCheckKey,
  parseBooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";

import { writeArtifact } from "./bake-support";
import { books } from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";

it(
  "finds a rise of director pay outside the window, entertainment above the limit, a purchase with no asset, a wrong tax category, a suspense balance and a bank balance with no proof, closes the year only when the admin clears or accepts each, and lists the next dates",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "checks-admin",
      "admin",
    );
    const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
    const thisMonth = today.slice(0, 7);
    // The six months of the year, the oldest first.
    const months: string[] = [];
    for (let month = ledgerPreviousMonth(thisMonth); months.length < 6;) {
      months.unshift(month);
      month = ledgerPreviousMonth(month);
    }
    const [first, secondMonth, thirdMonth, , , last] = months as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const year = `${Number(thisMonth.slice(0, 4)) - 1}-${thisMonth.slice(5)}`;
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: Number(thisMonth.slice(5)),
      firstMonth: first,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 10_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 10_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    const bank = "ordinary_deposits";
    const entry = async (
      bookDate: string,
      memo: string,
      debit: Readonly<{ accountCode: string; taxCategory?: string }>,
      credit: string,
      amount: number,
    ): Promise<string> => {
      const posted = await books(
        fixture,
        admin,
        "POST",
        "/entries",
        {
          bookDate,
          memo,
          lines: [
            { ...debit, side: "debit", amount },
            { accountCode: credit, side: "credit", amount },
          ],
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      return (posted.body as { entryId: string }).entryId;
    };
    // Director pay: 300,000 for four months, then 400,000.
    for (const [index, month] of months.entries())
      await entry(
        `${month}-25`,
        "役員報酬",
        { accountCode: "officer_pay" },
        bank,
        index < 4 ? 300_000 : 400_000,
      );
    await entry(
      `${secondMonth}-10`,
      "開店レセプション",
      { accountCode: "entertainment" },
      bank,
      4_100_000,
    );
    const mixer = await entry(
      `${thirdMonth}-05`,
      "ハンドミキサー",
      { accountCode: "supplies" },
      bank,
      150_000,
    );
    const wages = await entry(
      `${thirdMonth}-25`,
      "アルバイト給与",
      { accountCode: "salaries", taxCategory: "purchase_10" },
      bank,
      200_000,
    );
    await entry(
      `${last}-20`,
      "仮払い",
      { accountCode: "suspense_payments" },
      bank,
      5_000,
    );

    const open = await yearView(fixture, admin, year);
    const of = (check: string) =>
      open.checks.filter((each) => each.check === check);
    expect(of("months_open").map((each) => each.key)).toEqual(months);
    expect(of("zero_accounts")).toEqual([
      expect.objectContaining({
        key: "suspense_payments",
        blocking: true,
        amount: 5_000,
      }),
    ]);
    // The rise of 100,000 in each of the two months after the window.
    expect(
      of("director_pay").map((each) => [
        each.key,
        each.amount,
        each.limit,
        each.incomeEffect,
      ]),
    ).toEqual([
      [months[4], 400_000, 300_000, 100_000],
      [months[5], 400_000, 300_000, 100_000],
    ]);
    expect(of("director_pay")[0]).toMatchObject({
      blocking: false,
      ruleKey: "corporate.director_pay.change_window_months",
    });
    expect(of("entertainment")).toEqual([
      expect.objectContaining({
        amount: 4_100_000,
        limit: 4_000_000,
        incomeEffect: 100_000,
        ruleKey: "corporate.entertainment.fixed_limit",
      }),
    ]);
    expect(of("asset_limits")).toEqual([
      expect.objectContaining({
        accountCode: "supplies",
        amount: 150_000,
        limit: 400_000,
        entryIds: [mixer],
        ruleKey: "assets.expense.cost_limit",
      }),
    ]);
    expect(of("tax_categories")).toEqual([
      expect.objectContaining({
        accountCode: "salaries",
        amount: 200_000,
        entryIds: [wages],
      }),
    ]);
    expect(of("unproved_balances").map((each) => each.accountCode)).toEqual([
      bank,
    ]);
    expect(of("loss_carry_forward")).toEqual([]);

    // The suspense payment was a train ticket: an entry clears it. Then the
    // months close.
    await entry(
      `${last}-28`,
      "仮払いの精算",
      { accountCode: "travel" },
      "suspense_payments",
      5_000,
    );
    for (const month of months) {
      const closed = await books(
        fixture,
        admin,
        "POST",
        `/months/${month}/close`,
        { safeCount: 0, postSafeDifference: false },
        crypto.randomUUID(),
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const result = parseBooksMonthCloseResult(closed.body);
      if (!result.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        result.value.outcome,
        JSON.stringify(result.value.close.checks),
      ).toBe("closed");
    }

    const ready = await yearView(fixture, admin, year);
    expect(ready.checks.some((each) => each.blocking)).toBe(false);
    expect([...new Set(ready.checks.map((each) => each.check))]).toEqual([
      "asset_limits",
      "director_pay",
      "entertainment",
      "unproved_balances",
      "tax_categories",
    ]);
    const figures = {
      netIncome: ready.statements.netIncome,
      totalAssets: ready.statements.totalAssets,
    };
    // An item that the admin did not accept keeps the year open.
    const allKeys = ready.checks.map(booksYearCheckKey);
    const notAll = await books(fixture, admin, "POST", `/years/${year}/close`, {
      ...figures,
      accepted: allKeys.slice(1),
    });
    expect(notAll.status).toBe(409);
    expect(notAll.body).toMatchObject({ error: "year_checks_open" });
    const closed = await books(fixture, admin, "POST", `/years/${year}/close`, {
      ...figures,
      accepted: allKeys,
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const closedView = parseBooksYearView(closed.body);
    if (!closedView.ok) throw new Error(JSON.stringify(closed.body));
    expect(closedView.value.year.state).toBe("closed");
    expect(
      closedView.value.year.proof?.checks.find(
        (each) => each.code === "director_pay",
      ),
    ).toEqual({
      code: "director_pay",
      state: "ok",
      detail: `${months[4]} ${months[5]}`,
    });

    // The list of dates: the returns of the year that ended are due two
    // months after its end; each date is on or after today, the next first.
    const read = await books(fixture, admin, "GET", "/dates");
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const dates = parseBooksTaxDatesView(read.body);
    if (!dates.ok) throw new Error(JSON.stringify(read.body));
    expect(dates.value.today).toBe(today);
    const listed = dates.value.dates;
    expect(listed.every((each) => each.date >= today)).toBe(true);
    expect(listed.map((each) => each.date)).toEqual(
      listed.map((each) => each.date).sort(),
    );
    const returns = listed.filter((each) => each.year === year);
    expect(returns.map((each) => each.code)).toEqual([
      "corporate_return",
      "consumption_return",
      "local_return",
    ]);
    // The year ended with last month, so the due month is the next month.
    const dueMonth =
      thisMonth.slice(5) === "12"
        ? `${Number(thisMonth.slice(0, 4)) + 1}-01`
        : `${thisMonth.slice(0, 5)}${String(Number(thisMonth.slice(5)) + 1).padStart(2, "0")}`;
    for (const each of returns) {
      // The last day of the due month, or the Monday after a weekend.
      expect(each.date >= `${dueMonth}-28`).toBe(true);
      expect(each.ruleKey).toMatch(/\.return\.due_months$/u);
    }
    expect(
      listed.find((each) => each.code === "director_pay_change"),
    ).toMatchObject({
      year: `${thisMonth.slice(0, 4)}-${thisMonth.slice(5)}`,
      ruleKey: "corporate.director_pay.change_window_months",
    });
    // The first year is over: its blue return application is not a date now.
    expect(listed.some((each) => each.code === "blue_return_application")).toBe(
      false,
    );

    writeArtifact("plan-113/books-year-checks.json", {
      year,
      checksBeforeTheClose: open.checks,
      checksAtTheClose: ready.checks,
      proof: closedView.value.year.proof,
      dates: listed,
    });
  },
);

async function yearView(fixture: MemoryFixture, person: Member, year: string) {
  const read = await books(fixture, person, "GET", `/years/${year}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksYearView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}
