// Plan 113 phase 9: the return of a sole proprietor with a blue return, for
// the last calendar year, through the control routes of the Books page. The
// write-off of an oven posts after the year ended, so the year is the year
// before today.
//
// The expected numbers are calculated by hand from the form and its guide
// (所得税青色申告決算書（一般用）, 令和5年分以降用; 令和7年分 青色申告決算書
// （一般用）の書き方), read on 14 December 2026:
// - ① sales 7,000,000 + 雑収入 50,000 = 7,050,000. The bank interest of 1,000
//   is 利子所得, taxed at the bank: it is not business income, and the
//   balance sheet shows it in 事業主借.
// - ③ purchases 1,000,000, ⑤ closing stock 100,000: ⑥ 900,000, ⑦ 6,150,000.
// - The oven: 1,200,000 on the straight line of 10 years (0.100), in use
//   from April: 1,200,000 × 0.100 × 9 / 12 = 90,000 (所得税法施行令 第120条の2,
//   第132条; a sole proprietor writes off by the straight line).
// - Expenses: rent 1,200,000, utilities 240,000, supplies 200,000 (paid by
//   the owner: 事業主借), the oven 90,000, and on the free lines 支払手数料
//   30,000 and 会議費 20,000; 雑費 10,000. ㉜ 1,790,000; ㉝ = ㊸ 4,360,000.
// - The blue deduction of an e-Tax return is 650,000: ㊺ 3,710,000. On paper
//   it is 550,000 to the return of 2026 and 100,000 from 2027.
// - Business tax: (4,360,000 − 2,900,000) × 5% = 73,000 (地方税法 第72条の
//   49の14, 第72条の49の17).
// - The balance sheet balances: 7,561,000 on each side.
import { expect, it } from "vitest";
import {
  ledgerLocalDate,
  parseLedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { books, readReturn, returnBoxes } from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

const BANK = "ordinary_deposits";

it(
  "gives the blue return statements and the business values of the income return of a sole proprietor, with the blue deduction of the way that the return goes in",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "sole-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "sole-register",
      "operator",
    );
    const calendarYear =
      Number(
        ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo").slice(0, 4),
      ) - 1;
    const year = `${calendarYear}-01`;
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "sole_proprietor",
      businessYearStartMonth: 1,
      firstMonth: year,
      taxMethod: "exempt",
      openingMemo: "開始残高",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 3_000_000 },
        { accountCode: "owner_capital", side: "credit", amount: 3_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const entry = async (
      day: string,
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
          bookDate: `${calendarYear}-${day}`,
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
    await entry("01-31", "売上", BANK, "sales", 800_000);
    await entry("06-30", "売上", BANK, "sales", 1_200_000);
    await entry("12-28", "売上", BANK, "sales", 5_000_000);
    await entry("12-28", "雑収入", BANK, "miscellaneous_income", 50_000);
    await entry("12-28", "受取利息", BANK, "interest_income", 1_000);
    await entry("03-10", "仕入", "purchases", BANK, 600_000);
    await entry("09-10", "仕入", "purchases", BANK, 400_000);
    await entry(
      "12-31",
      "期末棚卸",
      "raw_materials",
      "closing_inventory",
      100_000,
    );
    await entry("12-25", "家賃", "rent", BANK, 1_200_000);
    await entry("12-25", "水道光熱費", "utilities", BANK, 240_000);
    await entry("12-25", "振込手数料", "fees", BANK, 30_000);
    await entry("12-25", "打合せ", "meetings", BANK, 20_000);
    await entry("12-25", "雑費", "miscellaneous", BANK, 10_000);
    await entry("12-20", "生活費", "owner_drawings", BANK, 500_000);
    await entry("05-15", "消耗品", "supplies", "owner_contributions", 200_000);
    const ovenEntry = await entry(
      "04-01",
      "オーブン",
      "machinery",
      BANK,
      1_200_000,
    );
    const oven = await books(
      fixture,
      admin,
      "POST",
      "/assets",
      {
        name: "オーブン",
        classCode: "machinery_food_production",
        rule: "straight_line",
        cost: 1_200_000,
        acquiredOn: `${calendarYear}-04-01`,
        inUseOn: `${calendarYear}-04-01`,
        sourceEntryId: ovenEntry,
      },
      crypto.randomUUID(),
    );
    expect(oven.status, JSON.stringify(oven.body)).toBe(200);
    const ovenAsset = parseLedgerFixedAsset(oven.body);
    expect(ovenAsset.ok && ovenAsset.value.terms).toMatchObject({
      method: "straight_line",
      ratePerMille: 100,
    });
    const writeOff = await books(
      fixture,
      admin,
      "POST",
      `/years/${year}/write-off`,
      {},
    );
    expect(writeOff.status, JSON.stringify(writeOff.body)).toBe(200);

    const income = await readReturn(fixture, admin, year, "income");
    expect(income).toMatchObject({
      kind: "income_tax",
      state: "ready",
      dueDate: `${calendarYear + 1}-03-15`,
      totals: [{ code: "sole_business_tax", amount: 73_000 }],
    });
    const statements = returnBoxes(income, "sole_blue_statements");
    expect(statements).toMatchObject({
      "①": 7_050_000,
      "②": 0,
      "③": 1_000_000,
      "④": 1_000_000,
      "⑤": 100_000,
      "⑥": 900_000,
      "⑦": 6_150_000,
      "⑩": 240_000,
      "⑰": 200_000,
      "⑱": 90_000,
      "㉓": 1_200_000,
      "㉕": 30_000,
      "㉖": 20_000,
      "㉛": 10_000,
      "㉜": 1_790_000,
      "㉝": 4_360_000,
      "㊸": 4_360_000,
      "㊹": 650_000,
      "㊺": 3_710_000,
      売上1月: 800_000,
      売上6月: 1_200_000,
      売上12月: 5_000_000,
      雑収入: 50_000,
      売上計: 7_050_000,
      仕入3月: 600_000,
      仕入9月: 400_000,
      仕入計: 1_000_000,
      "控除⑦": 4_360_000,
      "控除⑨": 650_000,
      "イ-1": 1_200_000,
      "ホ-1": 90_000,
      "リ-1": 90_000,
      "ヌ-1": 1_110_000,
      "リ-計": 90_000,
      その他の預金期首: 3_000_000,
      その他の預金期末: 5_851_000,
      棚卸資産期末: 100_000,
      機械装置期末: 1_200_000,
      資産1期末: -90_000,
      事業主貸期末: 500_000,
      資産合計期首: 3_000_000,
      資産合計期末: 7_561_000,
      事業主借期末: 201_000,
      元入金期首: 3_000_000,
      元入金期末: 3_000_000,
      控除前所得期末: 4_360_000,
      負債合計期首: 3_000_000,
      負債合計期末: 7_561_000,
    });
    const form = income.forms.find(
      (each) => each.code === "sole_blue_statements",
    );
    const text = (box: string) =>
      form?.boxes.find((each) => each.box === box)?.text;
    expect([text("㉕科目"), text("㉖科目"), text("資産1科目")]).toEqual([
      "支払手数料",
      "会議費",
      "減価償却累計額",
    ]);
    expect([
      text("償却方法-1"),
      text("耐用年数-1"),
      text("ハ-1"),
      text("ニ-1"),
    ]).toEqual(["定額法", "10", "0.100", "9"]);
    expect(returnBoxes(income, "sole_income_return")).toEqual({
      ア: 7_050_000,
      "①": 3_710_000,
    });

    // A paper return gets the smaller deduction of its year.
    const paper = await books(fixture, admin, "POST", `/years/${year}/facts`, {
      sole: { route: "paper" },
    });
    expect(paper.status, JSON.stringify(paper.body)).toBe(200);
    const onPaper = await readReturn(fixture, admin, year, "income");
    const paperDeduction = calendarYear <= 2026 ? 550_000 : 100_000;
    expect(returnBoxes(onPaper, "sole_blue_statements")).toMatchObject({
      "㊹": paperDeduction,
      "㊺": 4_360_000 - paperDeduction,
    });
    // An exempt shop has no consumption tax entry: the year end posts nothing.
    const taxEntries = await books(
      fixture,
      admin,
      "POST",
      `/years/${year}/tax-entries`,
      {},
      crypto.randomUUID(),
    );
    expect(taxEntries.status, JSON.stringify(taxEntries.body)).toBe(200);
    expect(taxEntries.body).toEqual({ year, posted: 0 });
    // The list of dates has the income return; an exempt shop has no
    // consumption tax return.
    const dates = await books(fixture, admin, "GET", "/dates");
    expect(dates.status, JSON.stringify(dates.body)).toBe(200);
    const codes = (dates.body as { dates: { code: string }[] }).dates.map(
      (each) => each.code,
    );
    expect(codes).toContain("income_return");
    expect(codes).not.toContain("sole_consumption_return");
    // An operator reads no return.
    expect(
      (await books(fixture, operator, "GET", `/years/${year}/returns/income`))
        .status,
    ).toBe(404);

    writeArtifact("plan-113/books-sole-return.json", {
      eFiling: income,
      paper: onPaper,
    });
  },
);
