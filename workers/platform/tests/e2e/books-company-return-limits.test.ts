// Plan 113 phases 5 and 6, the second read of the law (14 December 2026):
// the corporate tax return and the Tokyo return of a company with capital of
// ¥20M over its first two business years, through the control routes of the
// Books page. The business year starts in July; the company opens in April
// 2026, so its first year has three months.
//
// The expected numbers are calculated by hand from the law (each rate is a
// row of the rule table with its source):
// - Year 1, a large first year: 400,000,000 − 100,000,000 − 10,000,000 −
//   31,250 (the write-off of the till below, which the close of June posts)
//   = 289,968,750 of income, above ¥1,000M × 3 / 12. The special rate of a
//   small company is 17% in such a year (租税特別措置法 第42条の3の2第1項,
//   第3項): 2,000,000 × 17% = 340,000, and 287,968,000 × 23.2% =
//   66,808,576, so 67,148,576, and 67,148,500 to pay. Local corporate tax:
//   67,148,000 × 10.3% = 6,916,244, so 6,916,200. Defence tax: (67,148,576 −
//   5,000,000 × 3 / 12, so 65,898,000) × 4% = 2,635,920, so 2,635,900.
// - The Tokyo return of year 1 at the excess rates (東京都都税条例, the rate
//   tables of the Tokyo tax office): the corporate tax is above ¥10M × 3 /
//   12, so 67,148,000 × 10.4% = 6,983,392, so 6,983,300. The income is
//   above ¥25M × 3 / 12: 1,000,000 × 3.75% + 1,000,000 × 5.665% (56,650, so
//   56,600) + 287,968,000 × 7.48% (21,540,006, so 21,540,000) = 21,634,100.
//   The special business tax is on the tax at the standard rates
//   (特別法人事業税法 第7条): (35,000 + 53,000 + 20,157,700) × 37% =
//   7,490,909, so 7,490,900.
// - The per-capita tax of capital above ¥10M up to ¥100M, 50 staff or fewer,
//   in the 23 wards only: 180,000 a year (地方税法 第52条, 第312条, 第734条
//   第3項; I表 of the Tokyo guide), 45,000 for three months.
// - A till from before the books, of 5 years on the declining balance (rate
//   0.400, revised rate 0.500, guarantee rate 0.10800), with ¥750,000 of its
//   cost of ¥1,000,000 written off: 250,000 × 0.400 = 100,000 is below
//   1,000,000 × 0.10800 = 108,000, so the year takes the revised rate. In a
//   year of three months, each rate is × 3 / 12, rounded up at the third
//   decimal: 0.100 and 0.125. 別表十六(二) box 25 is the 定率法 rate, 0.100
//   with 0.400 above it, not the revised rate; the limit is 250,000 × 0.125
//   = 31,250 (法人税法施行令 第48条の2, 耐用年数省令 第5条; the guide of the
//   tax agency for 別表十六(二)).
// - Year 2: the books pay the national and the Tokyo taxes of year 1 from the
//   provision, and 20,000,000 of its business tax of 29,125,000. 別表四
//   deducts what the books paid (別表五(二)「35」), and the provision at the
//   year end (別表五(二)「41」) is the balance of 未払法人税等 (別表五(一)
//   「26④」): 9,125,000.
// - Director pay in year 2, for each director (法人税法施行令 第69条第1項
//   第1号イ; 質疑応答事例 法人税 役員給与 03): director A changes from
//   800,000 to 1,000,000 in the month after the window (an item to confirm,
//   no effect) and is paid November in December; director B rises from
//   500,000 to 600,000 in the fifth and the sixth month (100,000 each, not
//   deductible); director C starts in the sixth month (an item, no effect).
//   So 別表四「7①」 is 200,000. The total of the three would give 2,300,000.
// - Year 2 has a loss: 30,000,000 − 6,000,000 − 3,000,000 − 8,900,000 −
//   1,470,000 (the interim taxes) + 1,100,000 + 70,000 + 200,000 −
//   20,000,000 = −8,000,000. Each interim tax comes back: 1,000,000 of
//   corporate tax (別表一「22」), 100,000 of local corporate tax (「42」),
//   70,000 of inhabitant tax (⑯ △) and 300,000 of business tax (㊻ △); the
//   per-capita tax of 180,000 stays due.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { organisationLedger } from "@kiji-kinetics/area-books-contract/server/ledger-access";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";
import { parseBooksYearView } from "@kiji-kinetics/area-books-contract/ui/year-end";

import { writeArtifact } from "./bake-support";
import { books, readReturn, returnBoxes, view } from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

const YEAR_ONE = "2025-07";
const YEAR_TWO = "2026-07";
const BANK = "ordinary_deposits";
const PROVISION = "income_taxes_payable";

/** The text boxes of a form, such as a rate. */
function textBoxes(view: BooksReturnView, code: string) {
  const form = view.forms.find((each) => each.code === code);
  if (form === undefined) throw new Error(`No form ${code}`);
  return Object.fromEntries(
    form.boxes
      .filter((each) => each.text !== null)
      .map((each) => [each.box, each.text]),
  );
}

it(
  "applies the 17% rate and the Tokyo excess rates to a large first year, the per-capita tax of its capital and the 定率法 rate after the switch; then deducts the business tax that the books paid, gives back the interim taxes of a loss year and checks the pay of each director apart",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "limits-admin",
      "admin",
    );
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 7,
      firstMonth: "2026-04",
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 19_750_000 },
        { accountCode: "tools_and_fixtures", side: "debit", amount: 250_000 },
        { accountCode: "capital_stock", side: "credit", amount: 20_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const read = await view(fixture, admin);
    if (read.state !== "set_up") throw new Error("The books are not set up");
    const { booksId } = read.books;
    const ledger = await organisationLedger(
      env,
      fixture.organisationId,
      booksId,
    );
    if (ledger === null) throw new Error("No ledger client");

    // The till from before the books, and a sub-account of 役員報酬 for
    // each director, through Pantry's client of the engine.
    const till = await ledger.addFixedAsset(booksId, {
      requestKey: "limits-till-0001",
      name: "レジスター",
      classCode: "tool_register",
      ruleCode: "declining_balance",
      acquiredOn: "2024-05-01",
      lifeYears: 5,
      terms: {
        method: "declining_balance",
        cost: 1_000_000,
        inUseOn: "2024-05-01",
        ratePerMille: 400,
        revisedRatePerMille: 500,
        guaranteePer100k: 10_800,
        residual: 1,
        shortYearRateDecimals: 3,
        openingAccumulated: 750_000,
      },
      asset: { accountCode: "tools_and_fixtures" },
      expense: { accountCode: "depreciation" },
      credit: { accountCode: "tools_and_fixtures" },
      actor: { kind: "person", id: "limits-admin" },
    });
    expect(till.ok, JSON.stringify(till)).toBe(true);
    for (const director of ["a", "b", "c"]) {
      const added = await ledger.addSubAccount(booksId, {
        accountCode: "officer_pay",
        code: `director-${director}`,
        nameJa: `役員 ${director.toUpperCase()}`,
        nameEn: `Director ${director.toUpperCase()}`,
        role: "other",
      });
      expect(added.ok, JSON.stringify(added)).toBe(true);
    }

    const entry = async (
      bookDate: string,
      memo: string,
      debit: Readonly<{ accountCode: string; subAccountCode?: string }>,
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
            { ...debit, side: "debit", amount },
            { accountCode: credit, side: "credit", amount },
          ],
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    };

    // Year 1: April to June 2026. The close of June posts the taxes.
    await entry(
      "2026-06-30",
      "売上",
      { accountCode: BANK },
      "sales",
      400_000_000,
    );
    await entry(
      "2026-06-30",
      "仕入",
      { accountCode: "purchases" },
      BANK,
      100_000_000,
    );
    await entry(
      "2026-06-30",
      "家賃",
      { accountCode: "rent" },
      BANK,
      10_000_000,
    );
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
    expect(yearOne.state).toBe("ready");
    expect(returnBoxes(yearOne, "corporate_1")).toMatchObject({
      "1": 289_968_750,
      "74": 2_000_000,
      "77": 340_000,
      "76": 287_968_000,
      "79": 66_808_576,
      "2": 67_148_576,
      "15": 67_148_500,
      "82": 6_916_244,
      "40": 6_916_200,
      "47": 1_250_000,
      "67": 65_898_000,
      "59": 2_635_900,
    });
    expect(returnBoxes(yearOne, "corporate_special_measures")).toEqual({
      第42条の3の2第1項第1号: 2_000_000,
    });
    // The provision that the close posted is the sum of the taxes.
    expect(returnBoxes(yearOne, "corporate_4")).toMatchObject({
      "1①": 289_968_750 - 112_853_900,
      "4①": 112_853_900,
      "52①": 289_968_750,
    });
    expect(returnBoxes(yearOne, "corporate_5_1")).toMatchObject({
      "26④": 112_853_900,
      "27④": -76_700_600,
      "29④": -7_028_300,
    });
    expect(returnBoxes(yearOne, "corporate_16_2")).toMatchObject({
      "18-1": 250_000,
      "26-1": 25_000,
      "28-1": 108_000,
      "29-1": 250_000,
      "31-1": 31_250,
      "34-1": 31_250,
      "39-1": 31_250,
      "41-1": 0,
    });
    expect(textBoxes(yearOne, "corporate_16_2")).toMatchObject({
      "25-1": "(0.400) 0.100",
      "27-1": "0.10800",
      "30-1": "0.125",
    });
    const localOne = await readReturn(fixture, admin, YEAR_ONE, "local");
    expect(localOne.state).toBe("ready");
    expect(returnBoxes(localOne, "local_tokyo_6")).toMatchObject({
      "⑤": 67_148_000,
      "⑦": 6_983_392,
      "⑬": 6_983_300,
      "⑯": 6_983_300,
      "⑱": 45_000,
      "⑳": 45_000,
      "㉑": 7_028_300,
      "㉙税額": 37_500,
      "㉚税額": 56_600,
      "㉛税額": 21_540_000,
      "㊵": 21_634_100,
      "㊻": 21_634_100,
      "(53)課税標準": 20_245_700,
      "(53)税額": 7_490_900,
      "(60)": 7_490_900,
    });
    expect(
      Object.fromEntries(
        localOne.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({ inhabitant: 7_028_300, enterprise: 29_125_000 });

    // Year 2, from July 2026: the books pay the taxes of year 1 from the
    // provision, but only 20,000,000 of the business tax.
    await entry(
      "2026-08-31",
      "法人税等",
      { accountCode: PROVISION },
      BANK,
      76_700_600,
    );
    await entry(
      "2026-08-31",
      "法人都民税",
      { accountCode: PROVISION },
      BANK,
      7_028_300,
    );
    await entry(
      "2026-08-31",
      "法人事業税・特別法人事業税（一部）",
      { accountCode: PROVISION },
      BANK,
      20_000_000,
    );
    await entry(
      "2026-11-30",
      "売上",
      { accountCode: BANK },
      "sales",
      30_000_000,
    );
    await entry(
      "2026-11-30",
      "仕入",
      { accountCode: "purchases" },
      BANK,
      6_000_000,
    );
    await entry("2026-11-30", "家賃", { accountCode: "rent" }, BANK, 3_000_000);
    // The interim taxes that the facts below name, booked on 法人税等.
    await entry(
      "2026-12-01",
      "中間申告分の法人税等",
      { accountCode: "income_taxes" },
      BANK,
      1_470_000,
    );
    const pay = (month: string, director: string, amount: number) =>
      entry(
        `${month}-25`,
        `役員報酬 ${director}`,
        { accountCode: "officer_pay", subAccountCode: `director-${director}` },
        BANK,
        amount,
      );
    for (const month of ["2026-07", "2026-08", "2026-09"])
      await pay(month, "a", 800_000);
    await pay("2026-10", "a", 1_000_000);
    await pay("2026-12", "a", 2_000_000);
    for (const month of ["2026-07", "2026-08", "2026-09", "2026-10"])
      await pay(month, "b", 500_000);
    for (const month of ["2026-11", "2026-12"]) await pay(month, "b", 600_000);
    await pay("2026-12", "c", 300_000);
    const facts = await books(
      fixture,
      admin,
      "POST",
      `/years/${YEAR_TWO}/facts`,
      {
        corporate: {
          interimCorporate: 1_000_000,
          interimLocalCorporate: 100_000,
          interimDefence: 0,
          interimInhabitant: 70_000,
          interimEnterprise: 300_000,
        },
      },
    );
    expect(facts.status, JSON.stringify(facts.body)).toBe(200);

    const yearView = await books(fixture, admin, "GET", `/years/${YEAR_TWO}`);
    const year = parseBooksYearView(yearView.body);
    if (!year.ok) throw new Error(JSON.stringify(yearView.body));
    expect(
      year.value.checks
        .filter((each) => each.check === "director_pay")
        .map((each) => [each.key, each.amount, each.limit, each.incomeEffect]),
    ).toEqual([
      ["2026-10 director-a", 1_000_000, 800_000, null],
      ["2026-11 director-b", 600_000, 500_000, 100_000],
      ["2026-12 director-b", 600_000, 500_000, 100_000],
      ["2026-12 director-c", 300_000, null, null],
    ]);

    const yearTwo = await readReturn(fixture, admin, YEAR_TWO, "corporate");
    expect(yearTwo.state).toBe("ready");
    expect(returnBoxes(yearTwo, "corporate_4")).toMatchObject({
      "1①": 10_630_000,
      "2①": 1_100_000,
      "3①": 70_000,
      "7①": 200_000,
      "11①": 1_370_000,
      "13①": 20_000_000,
      "22①": 20_000_000,
      "52①": -8_000_000,
    });
    expect(returnBoxes(yearTwo, "corporate_1")).toMatchObject({
      "1": -8_000_000,
      "13": 0,
      "14": 1_000_000,
      "15": 0,
      "22": 1_000_000,
      "24": 1_000_000,
      "27": 8_000_000,
      "39": 100_000,
      "40": 0,
      "42": 100_000,
      "43": 100_000,
      "59": 0,
    });
    expect(
      Object.fromEntries(
        yearTwo.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({ corporate: -1_000_000, local_corporate: -100_000, defence: 0 });
    expect(returnBoxes(yearTwo, "corporate_5_1")).toMatchObject({
      "26④": 9_125_000,
      "27①": -76_700_600,
      "27②": -77_800_600,
      "27③確定": 1_100_000,
      "27④": 1_100_000,
      "29①": -7_028_300,
      "29③確定": -110_000,
      "29④": -110_000,
    });
    expect(returnBoxes(yearTwo, "corporate_5_2")).toMatchObject({
      "1③": 76_700_600,
      "1⑥": 0,
      "4②": -1_100_000,
      "9②": 110_000,
      "16②": 29_125_000,
      "16③": 20_000_000,
      "16⑥": 9_125_000,
      "34": 83_728_900,
      "35": 20_000_000,
      "40": 103_728_900,
      "41": 9_125_000,
    });
    const localTwo = await readReturn(fixture, admin, YEAR_TWO, "local");
    expect(returnBoxes(localTwo, "local_tokyo_6")).toMatchObject({
      "⑬": 0,
      "⑭": 70_000,
      "⑯": -70_000,
      "⑱": 180_000,
      "⑳": 180_000,
      "㉑": 180_000,
      "㊵": 0,
      "㊹": 300_000,
      "㊻": -300_000,
      "(60)": 0,
      "(72)": 370_000,
    });
    expect(
      Object.fromEntries(
        localTwo.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({ inhabitant: 110_000, enterprise: -300_000 });

    writeArtifact("plan-113/books-company-return-limits.json", {
      yearOne: { corporate: yearOne, local: localOne },
      yearTwo: {
        checks: year.value.checks,
        corporate: yearTwo,
        local: localTwo,
      },
    });
  },
);
