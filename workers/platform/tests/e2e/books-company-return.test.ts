import { expect, it } from "vitest";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import { parseBooksYearView } from "@kiji-kinetics/area-books-contract/ui/year-end";

import { writeArtifact } from "./bake-support";
import { books, readReturn, returnBoxes } from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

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

    await entry("2026-06-30", "売上", BANK, "sales", 3_000_000);
    await entry("2026-06-30", "家賃", "rent", BANK, 2_400_000);
    for (const month of ["2026-04", "2026-05", "2026-06"])
      await entry(`${month}-25`, "役員報酬", "officer_pay", BANK, 300_000);

    const before = await readReturn(fixture, admin, YEAR_ONE, "corporate");
    expect(before.state).toBe("ready");
    expect(returnBoxes(before, "corporate_4")).toMatchObject({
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
    const yearOne = await readReturn(fixture, admin, YEAR_ONE, "corporate");
    expect(yearOne.dueDate).toBe("2026-08-31");
    expect(returnBoxes(yearOne, "corporate_4")).toMatchObject({
      "1①": -317_500,
      "4①": 17_500,
      "11①": 17_500,
      "43①": -300_000,
      "44①": 0,
      "52①": -300_000,
    });
    expect(returnBoxes(yearOne, "corporate_1")).toMatchObject({
      "1": -300_000,
      "2": 0,
      "15": 0,
      "27": 300_000,
      "40": 0,
      "59": 0,
    });
    expect(returnBoxes(yearOne, "corporate_7_1")).toMatchObject({
      "当期分-欠損金額": 300_000,
      "5-合計": 300_000,
    });
    expect(returnBoxes(yearOne, "corporate_5_1")).toMatchObject({
      "25④": -317_500,
      "26④": 17_500,
      "29④": -17_500,
      "31④": -317_500,
      "32④": 10_000_000,
    });
    const localOne = await readReturn(fixture, admin, YEAR_ONE, "local");
    expect(returnBoxes(localOne, "local_tokyo_6")).toMatchObject({
      "㊵": 0,
      "⑬": 0,
      "⑱": 17_500,
      "㉑": 17_500,
    });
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

    const yearTwo = await readReturn(fixture, admin, YEAR_TWO, "corporate");
    expect(yearTwo.state).toBe("ready");
    expect(yearTwo.dueDate).toBe("2027-08-31");
    expect(returnBoxes(yearTwo, "corporate_15")).toMatchObject({
      "1": 8_500_000,
      "3": 8_000_000,
      "4": 8_000_000,
      "5": 500_000,
    });
    expect(returnBoxes(yearTwo, "corporate_4")).toMatchObject({
      "1①": 10_800_000,
      "7①": 200_000,
      "8①": 500_000,
      "43①": 11_500_000,
      "44①": -300_000,
      "52①": 11_200_000,
    });
    expect(returnBoxes(yearTwo, "corporate_7_1")).toMatchObject({
      "1": 11_500_000,
      "3-1": 300_000,
      "4-1": 300_000,
      "5-1": 0,
      "5-合計": 0,
    });
    expect(returnBoxes(yearTwo, "corporate_1")).toMatchObject({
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
    expect(returnBoxes(yearTwo, "corporate_5_2")).toMatchObject({
      "6①": 17_500,
      "6③": 17_500,
      "34": 17_500,
    });
    expect(
      Object.fromEntries(
        yearTwo.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({ corporate: 1_942_400, local_corporate: 200_000, defence: 0 });
    expect(returnBoxes(yearTwo, "corporate_special_measures")).toEqual({
      第42条の3の2第1項第1号: 8_000_000,
    });
    const localTwo = await readReturn(fixture, admin, YEAR_TWO, "local");
    expect(returnBoxes(localTwo, "local_tokyo_6")).toMatchObject({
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
