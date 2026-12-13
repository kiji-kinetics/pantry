// Plan 113 phases 5 and 6 (proofs 1 and 2): the corporate tax return and the
// Tokyo return of a small company over two business years, through the
// control routes of the Books page. The business year starts in July; the
// company opens in April 2026, so its first year has three months.
//
// The expected numbers are calculated by hand from the law, as read on 13
// December 2026 (each rate is a row of the rule table with its source):
// - Year 1, a loss of 300,000. No corporate tax. The per-capita tax of a
//   company in the 23 wards is 70,000 × 3 / 12 = 17,500 (地方税法 第52条,
//   第312条). The close of the last month posts it as the provision, so the
//   books end with a loss of 317,500, and 別表四 adds the provision back.
// - Year 2: a profit of 10,800,000 before tax. Director pay rose by 200,000
//   in the fifth month, outside the window (法人税法施行令 第69条), and
//   entertainment costs of 8,500,000 pass 8,000,000 (租税特別措置法 第61条の4):
//   10,800,000 + 200,000 + 500,000 = 11,500,000. The loss of year 1 comes
//   off (法人税法 第57条): the income is 11,200,000.
//   Corporate tax: 8,000,000 × 15% + 3,200,000 × 23.2% = 1,942,400 (法人税法
//   第66条, 租税特別措置法 第42条の3の2). Local corporate tax: 1,942,000 ×
//   10.3% = 200,026, so 200,000. Defence special corporate tax: the tax is
//   under the basic deduction of 5,000,000, so 0. Tokyo inhabitant tax:
//   1,942,000 × 7% = 135,940, so 135,900, and 70,000 per capita. Business
//   tax: 4,000,000 × 3.5% + 4,000,000 × 5.3% + 3,200,000 × 7% = 576,000, and
//   the special business tax 576,000 × 37% = 213,120, so 213,100.
import { expect, it } from "vitest";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  parseBooksReturnView,
  type BooksReturnView,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { parseBooksYearView } from "@kiji-kinetics/area-books-contract/ui/year-end";

import { writeArtifact } from "./bake-support";
import { books } from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";

const YEAR_ONE = "2025-07";
const YEAR_TWO = "2026-07";
const BANK = "ordinary_deposits";

it(
  "carries the loss of a first year into the second, applies the reduced rate to the first 8,000,000 of income, adds back entertainment above the limit and a rise of director pay, and gives the Tokyo taxes; the close of the last month posts the taxes of the year",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "return-admin",
      "admin",
    );
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 7,
      firstMonth: "2026-04",
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 10_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 10_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const entry = async (
      bookDate: string,
      memo: string,
      debit: string,
      credit: string,
      amount: number,
    ): Promise<void> => {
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
    };

    // Year 1: April to June 2026.
    await entry("2026-06-30", "売上", BANK, "sales", 3_000_000);
    await entry("2026-06-30", "家賃", "rent", BANK, 2_400_000);
    for (const month of ["2026-04", "2026-05", "2026-06"])
      await entry(`${month}-25`, "役員報酬", "officer_pay", BANK, 300_000);

    const before = await returnOf(fixture, admin, YEAR_ONE, "corporate");
    expect(before.state).toBe("ready");
    expect(boxes(before, "corporate_4")).toMatchObject({
      "1①": -300_000,
      "4①": 0,
      "52①": -300_000,
    });
    for (const month of ["2026-04", "2026-05", "2026-06"]) {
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
    // The close of June posted the provision of 17,500.
    const yearOne = await returnOf(fixture, admin, YEAR_ONE, "corporate");
    expect(yearOne.dueDate).toBe("2026-08-31");
    expect(boxes(yearOne, "corporate_4")).toMatchObject({
      "1①": -317_500,
      "4①": 17_500,
      "11①": 17_500,
      "43①": -300_000,
      "44①": 0,
      "52①": -300_000,
    });
    expect(boxes(yearOne, "corporate_1")).toMatchObject({
      "1": -300_000,
      "2": 0,
      "15": 0,
      "27": 300_000,
      "40": 0,
      "59": 0,
    });
    expect(boxes(yearOne, "corporate_7_1")).toMatchObject({
      "当期分-欠損金額": 300_000,
      "5-合計": 300_000,
    });
    expect(boxes(yearOne, "corporate_5_1")).toMatchObject({
      "25④": -317_500,
      "26④": 17_500,
      "29④": -17_500,
      "31④": -317_500,
      "32④": 10_000_000,
    });
    const localOne = await returnOf(fixture, admin, YEAR_ONE, "local");
    expect(boxes(localOne, "local_tokyo_6")).toMatchObject({
      "㊵": 0,
      "⑬": 0,
      "⑱": 17_500,
      "㉑": 17_500,
    });
    // The year closes; the bank balance is the one item for the admin.
    const view = await books(fixture, admin, "GET", `/years/${YEAR_ONE}`);
    const year = parseBooksYearView(view.body);
    if (!year.ok) throw new Error(JSON.stringify(view.body));
    expect(year.value.statements.netIncome).toBe(-317_500);
    const closedYear = await books(
      fixture,
      admin,
      "POST",
      `/years/${YEAR_ONE}/close`,
      {
        netIncome: year.value.statements.netIncome,
        totalAssets: year.value.statements.totalAssets,
        accepted: year.value.checks.map((each) => `${each.check}:${each.key}`),
      },
    );
    expect(closedYear.status, JSON.stringify(closedYear.body)).toBe(200);

    // Year 2, from July 2026: the tax of year 1 is paid from the provision.
    await entry(
      "2026-08-31",
      "都民税 均等割",
      "income_taxes_payable",
      BANK,
      17_500,
    );
    await entry("2026-11-30", "売上", BANK, "sales", 34_000_000);
    await entry("2026-11-30", "仕入", "purchases", BANK, 8_000_000);
    await entry("2026-11-30", "家賃", "rent", BANK, 4_000_000);
    await entry(
      "2026-09-10",
      "開店記念レセプション",
      "entertainment",
      BANK,
      8_500_000,
    );
    for (const month of ["2026-07", "2026-08", "2026-09", "2026-10"])
      await entry(`${month}-25`, "役員報酬", "officer_pay", BANK, 500_000);
    await entry("2026-11-25", "役員報酬", "officer_pay", BANK, 700_000);

    const yearTwo = await returnOf(fixture, admin, YEAR_TWO, "corporate");
    expect(yearTwo.state).toBe("ready");
    expect(yearTwo.dueDate).toBe("2027-08-31");
    expect(boxes(yearTwo, "corporate_15")).toMatchObject({
      "1": 8_500_000,
      "3": 8_000_000,
      "4": 8_000_000,
      "5": 500_000,
    });
    expect(boxes(yearTwo, "corporate_4")).toMatchObject({
      "1①": 10_800_000,
      "7①": 200_000,
      "8①": 500_000,
      "43①": 11_500_000,
      "44①": -300_000,
      "52①": 11_200_000,
    });
    expect(boxes(yearTwo, "corporate_7_1")).toMatchObject({
      "1": 11_500_000,
      "3-1": 300_000,
      "4-1": 300_000,
      "5-1": 0,
      "5-合計": 0,
    });
    expect(boxes(yearTwo, "corporate_1")).toMatchObject({
      "1": 11_200_000,
      "74": 8_000_000,
      "76": 3_200_000,
      "77": 1_200_000,
      "79": 742_400,
      "2": 1_942_400,
      "13": 1_942_400,
      "15": 1_942_400,
      "26": 300_000,
      "27": 0,
      "30": 1_942_000,
      "82": 200_026,
      "38": 200_000,
      "40": 200_000,
      "47": 5_000_000,
      "67": 0,
      "59": 0,
    });
    expect(boxes(yearTwo, "corporate_5_2")).toMatchObject({
      "6①": 17_500,
      "6③": 17_500,
      "34": 17_500,
    });
    expect(
      Object.fromEntries(
        yearTwo.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({ corporate: 1_942_400, local_corporate: 200_000, defence: 0 });
    // The reduced rate is on the list of applied special measures.
    expect(boxes(yearTwo, "corporate_special_measures")).toEqual({
      第42条の3の2第1項第1号: 8_000_000,
    });
    const localTwo = await returnOf(fixture, admin, YEAR_TWO, "local");
    expect(boxes(localTwo, "local_tokyo_6")).toMatchObject({
      "①": 1_942_400,
      "⑤": 1_942_000,
      "⑦": 135_940,
      "⑬": 135_900,
      "⑱": 70_000,
      "㉑": 205_900,
      "㉘": 11_200_000,
      "㉙課税標準": 4_000_000,
      "㉙税額": 140_000,
      "㉚課税標準": 4_000_000,
      "㉚税額": 212_000,
      "㉛課税標準": 3_200_000,
      "㉛税額": 224_000,
      "㊵": 576_000,
      "㊻": 576_000,
      "(53)税額": 213_100,
      "(60)": 213_100,
      "(63)": 11_500_000,
      "(69)": 300_000,
      "(70)": 11_200_000,
    });
    expect(
      Object.fromEntries(
        localTwo.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({ inhabitant: 205_900, enterprise: 789_100 });

    writeArtifact("plan-113/books-company-return.json", {
      yearOne: { corporate: yearOne, local: localOne },
      yearTwo: { corporate: yearTwo, local: localTwo },
    });
  },
);

async function returnOf(
  fixture: MemoryFixture,
  person: Member,
  year: string,
  kind: "corporate" | "local",
): Promise<BooksReturnView> {
  const read = await books(
    fixture,
    person,
    "GET",
    `/years/${year}/returns/${kind}`,
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksReturnView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

/** The amount of each box of one form, by its number. */
function boxes(view: BooksReturnView, code: string) {
  const form = view.forms.find((each) => each.code === code);
  if (form === undefined) throw new Error(`No form ${code}`);
  return Object.fromEntries(
    form.boxes
      .filter((each) => each.amount !== null)
      .map((each) => [each.box, each.amount]),
  );
}
