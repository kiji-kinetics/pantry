// Plan 113 phase 9: the return of a sole proprietor with a blue return for
// the calendar year 2025, through the control routes of the Books page. Two
// shops: one whose books start on 1 January with a workbench from 2018, and
// one that opened on 1 July. The year 2025 has ended, so its write-off posts.
//
// The expected numbers are calculated by hand from the form and its guide
// (所得税青色申告決算書（一般用）, 令和5年分以降用; 令和7年分 青色申告決算書
// （一般用）の書き方, https://www.nta.go.jp/taxes/shiraberu/shinkoku/tebiki/
// 2025/pdf/037.pdf; 令和7年分 青色申告の決算の手引き（一般用）, 025.pdf of the
// same folder) and the law at e-Gov, read on 14 December 2026.
//
// Shop A, books from 1 January 2025:
// - The workbench (ステンレス作業台, その他の家具 金属製, 15 years) was bought
//   on 20 March 2018 (平成30年3月) and used from April. The owner filed for
//   定率法 (200%: rate 0.133, revised 0.143, guarantee 0.04565). By year:
//   2018 1,000,000 × 0.133 × 9/12 = 99,750 (所得税法施行令 第132条); 2019
//   119,733; 2020 103,808; 2021 90,002; 2022 78,032; 2023 67,653; 2024
//   58,655. So 617,633 before the books, and the opening entry has it on
//   減価償却累計額. 2025: 382,367 × 0.133 = 50,854, above the guarantee
//   1,000,000 × 0.04565 = 45,650. Page 3: ロ is 382,367, the book value at
//   the end of 2024 (the guide, page 4), not the cost; ヌ 331,513.
// - The oven: 1,200,000, bought on 20 March (取得年月 令和7年3月), used from
//   1 April, 定額法 10 years (0.100): 1,200,000 × 0.100 × 9 / 12 = 90,000.
// - Bread for the household, 30,000 at cost (事業主貸 / 他勘定振替高): revenue
//   (所得税法 第39条; the 手引き, page 2) in ① and 家事消費等. Samples for an
//   event, 20,000 at cost (広告宣伝費 / 他勘定振替高): out of ③.
// - ① 7,000,000 + 30,000 + 50,000 = 7,080,000. The bank interest of 1,000 is
//   利子所得: the balance sheet shows it in 事業主借. ③ 1,000,000 − 20,000 =
//   980,000; ⑤ 100,000; ⑥ 880,000; ⑦ 6,200,000.
// - Expenses: ⑩ 240,000, ⑬ 20,000, ⑰ 200,000, ⑱ 50,854 + 90,000 = 140,854,
//   ㉓ 1,200,000, ㉕ 支払手数料 30,000, ㉖ 会議費 20,000, ㉛ 10,000: ㉜
//   1,860,854; ㉝ = ㊸ 4,339,146. e-Tax: ㊹ 650,000, ㊺ 3,689,146.
// - Business tax: 4,339,146 − 2,900,000 = 1,439,146, to 1,439,000, × 5% =
//   71,950, to 71,900 (地方税法 第72条の49の14, 第72条の49の17, 第20条の4の2).
// - The balance sheet at book value (the example of the guide, page 6): at
//   the start 3,000,000 + 382,367 = 3,382,367 = 元入金; at the end 5,851,000
//   + 100,000 + 1,110,000 + 331,513 + 事業主貸 530,000 = 7,922,513 = 事業主借
//   201,000 + 3,382,367 + 4,339,146.
//
// Shop B opened on 1 July 2025; the books start that month:
// - The opening entry: the bank 2,000,000 and 開業費 300,000 that the owner
//   paid, against 元入金 2,000,000 and 事業主借 300,000. 元入金 is the assets
//   less the debts at the start (the note of the form): 2,300,000.
// - An oven of 600,000 from July: 600,000 × 0.100 × 6/12 = 30,000. ハ is the
//   rate of a whole year, 0.100, and ニ is 6.
// - ① 4,000,000; ③ 500,000; ⑰ 50,000, ⑱ 30,000, ㉓ 600,000: ㊸ 2,820,000.
// - Business tax for 6 months: 2,820,000 − 2,900,000 × 6/12 = 1,370,000, ×
//   5% = 68,500.
// - At the end: 4,000,000 + 570,000 + 300,000 + 事業主貸 300,000 = 5,170,000
//   = 事業主借 50,000 + 2,300,000 + 2,820,000.
import { expect, it } from "vitest";
import { parseLedgerFixedAsset } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import {
  addEngineAsset,
  books,
  readReturn,
  returnBoxes,
  returnTexts,
} from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

const BANK = "ordinary_deposits";
const YEAR = "2025-01";
const STATEMENTS = "sole_blue_statements";
/** 減価償却費の計算, page 3 of the statements, a form of its own. */
const PAGE_3 = "青色申告決算書 3ページ";

type Line = Readonly<{
  accountCode: string;
  side: "debit" | "credit";
  amount: number;
}>;

/** A sole proprietor's books from `firstMonth`, with an admin. */
async function soleShop(firstMonth: string, openingLines: readonly Line[]) {
  const fixture = await installMemoryFixture();
  const admin = await joinMember(fixture.organisationId, "sole-admin", "admin");
  const setUp = await books(fixture, fixture.author, "POST", "/setup", {
    form: "sole_proprietor",
    businessYearStartMonth: 1,
    firstMonth,
    taxMethod: "exempt",
    openingMemo: "開始残高",
    openingLines,
  });
  expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
  /** One entry of two lines; the answer is its id. */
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
        bookDate: `2025-${day}`,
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
  return { fixture, admin, entry };
}

type SoleShop = Awaited<ReturnType<typeof soleShop>>;

/** An oven from the bank, on the straight line of the asset route. */
async function buyOven(
  shop: SoleShop,
  cost: number,
  acquiredOn: string,
  inUseOn: string,
): Promise<void> {
  const purchase = await shop.entry(
    acquiredOn.slice(5),
    "オーブン",
    "machinery",
    BANK,
    cost,
  );
  const oven = await books(
    shop.fixture,
    shop.admin,
    "POST",
    "/assets",
    {
      name: "オーブン",
      classCode: "machinery_food_production",
      rule: "straight_line",
      cost,
      acquiredOn,
      inUseOn,
      sourceEntryId: purchase,
    },
    crypto.randomUUID(),
  );
  expect(oven.status, JSON.stringify(oven.body)).toBe(200);
  const asset = parseLedgerFixedAsset(oven.body);
  expect(asset.ok && asset.value.terms).toMatchObject({
    method: "straight_line",
    ratePerMille: 100,
  });
}

/** The write-off of 2025, which has ended. */
async function writeOff(shop: SoleShop): Promise<void> {
  const posted = await books(
    shop.fixture,
    shop.admin,
    "POST",
    `/years/${YEAR}/write-off`,
    {},
  );
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
}

it(
  "gives the blue return statements with each asset at its book value, the household use as revenue and the balance sheet that balances, also for books that start in July",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // Shop A: books from 1 January, with the workbench of 2018.
    const a = await soleShop(YEAR, [
      { accountCode: BANK, side: "debit", amount: 3_000_000 },
      { accountCode: "tools_and_fixtures", side: "debit", amount: 1_000_000 },
      {
        accountCode: "accumulated_depreciation",
        side: "credit",
        amount: 617_633,
      },
      { accountCode: "owner_capital", side: "credit", amount: 3_382_367 },
    ]);
    await addEngineAsset(a.fixture, a.admin, {
      name: "ステンレス作業台",
      classCode: "tool_furniture_metal",
      ruleCode: "declining_balance",
      acquiredOn: "2018-03-20",
      lifeYears: 15,
      terms: {
        method: "declining_balance",
        cost: 1_000_000,
        inUseOn: "2018-04-01",
        ratePerMille: 133,
        revisedRatePerMille: 143,
        guaranteePer100k: 4_565,
        residual: 1,
        openingAccumulated: 617_633,
      },
      asset: { accountCode: "tools_and_fixtures" },
      expense: { accountCode: "depreciation" },
      credit: { accountCode: "accumulated_depreciation" },
    });
    const operator = await joinMember(
      a.fixture.organisationId,
      "sole-register",
      "operator",
    );
    await a.entry("01-31", "売上", BANK, "sales", 800_000);
    await a.entry("06-30", "売上", BANK, "sales", 1_200_000);
    await a.entry("12-28", "売上", BANK, "sales", 5_000_000);
    await a.entry("12-28", "雑収入", BANK, "miscellaneous_income", 50_000);
    await a.entry("12-28", "受取利息", BANK, "interest_income", 1_000);
    await a.entry("03-10", "仕入", "purchases", BANK, 600_000);
    await a.entry("09-10", "仕入", "purchases", BANK, 400_000);
    await a.entry(
      "12-31",
      "期末棚卸",
      "raw_materials",
      "closing_inventory",
      100_000,
    );
    await a.entry("12-25", "家賃", "rent", BANK, 1_200_000);
    await a.entry("12-25", "水道光熱費", "utilities", BANK, 240_000);
    await a.entry("12-25", "振込手数料", "fees", BANK, 30_000);
    await a.entry("12-25", "打合せ", "meetings", BANK, 20_000);
    await a.entry("12-25", "雑費", "miscellaneous", BANK, 10_000);
    await a.entry("12-20", "生活費", "owner_drawings", BANK, 500_000);
    await a.entry(
      "05-15",
      "消耗品",
      "supplies",
      "owner_contributions",
      200_000,
    );
    await a.entry(
      "12-31",
      "家事消費（パン）",
      "owner_drawings",
      "transfers_to_other_accounts",
      30_000,
    );
    await a.entry(
      "11-15",
      "試食用のパン",
      "advertising",
      "transfers_to_other_accounts",
      20_000,
    );
    await buyOven(a, 1_200_000, "2025-03-20", "2025-04-01");
    await writeOff(a);

    const income = await readReturn(a.fixture, a.admin, YEAR, "income");
    expect(income).toMatchObject({
      kind: "income_tax",
      state: "ready",
      dueDate: "2026-03-15",
      totals: [{ code: "sole_business_tax", amount: 71_900 }],
    });
    expect(returnBoxes(income, STATEMENTS)).toMatchObject({
      "①": 7_080_000,
      "②": 0,
      "③": 980_000,
      "④": 980_000,
      "⑤": 100_000,
      "⑥": 880_000,
      "⑦": 6_200_000,
      "⑩": 240_000,
      "⑬": 20_000,
      "⑰": 200_000,
      "⑱": 140_854,
      "㉓": 1_200_000,
      "㉕": 30_000,
      "㉖": 20_000,
      "㉛": 10_000,
      "㉜": 1_860_854,
      "㉝": 4_339_146,
      "㊸": 4_339_146,
      "㊹": 650_000,
      "㊺": 3_689_146,
      売上1月: 800_000,
      売上6月: 1_200_000,
      売上12月: 5_000_000,
      家事消費等: 30_000,
      雑収入: 50_000,
      売上計: 7_080_000,
      仕入3月: 600_000,
      仕入9月: 400_000,
      仕入計: 1_000_000,
      "控除⑦": 4_339_146,
      "控除⑨": 650_000,
      その他の預金期首: 3_000_000,
      その他の預金期末: 5_851_000,
      棚卸資産期末: 100_000,
      機械装置期首: 0,
      機械装置期末: 1_110_000,
      工具器具備品期首: 382_367,
      工具器具備品期末: 331_513,
      資産1期首: 0,
      資産1期末: 0,
      事業主貸期末: 530_000,
      資産合計期首: 3_382_367,
      資産合計期末: 7_922_513,
      事業主借期末: 201_000,
      元入金期首: 3_382_367,
      元入金期末: 3_382_367,
      控除前所得期末: 4_339_146,
      負債合計期首: 3_382_367,
      負債合計期末: 7_922_513,
    });
    expect(returnTexts(income, STATEMENTS)).toMatchObject({
      期間: "令和7年1月1日～令和7年12月31日",
      "㉕科目": "支払手数料",
      "㉖科目": "会議費",
      資産1科目: "",
    });
    expect(returnBoxes(income, STATEMENTS, PAGE_3)).toEqual({
      "イ-1": 1_000_000,
      "イ保証-1": 45_650,
      "ロ-1": 382_367,
      "ホ-1": 50_854,
      "ト-1": 50_854,
      "リ-1": 50_854,
      "ヌ-1": 331_513,
      "イ-2": 1_200_000,
      "ロ-2": 1_200_000,
      "ホ-2": 90_000,
      "ト-2": 90_000,
      "リ-2": 90_000,
      "ヌ-2": 1_110_000,
      "ホ-計": 140_854,
      "ト-計": 140_854,
      "リ-計": 140_854,
      "ヌ-計": 1_441_513,
    });
    expect(returnTexts(income, STATEMENTS, PAGE_3)).toEqual({
      "名称-1": "ステンレス作業台",
      "取得年月-1": "平成30年3月",
      "償却方法-1": "定率法",
      "耐用年数-1": "15",
      "ハ-1": "0.133",
      "ニ-1": "12",
      "チ-1": "100",
      "名称-2": "オーブン",
      "取得年月-2": "令和7年3月",
      "償却方法-2": "定額法",
      "耐用年数-2": "10",
      "ハ-2": "0.100",
      "ニ-2": "9",
      "チ-2": "100",
    });
    expect(returnBoxes(income, "sole_income_return")).toEqual({
      ア: 7_080_000,
      "①": 3_689_146,
    });

    // A paper return of 2025 gets the deduction of 550,000.
    const paper = await books(
      a.fixture,
      a.admin,
      "POST",
      `/years/${YEAR}/facts`,
      { sole: { route: "paper" } },
    );
    expect(paper.status, JSON.stringify(paper.body)).toBe(200);
    const onPaper = await readReturn(a.fixture, a.admin, YEAR, "income");
    expect(returnBoxes(onPaper, STATEMENTS)).toMatchObject({
      "㊹": 550_000,
      "㊺": 3_789_146,
    });
    // An exempt shop has no consumption tax entry: the year end posts nothing.
    const taxEntries = await books(
      a.fixture,
      a.admin,
      "POST",
      `/years/${YEAR}/tax-entries`,
      {},
      crypto.randomUUID(),
    );
    expect(taxEntries.status, JSON.stringify(taxEntries.body)).toBe(200);
    expect(taxEntries.body).toEqual({ year: YEAR, posted: 0 });
    // The list of dates has the income return; an exempt shop has no
    // consumption tax return.
    const dates = await books(a.fixture, a.admin, "GET", "/dates");
    expect(dates.status, JSON.stringify(dates.body)).toBe(200);
    const codes = (dates.body as { dates: { code: string }[] }).dates.map(
      (each) => each.code,
    );
    expect(codes).toContain("income_return");
    expect(codes).not.toContain("sole_consumption_return");
    // An operator reads no return.
    expect(
      (await books(a.fixture, operator, "GET", `/years/${YEAR}/returns/income`))
        .status,
    ).toBe(404);

    // Shop B: opened on 1 July 2025, with 開業費 that the owner paid.
    const b = await soleShop("2025-07", [
      { accountCode: BANK, side: "debit", amount: 2_000_000 },
      { accountCode: "opening_costs", side: "debit", amount: 300_000 },
      { accountCode: "owner_capital", side: "credit", amount: 2_000_000 },
      { accountCode: "owner_contributions", side: "credit", amount: 300_000 },
    ]);
    await buyOven(b, 600_000, "2025-07-01", "2025-07-01");
    await b.entry("09-30", "売上", BANK, "sales", 4_000_000);
    await b.entry("12-20", "仕入", "purchases", BANK, 500_000);
    await b.entry("12-25", "家賃", "rent", BANK, 600_000);
    await b.entry("12-20", "生活費", "owner_drawings", BANK, 300_000);
    await b.entry("10-10", "消耗品", "supplies", "owner_contributions", 50_000);
    await writeOff(b);
    const opened = await readReturn(b.fixture, b.admin, YEAR, "income");
    expect(opened).toMatchObject({
      state: "ready",
      totals: [{ code: "sole_business_tax", amount: 68_500 }],
    });
    expect(returnBoxes(opened, STATEMENTS)).toMatchObject({
      "①": 4_000_000,
      "⑦": 3_500_000,
      "⑱": 30_000,
      "㊸": 2_820_000,
      その他の預金期首: 2_000_000,
      その他の預金期末: 4_000_000,
      機械装置期末: 570_000,
      資産1期首: 300_000,
      資産1期末: 300_000,
      事業主貸期末: 300_000,
      資産合計期首: 2_300_000,
      資産合計期末: 5_170_000,
      事業主借期末: 50_000,
      元入金期首: 2_300_000,
      元入金期末: 2_300_000,
      負債合計期首: 2_300_000,
      負債合計期末: 5_170_000,
    });
    expect(returnTexts(opened, STATEMENTS)).toMatchObject({
      期間: "令和7年7月1日～令和7年12月31日",
      資産1科目: "開業費",
    });
    expect(returnBoxes(opened, STATEMENTS, PAGE_3)).toMatchObject({
      "ロ-1": 600_000,
      "ホ-1": 30_000,
      "ヌ-1": 570_000,
    });
    expect(returnTexts(opened, STATEMENTS, PAGE_3)).toMatchObject({
      "取得年月-1": "令和7年7月",
      "ハ-1": "0.100",
      "ニ-1": "6",
    });

    await writeArtifact("plan-113/books-sole-return.json", {
      eFiling: income,
      paper: onPaper,
      openedInJuly: opened,
    });
  },
);
