// Plan 113 phase 2 (proofs 1 and 4): the fixed assets and the year end of
// the books, through the control routes of the Books page. A company opens
// three months before this month, with a business year that ended with last
// month: its first year has three months. An admin adds one asset for each
// write-off rule. Books offers the ways of the law with the largest
// write-off of the first year first, from the rule table:
// - a computer of ¥350,000 from after 1 April 2026 is an expense of the year
//   (the small-company rule, 租税特別措置法 第67条の5);
// - a mixer of ¥350,000 from before that day is not: the limit was ¥300,000;
// - the yearly total of that rule is ¥3,000,000 × 3 / 12 = ¥750,000, so a
//   third asset of ¥350,000 cannot use it;
// - a showcase of ¥150,000 goes in three equal years (第133条の2);
// - the oven takes the straight line that the admin chose, not the default;
// - the founding costs take any amount (法人税法施行令 第64条).
// A year under 12 months takes the rate × 3 / 12, rounded up at the third
// decimal (耐用年数通達 5-1-1). The close of the last month posts the
// write-off, the statements balance, and the year closes with the figures
// that the admin saw. An operator reaches none of it. The engine journey
// proves each method over its years (ledger-year-end.test.ts).
import { expect, it } from "vitest";
import {
  ledgerLocalDate,
  ledgerPreviousMonth,
  parseLedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";
import {
  booksAssetOptions,
  parseBooksAssetsView,
  parseBooksWriteOffResult,
  type BooksAssetRequest,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  booksYearCheckKey,
  parseBooksYearList,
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
  "adds an asset for each write-off rule with the largest write-off first, posts the write-off with the close of the last month, shows statements that balance and closes the first year; an operator is refused",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "year-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "year-register",
      "operator",
    );
    const thisMonth = ledgerLocalDate(
      new Date().toISOString(),
      "Asia/Tokyo",
    ).slice(0, 7);
    const third = ledgerPreviousMonth(thisMonth);
    const second = ledgerPreviousMonth(third);
    const first = ledgerPreviousMonth(second);
    // The business year starts with this month: the year before it ended
    // with last month, and the books hold its last three months.
    const startMonth = Number(thisMonth.slice(5));
    const year = `${Number(thisMonth.slice(0, 4)) - 1}-${thisMonth.slice(5)}`;
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: startMonth,
      firstMonth: first,
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 6_350_000 },
        { accountCode: "machinery", side: "debit", amount: 350_000 },
        { accountCode: "capital_stock", side: "credit", amount: 6_700_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    const entry = async (
      bookDate: string,
      memo: string,
      debit: string,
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
            { accountCode: debit, side: "debit", amount },
            { accountCode: credit, side: "credit", amount },
          ],
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      return (posted.body as { entryId: string }).entryId;
    };
    const bank = "ordinary_deposits";
    const ovenEntry = await entry(
      `${first}-05`,
      "オーブン",
      "machinery",
      bank,
      1_200_000,
    );
    // The computer went to 消耗品費 with its receipt; Books moves its cost.
    const computerEntry = await entry(
      `${first}-10`,
      "パソコン",
      "supplies",
      bank,
      350_000,
    );
    await entry(
      `${second}-03`,
      "冷蔵ショーケース",
      "tools_and_fixtures",
      bank,
      150_000,
    );
    await entry(`${second}-12`, "製氷機", "tools_and_fixtures", bank, 350_000);
    await entry(
      `${third}-02`,
      "エスプレッソマシン",
      "machinery",
      bank,
      350_000,
    );
    await entry(
      `${first}-01`,
      "設立費用",
      "founding_costs",
      "officer_loans",
      240_000,
    );
    await entry(`${third}-28`, "売上", bank, "sales", 2_000_000);
    await entry(`${third}-28`, "仕入", "purchases", bank, 700_000);
    await entry(`${third}-28`, "家賃", "rent", bank, 600_000);

    // The Assets sheet before any asset: the purchases on an asset account.
    const before = await assetsView(fixture, admin, year);
    expect(before.year).toMatchObject({
      year,
      firstMonth: first,
      lastMonth: third,
      months: 3,
      state: "open",
      ended: true,
    });
    expect(before.smallAssetLimit).toBe(750_000);
    expect(before.purchases.map((each) => each.memo)).toEqual(
      expect.arrayContaining(["オーブン", "冷蔵ショーケース", "設立費用"]),
    );
    expect(before.purchases.some((each) => each.entryId === ovenEntry)).toBe(
      true,
    );

    // The choices of the computer, as the page shows them: the whole cost
    // in the year first, then the declining balance, then the straight line.
    const businessYear = {
      year,
      firstMonth: first,
      lastMonth: third,
      months: 3,
    };
    const computerFacts = {
      form: "company" as const,
      classCode: "tool_computer",
      cost: 350_000,
      acquiredOn: `${first}-10`,
      inUseOn: `${first}-10`,
      year: businessYear,
      smallAssetTotal: 0,
    };
    expect(
      booksAssetOptions(computerFacts).map((each) => [
        each.rule,
        each.firstYear,
      ]),
    ).toEqual([
      ["small_company", 350_000],
      // Life 4: 0.500 × 3 / 12 = 0.125; 0.250 × 3 / 12 = 0.0625, up to 0.063.
      ["declining_balance", 43_750],
      ["straight_line", 22_050],
    ]);

    const add = (
      person: Member,
      request: BooksAssetRequest,
      key = crypto.randomUUID(),
    ) => books(fixture, person, "POST", "/assets", request, key);
    const computerRequest: BooksAssetRequest = {
      name: "パソコン",
      classCode: "tool_computer",
      rule: "small_company",
      cost: 350_000,
      acquiredOn: `${first}-10`,
      inUseOn: `${first}-10`,
      sourceEntryId: computerEntry,
      fromAccountCode: "supplies",
    };
    const computerKey = crypto.randomUUID();
    const computer = await add(admin, computerRequest, computerKey);
    expect(computer.status, JSON.stringify(computer.body)).toBe(200);
    const computerAsset = parseLedgerFixedAsset(computer.body);
    if (!computerAsset.ok) throw new Error(JSON.stringify(computer.body));
    expect(computerAsset.value).toMatchObject({
      ruleCode: "small_company",
      asset: { accountCode: "tools_and_fixtures" },
      credit: { accountCode: "tools_and_fixtures" },
      terms: { method: "immediate", cost: 350_000 },
    });
    // A repeat of the form answers the same asset and moves the cost once.
    const computerAgain = await add(admin, computerRequest, computerKey);
    expect(computerAgain.body).toEqual(computer.body);

    // An operator adds no asset and reads no sheet.
    const refused = await add(operator, computerRequest);
    expect(refused.status).toBe(404);
    expect(
      (await books(fixture, operator, "GET", `/years/${year}/assets`)).status,
    ).toBe(404);

    // The ice maker also takes the small-company rule: 700,000 of 750,000.
    const iceMaker = await add(admin, {
      name: "製氷機",
      classCode: "tool_fridge_gas",
      rule: "small_company",
      cost: 350_000,
      acquiredOn: `${second}-12`,
      inUseOn: `${second}-12`,
    });
    expect(iceMaker.status, JSON.stringify(iceMaker.body)).toBe(200);
    // The espresso machine would pass the yearly total: the rule is refused,
    // and the machine takes the declining balance, the default that is left.
    const espresso: BooksAssetRequest = {
      name: "エスプレッソマシン",
      classCode: "machinery_restaurant",
      rule: "small_company",
      cost: 350_000,
      acquiredOn: `${third}-02`,
      inUseOn: `${third}-02`,
    };
    const overTotal = await add(admin, espresso);
    expect(overTotal.status).toBe(422);
    expect(overTotal.body).toMatchObject({
      error: "books_asset_rule_invalid",
    });
    const espressoAdded = await add(admin, {
      ...espresso,
      rule: "declining_balance",
    });
    expect(espressoAdded.status, JSON.stringify(espressoAdded.body)).toBe(200);
    // The mixer came on 20 March 2026, before the limit rose to ¥400,000:
    // the small-company rule is refused for it.
    const mixer: BooksAssetRequest = {
      name: "ミキサー",
      classCode: "machinery_food_production",
      rule: "small_company",
      cost: 350_000,
      acquiredOn: "2026-03-20",
      inUseOn: `${first}-01`,
    };
    expect((await add(admin, mixer)).status).toBe(422);
    const mixerAdded = await add(admin, {
      ...mixer,
      rule: "declining_balance",
    });
    expect(mixerAdded.status, JSON.stringify(mixerAdded.body)).toBe(200);
    // Three equal years, the admin's straight line for the oven, and the
    // founding costs.
    for (const request of [
      {
        name: "冷蔵ショーケース",
        classCode: "tool_showcase_cooled",
        rule: "three_year",
        cost: 150_000,
        acquiredOn: `${second}-03`,
        inUseOn: `${second}-03`,
        fromAccountCode: "tools_and_fixtures",
      },
      {
        name: "オーブン",
        classCode: "machinery_food_production",
        rule: "straight_line",
        cost: 1_200_000,
        acquiredOn: `${first}-05`,
        inUseOn: `${first}-05`,
        sourceEntryId: ovenEntry,
      },
      {
        name: "創立費",
        classCode: "deferred_founding",
        rule: "deferred",
        cost: 240_000,
        acquiredOn: `${first}-01`,
        inUseOn: `${first}-01`,
      },
    ] satisfies BooksAssetRequest[]) {
      const added = await add(admin, request);
      expect(added.status, JSON.stringify(added.body)).toBe(200);
    }

    const sheet = await assetsView(fixture, admin, year);
    const limit = (name: string) =>
      sheet.assets.find((each) => each.name === name)?.writeOff?.limit;
    expect(sheet.smallAssetTotal).toBe(700_000);
    expect(limit("パソコン")).toBe(350_000);
    expect(limit("製氷機")).toBe(350_000);
    // Life 8: 0.250 × 3 / 12 = 0.0625, up to 0.063; 1 of 3 months.
    expect(limit("エスプレッソマシン")).toBe(7_350);
    // Life 10: 0.200 × 3 / 12 = 0.050; all 3 months.
    expect(limit("ミキサー")).toBe(17_500);
    // 150,000 × 3 / 36.
    expect(limit("冷蔵ショーケース")).toBe(12_500);
    // Life 10, straight line: 0.100 × 3 / 12 = 0.025.
    expect(limit("オーブン")).toBe(30_000);
    expect(limit("創立費")).toBe(240_000);
    // The oven's purchase has its asset now; the computer's cost moved.
    expect(sheet.purchases.some((each) => each.entryId === ovenEntry)).toBe(
      false,
    );

    // The Year sheet: the months are open, and no write-off is posted.
    const open = await yearView(fixture, admin, year);
    expect(
      open.checks.filter((each) => each.check === "months_open").length,
    ).toBe(3);
    expect(
      open.checks.filter((each) => each.check === "write_off_unposted").length,
    ).toBe(7);
    const early = await books(fixture, admin, "POST", `/years/${year}/close`, {
      netIncome: open.statements.netIncome,
      totalAssets: open.statements.totalAssets,
      accepted: [],
    });
    expect(early.status).toBe(409);

    // The founding costs take 100,000 this year; the close of the last
    // month posts the limit of each other asset.
    const partial = await books(
      fixture,
      admin,
      "POST",
      `/years/${year}/write-off`,
      {
        amounts: sheet.assets.map((each) => ({
          assetId: each.assetId,
          amount: each.name === "創立費" ? 100_000 : 0,
        })),
      },
    );
    expect(partial.status, JSON.stringify(partial.body)).toBe(200);
    const partialResult = parseBooksWriteOffResult(partial.body);
    expect(partialResult.ok && partialResult.value).toMatchObject({
      posted: 1,
      inBooks: 0,
    });
    for (const month of [first, second, third]) {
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

    // One item is left for the admin: the bank balance has no proof in
    // the close of the last month, so the admin compares it with the bank.
    const ready = await yearView(fixture, admin, year);
    expect(ready.checks.map(booksYearCheckKey)).toEqual([
      "unproved_balances:ordinary_deposits",
    ]);
    const accepted = ready.checks.map(booksYearCheckKey);
    const amount = (
      lines: typeof ready.statements.balanceSheet,
      code: string,
    ) => lines.find((each) => each.code === code)?.amount;
    // The write-off of the year: 350,000 + 350,000 + 7,350 + 17,500 +
    // 12,500 + 30,000 + 100,000.
    const writeOff = 867_350;
    expect(
      ready.statements.incomeStatement
        .find((each) => each.code === "selling_and_administrative")
        ?.accounts.find((each) => each.accountCode === "depreciation")?.amount,
    ).toBe(writeOff);
    // Sales 2,000,000, purchases 700,000, rent 600,000: a loss, so the
    // only tax of the year is the per-capita tax of 70,000 × 3 / 12, which
    // the close of the last month posted.
    expect(ready.statements.netIncome).toBe(
      2_000_000 - 700_000 - 600_000 - writeOff - 17_500,
    );
    expect(amount(ready.statements.balanceSheet, "founding_costs")).toBe(
      140_000,
    );
    expect(
      amount(ready.statements.balanceSheet, "total_liabilities_and_net_assets"),
    ).toBe(ready.statements.totalAssets);

    // A figure that the admin did not see closes nothing.
    const stale = await books(fixture, admin, "POST", `/years/${year}/close`, {
      netIncome: ready.statements.netIncome + 1,
      totalAssets: ready.statements.totalAssets,
      accepted,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      error: "close_proof_mismatch",
    });
    expect(
      (
        await books(fixture, operator, "POST", `/years/${year}/close`, {
          netIncome: ready.statements.netIncome,
          totalAssets: ready.statements.totalAssets,
          accepted,
        })
      ).status,
    ).toBe(404);
    const closed = await books(fixture, admin, "POST", `/years/${year}/close`, {
      netIncome: ready.statements.netIncome,
      totalAssets: ready.statements.totalAssets,
      accepted,
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const closedView = parseBooksYearView(closed.body);
    if (!closedView.ok) throw new Error(JSON.stringify(closed.body));
    expect(closedView.value.year).toMatchObject({
      state: "closed",
      closedBy: { kind: "person", id: admin.userId },
    });
    expect(closedView.value.year.proof?.netIncome).toBe(
      ready.statements.netIncome,
    );
    const years = await books(fixture, admin, "GET", "/years");
    const list = parseBooksYearList(years.body);
    expect(
      list.ok && list.value.years.map((each) => [each.year, each.state]),
    ).toEqual([
      [`${thisMonth.slice(0, 4)}-${thisMonth.slice(5)}`, "open"],
      [year, "closed"],
    ]);
    // A closed year takes no write-off.
    const late = await books(
      fixture,
      admin,
      "POST",
      `/years/${year}/write-off`,
      {},
    );
    expect(late.status).toBe(409);

    writeArtifact("plan-113/books-year-end.json", {
      year: closedView.value.year,
      assets: sheet.assets.map((each) => ({
        name: each.name,
        rule: each.rule,
        cost: each.cost,
        limit: each.writeOff?.limit ?? null,
      })),
      netIncome: ready.statements.netIncome,
      totalAssets: ready.statements.totalAssets,
      balanceSheet: ready.statements.balanceSheet.filter(
        (each) => each.amount !== 0 && each.amount !== null,
      ),
      incomeStatement: ready.statements.incomeStatement.filter(
        (each) => each.amount !== 0 && each.amount !== null,
      ),
    });
  },
);

async function assetsView(
  fixture: MemoryFixture,
  person: Member,
  year: string,
) {
  const read = await books(fixture, person, "GET", `/years/${year}/assets`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksAssetsView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

async function yearView(fixture: MemoryFixture, person: Member, year: string) {
  const read = await books(fixture, person, "GET", `/years/${year}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksYearView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}
