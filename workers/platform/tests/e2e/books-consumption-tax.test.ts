// Plan 113 phase 4 (proof 3): the consumption tax return, through the
// control routes of the Books page. The expected numbers are the two worked
// examples of the tax agency (国税庁), read on 13 December 2026:
// - 「法人用 消費税及び地方消費税の申告書（一般用）の書き方」（令和8年11月）,
//   https://www.nta.go.jp/publication/pamph/shohi/kaisei/yoshiki/pdf/202411_01.pdf:
//   sales at 6.24% and 7.8%, returns, an export sale, a non-taxable sale,
//   purchases with and with no qualified invoice before and after 1 October
//   2026 (80% and 70% of the tax count), a bad debt and interim tax;
// - 「（簡易課税用）の書き方」, …/202411_02.pdf: two kinds of business, where
//   the second kind has more than 75% of the sales.
// The guides use the calendar year 2026. The journey books the same amounts
// in a business year from April 2026: the same rates and the same two steps
// of the transition rule hold in it, and the rule table starts there. A
// third shop is exempt and has no return.
//
// The second test proves three fixes with cases calculated by hand from the
// law and the forms, read on 14 December 2026 (the steps are at each case):
// box ③ of 第一表, the 75% rule of the simplified method with no sales in
// all, and the special rule of a small invoice issuer (2割特例 and 3割特例),
// with the worked example of 「2割特例用 消費税及び地方消費税の確定申告の
// 手引き」, https://www.nta.go.jp/publication/pamph/pdf/0023008-043.pdf.
//
// A later test proves the return of a period whose input tax counts only in
// part (消費税法 第30条第2項), with cases calculated by hand from the law,
// read on 14 December 2026: a year with no sales has the ratio 0% (the tax
// agency's questions and answers, 消費税 17/16,
// https://www.nta.go.jp/law/shitsugi/shohi/17/16.htm), a purchase for the
// taxable sales counts whole in it (消費税法基本通達 11-2-10), and
// 一括比例配分方式 binds the next period (第30条第5項, 11-2-21).
import { expect, it } from "vitest";
import { parseBooksTaxDatesView } from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import {
  parseBooksYearFactsView,
  type BooksYearFacts,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { writeArtifact } from "./bake-support";
import {
  addFixedEntryWithContract,
  books,
  postedEntry,
  readReturn,
  returnBoxes,
  returnTexts,
} from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";

const YEAR = "2026-04";
const BANK = "ordinary_deposits";

type Line = Readonly<{
  accountCode: string;
  subAccountCode?: string;
  taxCategory?: string;
  invoiceState?: string;
}>;

/**
 * A sole proprietor's books start in January, with the owner's money. A
 * company's books start in the business year of YEAR unless `firstMonth`
 * names an earlier month.
 */
type ShopForm = Readonly<
  | { form: "company"; firstMonth?: string }
  | { form: "sole_proprietor"; year: string }
>;

async function shop(
  taxMethod: "standard" | "simplified" | "exempt",
  shape: ShopForm = { form: "company" },
) {
  const fixture = await installMemoryFixture();
  const admin = await joinMember(
    fixture.organisationId,
    `tax-admin-${taxMethod}`,
    "admin",
  );
  const company = shape.form === "company";
  const setUp = await books(fixture, fixture.author, "POST", "/setup", {
    form: shape.form,
    businessYearStartMonth: company ? 4 : 1,
    firstMonth: company ? (shape.firstMonth ?? YEAR) : shape.year,
    taxMethod,
    openingMemo: "Opening balances",
    openingLines: [
      { accountCode: BANK, side: "debit", amount: 900_000_000 },
      {
        accountCode: company ? "capital_stock" : "owner_capital",
        side: "credit",
        amount: 900_000_000,
      },
    ],
  });
  expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
  /** One entry of two lines: the named line on `side`, the bank on the other. */
  const post = async (
    bookDate: string,
    memo: string,
    side: "debit" | "credit",
    line: Line,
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
          { ...line, side, amount },
          {
            accountCode: BANK,
            side: side === "debit" ? "credit" : "debit",
            amount,
          },
        ],
      },
      crypto.randomUUID(),
    );
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  };
  return { fixture, admin, post };
}

/** Saves facts of the consumption tax: each one that it names replaces the stored one. */
async function saveFacts(
  fixture: MemoryFixture,
  person: Member,
  consumption: Partial<BooksYearFacts["consumption"]>,
  year = YEAR,
) {
  const saved = await books(fixture, person, "POST", `/years/${year}/facts`, {
    consumption,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const parsed = parseBooksYearFactsView(saved.body);
  if (!parsed.ok) throw new Error(JSON.stringify(saved.body));
  return parsed.value;
}

it(
  "calculates the consumption tax return of the general method and of the simplified method to the yen of the worked examples of the tax agency, and gives an exempt shop no return",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // 1. The general method: 株式会社国税商事 of the guide.
    const general = await shop("standard");
    const sale = (taxCategory: string): Line => ({
      accountCode: "sales",
      taxCategory,
    });
    const purchase = (taxCategory: string, invoiceState: string): Line => ({
      accountCode: "purchases",
      taxCategory,
      invoiceState,
    });
    await general.post(
      "2026-05-31",
      "課税売上 8%",
      "credit",
      sale("sales_8_reduced"),
      203_878_000,
    );
    await general.post(
      "2026-05-31",
      "課税売上 10%",
      "credit",
      sale("sales_10"),
      135_400_000,
    );
    await general.post(
      "2026-05-31",
      "免税売上",
      "credit",
      sale("sales_export"),
      11_000_000,
    );
    await general.post(
      "2026-05-31",
      "非課税売上",
      "credit",
      { accountCode: "interest_income" },
      7_000_000,
    );
    await general.post(
      "2026-06-30",
      "売上返還 8%",
      "debit",
      sale("sales_return_8_reduced"),
      4_521_120,
    );
    await general.post(
      "2026-06-30",
      "売上返還 10%",
      "debit",
      sale("sales_return_10"),
      4_400_005,
    );
    await general.post(
      "2026-05-20",
      "課税仕入 8%",
      "debit",
      purchase("purchase_8_reduced", "qualified"),
      98_628_000,
    );
    await general.post(
      "2026-05-20",
      "課税仕入 10%",
      "debit",
      purchase("purchase_10", "qualified"),
      72_730_000,
    );
    // With no qualified invoice: to 30 September 2026, then from 1 October.
    await general.post(
      "2026-05-20",
      "免税事業者からの仕入 8%",
      "debit",
      purchase("purchase_8_reduced", "transitional"),
      19_000_000,
    );
    await general.post(
      "2026-05-20",
      "免税事業者からの仕入 10%",
      "debit",
      purchase("purchase_10", "transitional"),
      21_000_000,
    );
    await general.post(
      "2026-11-10",
      "免税事業者からの仕入 8%",
      "debit",
      purchase("purchase_8_reduced", "transitional"),
      2_000_000,
    );
    await general.post(
      "2026-11-10",
      "免税事業者からの仕入 10%",
      "debit",
      purchase("purchase_10", "transitional"),
      2_000_000,
    );
    await general.post(
      "2026-06-30",
      "仕入返還 8%",
      "credit",
      purchase("purchase_return_8_reduced", "qualified"),
      6_410_000,
    );
    await general.post(
      "2026-06-30",
      "仕入返還 10%",
      "credit",
      purchase("purchase_return_10", "qualified"),
      3_700_000,
    );
    await general.post(
      "2026-06-30",
      "仕入返還 8%",
      "credit",
      purchase("purchase_return_8_reduced", "transitional"),
      1_560_000,
    );
    await general.post(
      "2026-06-30",
      "仕入返還 10%",
      "credit",
      purchase("purchase_return_10", "transitional"),
      3_200_000,
    );
    const facts = await saveFacts(general.fixture, general.admin, {
      interimNational: 5_460_300,
      interimLocal: 1_540_000,
      badDebtsStandard: 1_230_000,
    });
    expect(facts.updatedAt).not.toBeNull();
    // The same facts again write nothing: the time of the first save stays.
    const again = await saveFacts(
      general.fixture,
      general.admin,
      facts.facts.consumption,
    );
    expect(again.updatedAt).toBe(facts.updatedAt);

    const generalReturn = await readReturn(
      general.fixture,
      general.admin,
      YEAR,
      "consumption",
    );
    expect(generalReturn).toMatchObject({
      state: "ready",
      dueDate: "2027-05-31",
    });
    const one = returnBoxes(generalReturn, "consumption_schedule_1_3");
    expect(one).toMatchObject({
      "①-1A": 188_775_925,
      "①-1B": 123_090_909,
      "①A": 188_775_000,
      "①B": 123_090_000,
      "①C": 311_865_000,
      "②A": 11_779_560,
      "②B": 9_601_020,
      "②C": 21_380_580,
      "④A": 6_215_154,
      "④B": 6_003_871,
      "⑤A": 261_220,
      "⑤B": 312_000,
      "⑥B": 87_218,
      "⑦A": 6_476_374,
      "⑦B": 6_403_089,
      "⑦C": 12_879_463,
      "⑨C": 8_501_100,
      "⑬C": 2_397_700,
    });
    const two = returnBoxes(generalReturn, "consumption_schedule_2_3");
    expect(two).toMatchObject({
      "①A": 184_589_703,
      "①B": 119_090_905,
      "④C": 314_680_608,
      "⑦C": 321_680_608,
      "⑨A": 92_218_000,
      "⑨B": 69_030_000,
      "⑩A": 5_328_151,
      "⑩B": 4_894_855,
      "⑪A": 19_440_000,
      "⑪B": 19_800_000,
      "⑫A": 887_003,
      "⑫B": 1_109_016,
      "⑰C": 12_219_025,
      "㉖C": 12_219_025,
    });
    expect(
      generalReturn.forms
        .find((each) => each.code === "consumption_schedule_2_3")
        ?.boxes.find((each) => each.box === "⑧C")?.text,
    ).toBe("97%");
    expect(returnBoxes(generalReturn, "consumption_1")).toMatchObject({
      "①": 311_865_000,
      "②": 21_380_580,
      "④": 12_219_025,
      "⑤": 573_220,
      "⑥": 87_218,
      "⑦": 12_879_463,
      "⑧": 0,
      "⑨": 8_501_100,
      "⑩": 5_460_300,
      "⑪": 3_040_800,
      "⑮": 314_680_608,
      "⑯": 321_680_608,
      "⑱": 8_501_100,
      "⑳": 2_397_700,
      "㉑": 1_540_000,
      "㉒": 857_700,
      "㉖": 3_898_500,
    });
    expect(
      Object.fromEntries(
        generalReturn.totals.map((each) => [each.code, each.amount]),
      ),
    ).toEqual({
      consumption_national: 3_040_800,
      consumption_local: 857_700,
      consumption_total: 3_898_500,
    });
    // Nobody answered the question of the special rule: the return keeps
    // the method of the books and shows the 2割特例 beside it, by hand:
    // 付表6 ⑥ 11,779,560 − 261,220 = 11,518,340 and 9,601,020 − 312,000 =
    // 9,289,020; ⑦ × 80% = 9,214,672 + 7,431,216 = 16,645,888; ⑨ =
    // 21,380,580 − (16,645,888 + 573,220 + 87,218) = 4,074,254 → 4,074,200;
    // the local tax 4,074,200 × 22/78 → 1,149,100. The interim taxes are
    // larger: 1,386,100 and 390,900 come back, −1,777,000.
    expect(generalReturn.ways).toEqual([
      { code: "standard", percent: null, total: 3_898_500, state: "chosen" },
      {
        code: "small_issuer",
        percent: 20,
        total: -1_777_000,
        state: "unconfirmed",
      },
    ]);
    // An operator reads no return.
    const operator = await joinMember(
      general.fixture.organisationId,
      "tax-register",
      "operator",
    );
    expect(
      (
        await books(
          general.fixture,
          operator,
          "GET",
          `/years/${YEAR}/returns/consumption`,
        )
      ).status,
    ).toBe(404);

    // 2. The simplified method: 霞商会株式会社 of the guide. The counter
    //    sells goods that the shop bought (the second kind); the other
    //    channel is a café (the fourth kind).
    const simple = await shop("simplified");
    const channel = (subAccountCode: string, taxCategory: string): Line => ({
      accountCode: "sales",
      subAccountCode,
      taxCategory,
    });
    await simple.post(
      "2026-05-31",
      "第二種 8%",
      "credit",
      channel("counter", "sales_8_reduced"),
      19_192_000,
    );
    await simple.post(
      "2026-05-31",
      "第二種 10%",
      "credit",
      channel("counter", "sales_10"),
      7_712_000,
    );
    await simple.post(
      "2026-05-31",
      "第四種 10%",
      "credit",
      channel("online", "sales_10"),
      3_804_000,
    );
    await simple.post(
      "2026-05-31",
      "免税売上",
      "credit",
      sale("sales_export"),
      1_100_000,
    );
    await simple.post(
      "2026-06-30",
      "返還 第二種 8%",
      "debit",
      channel("counter", "sales_return_8_reduced"),
      1_250_000,
    );
    await simple.post(
      "2026-06-30",
      "返還 第二種 10%",
      "debit",
      channel("counter", "sales_return_10"),
      456_000,
    );
    await simple.post(
      "2026-06-30",
      "返還 第四種 10%",
      "debit",
      channel("online", "sales_return_10"),
      300_000,
    );
    await saveFacts(simple.fixture, simple.admin, {
      badDebtsStandard: 560_000,
      simplifiedClassBySubAccount: [
        { subAccountCode: "counter", businessClass: 2 },
        { subAccountCode: "online", businessClass: 4 },
      ],
    });
    const simpleReturn = await readReturn(
      simple.fixture,
      simple.admin,
      YEAR,
      "consumption",
    );
    expect(simpleReturn.state).toBe("ready");
    expect(returnBoxes(simpleReturn, "consumption_schedule_4_3")).toMatchObject(
      {
        "①A": 17_770_000,
        "①B": 10_469_000,
        "②C": 1_925_430,
        "④A": 829_300,
        "④B": 610_380,
        "④C": 1_439_680,
        "⑤C": 125_829,
        "⑥C": 39_709,
        "⑦C": 1_605_218,
        "⑨C": 320_200,
        "⑬C": 90_300,
      },
    );
    expect(returnBoxes(simpleReturn, "consumption_schedule_5_3")).toMatchObject(
      {
        "④A": 1_036_626,
        "④B": 762_975,
        "⑥C": 26_394_781,
        "⑧C": 23_209_327,
        "⑩C": 3_185_454,
        "⑬C": 1_799_631,
        "⑮C": 1_551_165,
        "⑰C": 248_466,
        // The rule of each kind, the 75% rule of one kind, and of two kinds.
        "⑳C": 1_389_985,
        "㉑C": 1_439_680,
        "㉘C": 1_389_985,
        "㊲C": 1_439_680,
      },
    );
    expect(returnBoxes(simpleReturn, "consumption_1")).toMatchObject({
      "①": 28_239_000,
      "②": 1_925_430,
      "④": 1_439_680,
      "⑨": 320_200,
      "⑮": 27_494_781,
      "⑳": 90_300,
      "㉖": 410_500,
    });
    // The shop says yes to the special rule. Its credit is 80% of 付表5-3
    // ④: 1,036,626 × 80% = 829,300 and 762,975 × 80% = 610,380, the same
    // 1,439,680 as the 75% rule of the second kind (80%). The tie keeps the
    // simplified method, and 第一表 ⑯ prints the base period.
    await saveFacts(simple.fixture, simple.admin, {
      smallIssuer: "yes",
      baseSales: 9_000_000,
    });
    const simpleTie = await readReturn(
      simple.fixture,
      simple.admin,
      YEAR,
      "consumption",
    );
    expect(simpleTie.ways).toEqual([
      { code: "simplified", percent: null, total: 410_500, state: "chosen" },
      { code: "small_issuer", percent: 20, total: 410_500, state: "open" },
    ]);
    expect(simpleTie.forms.map((form) => form.code)).toContain(
      "consumption_schedule_4_3",
    );
    expect(returnBoxes(simpleTie, "consumption_1")["⑯"]).toBe(9_000_000);
    // Taxable sales of the base period above ¥10,000,000 make the shop
    // taxable with no registration (問115 ②): the rule is not open.
    await saveFacts(simple.fixture, simple.admin, { baseSales: 12_000_000 });
    expect(
      (await readReturn(simple.fixture, simple.admin, YEAR, "consumption"))
        .ways,
    ).toBeUndefined();

    // 3. An exempt shop has no return.
    const exempt = await shop("exempt");
    await exempt.post(
      "2026-05-31",
      "売上",
      "credit",
      sale("sales_8_reduced"),
      3_000_000,
    );
    expect(
      await readReturn(exempt.fixture, exempt.admin, YEAR, "consumption"),
    ).toMatchObject({
      state: "not_needed",
      reason: "exempt",
      forms: [],
      totals: [],
    });

    // The list of dates gives the choice of the method with its yen effect
    // in the books of this year; an exempt shop has no number.
    const choice = async (each: Awaited<ReturnType<typeof shop>>) => {
      const read = await books(each.fixture, each.admin, "GET", "/dates");
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      const dates = parseBooksTaxDatesView(read.body);
      if (!dates.ok) throw new Error(JSON.stringify(read.body));
      return dates.value.dates.find(
        (date) => date.code === "consumption_method_choice",
      );
    };
    const generalChoice = await choice(general);
    expect(generalChoice).toMatchObject({ date: "2027-03-31", year: YEAR });
    // By hand, with the sales at 6.24% as the third kind (70%) and the
    // sales at 7.8% as the fourth kind (60%): the credit is 8,062,837 +
    // 5,573,412, the tax 7,083,800 and its local part 1,997,900. Less the
    // interim tax of 7,000,300 that is 2,081,400, against 3,898,500.
    expect(generalChoice?.effect).toBe(2_081_400 - 3_898_500);
    expect((await choice(exempt))?.effect).toBeNull();

    await writeArtifact("plan-113/books-consumption-tax.json", {
      sources: [
        "https://www.nta.go.jp/publication/pamph/shohi/kaisei/yoshiki/pdf/202411_01.pdf",
        "https://www.nta.go.jp/publication/pamph/shohi/kaisei/yoshiki/pdf/202411_02.pdf",
      ],
      general: generalReturn,
      simplified: simpleReturn,
    });
  },
);

it(
  "adds the input tax below zero and the bad debts got back in box ③, gives the 75% rule no share with no sales in all, and takes the lower tax of the special rule of a small invoice issuer",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const sale = (taxCategory: string, subAccountCode?: string): Line => ({
      accountCode: "sales",
      taxCategory,
      ...(subAccountCode === undefined ? {} : { subAccountCode }),
    });
    const purchase = (taxCategory: string): Line => ({
      accountCode: "purchases",
      taxCategory,
      invoiceState: "qualified",
    });

    // 1. Box ③ (控除過大調整税額). A café gets a rebate of 2,160,000 at 8%
    //    on the flour of last year, more than its 1,080,000 of flour this
    //    year, and gets back a bad debt of 330,000 at 10%. By hand:
    //    - 付表1-3 ② 5,000,000 × 6.24% = 312,000 and 3,000,000 × 7.8% =
    //      234,000.
    //    - 付表2-3 ⑩A 1,080,000 × 6.24/108 − 2,160,000 × 6.24/108 = −62,400:
    //      the tax of the returns of purchases is above the tax of the
    //      purchases (消費税法 第32条第2項), so ㉖A is 0 and ㉗A 62,400 (the
    //      guide of 付表2-3 ■14). ⑩B 2,200,000 × 7.8/110 = 156,000.
    //    - ㉘B 330,000 × 7.8/110 = 23,400 (消費税法 第39条第3項).
    //    - 付表1-3 ③ = ㉗ + ㉘ = 85,800, ④ = 156,000; ⑨ 546,000 + 85,800 −
    //      156,000 = 475,800; the local tax 475,800 × 22/78 = 134,200.
    //    Before the fix, ④ was −62,400 + 156,000 = 93,600 and ③ 0, and the
    //    tax of the bad debt that came back was missing: ⑨ 452,400.
    const cafe = await shop("standard");
    await cafe.post(
      "2026-05-31",
      "売上 8%",
      "credit",
      sale("sales_8_reduced"),
      5_400_000,
    );
    await cafe.post(
      "2026-05-31",
      "売上 10%",
      "credit",
      sale("sales_10"),
      3_300_000,
    );
    await cafe.post(
      "2026-05-20",
      "小麦粉",
      "debit",
      purchase("purchase_8_reduced"),
      1_080_000,
    );
    await cafe.post(
      "2026-06-30",
      "前期の小麦粉の割戻し",
      "credit",
      purchase("purchase_return_8_reduced"),
      2_160_000,
    );
    await cafe.post(
      "2026-05-20",
      "消耗品",
      "debit",
      purchase("purchase_10"),
      2_200_000,
    );
    await saveFacts(cafe.fixture, cafe.admin, {
      badDebtRecoveriesStandard: 330_000,
      smallIssuer: "no",
    });
    const adjusted = await readReturn(
      cafe.fixture,
      cafe.admin,
      YEAR,
      "consumption",
    );
    expect(adjusted.state).toBe("ready");
    // The answer no: the return lists no other way.
    expect(adjusted.ways).toBeUndefined();
    expect(returnBoxes(adjusted, "consumption_schedule_2_3")).toMatchObject({
      "⑩A": -62_400,
      "⑩B": 156_000,
      "⑰A": -62_400,
      "㉖A": 0,
      "㉖B": 156_000,
      "㉖C": 156_000,
      "㉗A": 62_400,
      "㉗C": 62_400,
      "㉘B": 23_400,
      "㉘C": 23_400,
    });
    expect(returnBoxes(adjusted, "consumption_schedule_1_3")).toMatchObject({
      "②C": 546_000,
      "③A": 62_400,
      "③B": 23_400,
      "③C": 85_800,
      "④A": 0,
      "④C": 156_000,
      "⑦C": 156_000,
      "⑨C": 475_800,
      "⑬C": 134_200,
    });
    expect(returnBoxes(adjusted, "consumption_1")).toMatchObject({
      "①": 8_000_000,
      "②": 546_000,
      "③": 85_800,
      "④": 156_000,
      "⑦": 156_000,
      "⑧": 0,
      "⑨": 475_800,
      "⑳": 134_200,
      "㉖": 610_000,
    });
    // No box of 第一表 is below zero.
    expect(
      Object.entries(returnBoxes(adjusted, "consumption_1")).filter(
        ([, amount]) => (amount ?? 0) < 0,
      ),
    ).toEqual([]);

    // 2. The 75% rule with no sales in all. A shop on the simplified method
    //    gives back 1,080,000 at 8% for bread orders of last year (online,
    //    the third kind, 70%) and sells 1,100,000 at 10% in the café
    //    (counter, the fourth kind, 60%). The sales of the kinds are
    //    −1,000,000 and 1,000,000: no kind has a share of a total of zero
    //    (消費税法施行令 第57条第3項), so only ⑳ counts. By hand:
    //    - 付表5-3 ④A 0 − 62,400 = −62,400, ④B 78,000, ④C 15,600.
    //    - ⑳A −62,400 × (−62,400 × 70%) / −62,400 = −43,680; ⑳B 78,000 ×
    //      (78,000 × 60%) / 78,000 = 46,800; ⑳C 3,120.
    //    - 付表4-3 ⑦ 3,120 + 62,400 = 65,520; ⑨ 78,000 − 65,520 = 12,480 →
    //      12,400; the local tax 12,400 × 22/78 → 3,400.
    //    Before the fix, the 75% rule matched the fourth kind: ㉑ 9,360 and
    //    ⑨ 6,200.
    const shrinking = await shop("simplified");
    await shrinking.post(
      "2026-06-30",
      "前期の注文の返品 8%",
      "debit",
      sale("sales_return_8_reduced", "online"),
      1_080_000,
    );
    await shrinking.post(
      "2026-05-31",
      "カフェ 10%",
      "credit",
      sale("sales_10", "counter"),
      1_100_000,
    );
    await saveFacts(shrinking.fixture, shrinking.admin, {
      smallIssuer: "no",
      simplifiedClassBySubAccount: [
        { subAccountCode: "online", businessClass: 3 },
        { subAccountCode: "counter", businessClass: 4 },
      ],
    });
    const noShare = await readReturn(
      shrinking.fixture,
      shrinking.admin,
      YEAR,
      "consumption",
    );
    const fiveThree = returnBoxes(noShare, "consumption_schedule_5_3");
    expect(fiveThree).toMatchObject({
      "④A": -62_400,
      "④B": 78_000,
      "④C": 15_600,
      "⑥C": 0,
      "⑳A": -43_680,
      "⑳B": 46_800,
      "⑳C": 3_120,
      "㊲C": 3_120,
    });
    // Neither the rule of one kind nor the rule of two kinds is there.
    expect(
      Object.keys(fiveThree).filter(
        (id) => id.startsWith("㉑") || id.startsWith("㉛"),
      ),
    ).toEqual([]);
    expect(returnBoxes(noShare, "consumption_1")).toMatchObject({
      "②": 78_000,
      "④": 3_120,
      "⑤": 62_400,
      "⑦": 65_520,
      "⑨": 12_400,
      "⑳": 3_400,
      "㉖": 15_800,
    });

    // 3. The 2割特例 of a sole proprietor in 2026: the worked example
    //    国税太郎 of 「2割特例用 確定申告の手引き」 (sales at 7.8% of
    //    6,609,330 and returns of 192,900, base period 8,321,760), here a
    //    shop on the standard method that also bought 1,100,000 at 10%.
    //    - The standard method: ⑨ 468,624 − (1,100,000 × 7.8/110 + 13,678)
    //      = 376,946 → 376,900; the local tax → 106,300; 483,200.
    //    - The rule, from the guide: 付表6 ① 6,008,481, ② 6,008,000, ③
    //      468,624, ⑤ 13,678, ⑥ 454,946, ⑦ × 80% 363,956; 第一表 ⑦ 377,634,
    //      ⑨ 90,900, ⑳ 25,600, ㉖ 116,500, G34 「8」, G27 8,321 thousand yen.
    const sole = await shop("standard", {
      form: "sole_proprietor",
      year: "2026-01",
    });
    await sole.post(
      "2026-12-01",
      "売上 10%",
      "credit",
      sale("sales_10"),
      6_609_330,
    );
    await sole.post(
      "2026-12-01",
      "値引き 10%",
      "debit",
      sale("sales_return_10"),
      192_900,
    );
    await sole.post(
      "2026-06-10",
      "パソコン",
      "debit",
      purchase("purchase_10"),
      1_100_000,
    );
    // Before the answer, the return keeps the standard method.
    const asked = await readReturn(
      sole.fixture,
      sole.admin,
      "2026-01",
      "consumption",
    );
    expect(asked).toMatchObject({ state: "ready", dueDate: "2027-03-31" });
    expect(asked.ways).toEqual([
      { code: "standard", percent: null, total: 483_200, state: "chosen" },
      {
        code: "small_issuer",
        percent: 20,
        total: 116_500,
        state: "unconfirmed",
      },
    ]);
    expect(asked.forms.map((form) => form.code)).toContain(
      "consumption_schedule_1_3",
    );
    await saveFacts(
      sole.fixture,
      sole.admin,
      { smallIssuer: "yes", baseSales: 8_321_760 },
      "2026-01",
    );
    const twenty = await readReturn(
      sole.fixture,
      sole.admin,
      "2026-01",
      "consumption",
    );
    expect(twenty.ways).toEqual([
      { code: "standard", percent: null, total: 483_200, state: "open" },
      { code: "small_issuer", percent: 20, total: 116_500, state: "chosen" },
    ]);
    expect(twenty.forms.map((form) => form.code)).toEqual([
      "consumption_1",
      "consumption_2",
      "consumption_schedule_6",
    ]);
    expect(returnBoxes(twenty, "consumption_schedule_6")).toMatchObject({
      "①B": 6_008_481,
      "①C": 6_008_481,
      "②C": 6_008_000,
      "③C": 468_624,
      "⑤C": 13_678,
      "⑥C": 454_946,
      "⑦C": 363_956,
    });
    expect(returnBoxes(twenty, "consumption_2")).toMatchObject({
      "①": 6_008_000,
      "⑦": 6_008_481,
      "⑪": 468_624,
      "⑯": 468_624,
      "⑰": 13_678,
      "⑳": 90_900,
      "㉓": 90_900,
    });
    const twentyFirst = twenty.forms.find(
      (form) => form.code === "consumption_1",
    );
    expect(twentyFirst?.nameJa).toBe("消費税及び地方消費税の申告書（一般用）");
    expect(returnBoxes(twenty, "consumption_1")).toEqual({
      "①": 6_008_000,
      "②": 468_624,
      "③": 0,
      "④": 363_956,
      "⑤": 13_678,
      "⑥": 0,
      "⑦": 377_634,
      "⑧": 0,
      "⑨": 90_900,
      "⑩": 0,
      "⑪": 90_900,
      "⑫": 0,
      "⑰": 0,
      "⑱": 90_900,
      "⑲": 0,
      "⑳": 25_600,
      "㉑": 0,
      "㉒": 25_600,
      "㉓": 0,
      "㉖": 116_500,
      G27: 8_321_000,
    });
    expect(twentyFirst?.boxes.find((each) => each.box === "G34")?.text).toBe(
      "8：2割特例",
    );

    // 4. The 3割特例 of a sole proprietor in 2027 on the simplified method:
    //    a café that sells 5,500,000 at 10% (the fourth kind, 60%) and
    //    bread of 2,160,000 at 8% to take away (the third kind, 70%), base
    //    period 7,000,000 (28年改正法附則51の3, 問114-2). By hand:
    //    - The simplified method: ② 124,800 + 390,000 = 514,800; ⑳ 87,360 +
    //      234,000 = 321,360; ⑨ 193,440 → 193,400; the local tax 193,400 ×
    //      22/78 → 54,500; 247,900.
    //    - The rule: 付表6 ⑦ 124,800 × 70% = 87,360 and 390,000 × 70% =
    //      273,000, 360,360; ⑨ 154,440 → 154,400; the local tax 154,400 ×
    //      22/78 → 43,500; 197,900, which is lower.
    const later = await shop("simplified", {
      form: "sole_proprietor",
      year: "2027-01",
    });
    await later.post(
      "2027-03-31",
      "カフェ 10%",
      "credit",
      sale("sales_10"),
      5_500_000,
    );
    await later.post(
      "2027-03-31",
      "パン 8%",
      "credit",
      sale("sales_8_reduced"),
      2_160_000,
    );
    await saveFacts(
      later.fixture,
      later.admin,
      { smallIssuer: "yes", baseSales: 7_000_000 },
      "2027-01",
    );
    const thirty = await readReturn(
      later.fixture,
      later.admin,
      "2027-01",
      "consumption",
    );
    expect(thirty).toMatchObject({ state: "ready", dueDate: "2028-03-31" });
    expect(thirty.ways).toEqual([
      { code: "simplified", percent: null, total: 247_900, state: "open" },
      { code: "small_issuer", percent: 30, total: 197_900, state: "chosen" },
    ]);
    const schedule = thirty.forms.find(
      (form) => form.code === "consumption_schedule_6",
    );
    expect(schedule?.nameJa).toContain("小規模個人事業者");
    expect(returnBoxes(thirty, "consumption_schedule_6")).toMatchObject({
      "③A": 124_800,
      "③B": 390_000,
      "⑦A": 87_360,
      "⑦B": 273_000,
      "⑦C": 360_360,
    });
    const thirtyFirst = thirty.forms.find(
      (form) => form.code === "consumption_1",
    );
    expect(thirtyFirst?.nameJa).toBe(
      "消費税及び地方消費税の申告書（簡易課税用）",
    );
    expect(returnBoxes(thirty, "consumption_1")).toMatchObject({
      "①": 7_000_000,
      "②": 514_800,
      "④": 360_360,
      "⑦": 360_360,
      "⑨": 154_400,
      "⑯": 7_000_000,
      "⑳": 43_500,
      "㉖": 197_900,
    });
    expect(thirtyFirst?.boxes.find((each) => each.box === "G40")).toMatchObject(
      {
        nameJa: "（個人の方）税額控除に係る経過措置の適用（3割特例）",
        text: "1：適用あり",
      },
    );

    await writeArtifact("plan-113/books-consumption-tax-fixes.json", {
      sources: [
        "https://www.nta.go.jp/publication/pamph/pdf/0023008-043.pdf",
        "https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa/114.pdf",
        "https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa/114-2.pdf",
        "https://www.nta.go.jp/law/tsutatsu/kobetsu/kansetsu/951225/01.htm",
      ],
      adjusted,
      noShare,
      twenty,
      thirty,
    });
  },
);

it(
  "counts the purchases of 経過措置 from one seller up to the yearly limit in the return, also a fixed rent that no post limited",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // The landlord has no T-number; the lease is the paper, so each month of
    // rent is 経過措置. Two months of ¥600M from one seller pass the limit of
    // ¥1B of a tax period that starts before 1 October 2026.
    const tenant = await shop("standard");
    // The sales of the year, all taxable, so the whole input tax counts.
    await tenant.post(
      "2026-05-31",
      "課税売上 10%",
      "credit",
      { accountCode: "sales", taxCategory: "sales_10" },
      400_000_000,
    );
    const lease = await addFixedEntryWithContract(
      tenant.fixture,
      tenant.admin,
      {
        kind: "rent",
        memo: "Rent of the central kitchen",
        counterparty: "Hayashi Estate",
        amount: 600_000_000,
        dayOfMonth: 25,
        firstMonth: YEAR,
        endMonth: "2026-05",
      },
    );
    expect(lease.status, JSON.stringify(lease.body)).toBe(200);
    expect(lease.body).toMatchObject({
      debit: { accountCode: "rent", invoiceState: "transitional" },
    });
    for (const month of [YEAR, "2026-05"]) {
      const posted = await books(
        tenant.fixture,
        tenant.admin,
        "POST",
        `/months/${month}/fixed-entries`,
        {},
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      expect(posted.body).toMatchObject({ posted: 1 });
    }
    const capped = await readReturn(
      tenant.fixture,
      tenant.admin,
      YEAR,
      "consumption",
    );
    // ⑪B is the purchases at 7.8% with no qualified invoice that count: ¥1B,
    // not the ¥1.2B of the books.
    expect(returnBoxes(capped, "consumption_schedule_2_3")).toMatchObject({
      "⑪B": 1_000_000_000,
    });
    writeArtifact("plan-110/books-transition-limit-return.json", {
      rentOfOneSeller: 1_200_000_000,
      countedInReturn: returnBoxes(capped, "consumption_schedule_2_3")["⑪B"],
    });
  },
);

it(
  "closes 少額特例 to a shop only when its own books prove the sales of the base period and of the specified period over the limits",
  { timeout: 300_000 },
  async (): Promise<void> => {
    // Both shops keep books from April 2024, so the base period (April 2024
    // to March 2025) and the specified period (April to September 2025) of
    // the business year from April 2026 are in the books. Both sold ¥200M
    // with tax in the base period (¥181,818,181 with no tax, over ¥100M).
    // The first sold ¥100M in the specified period (over ¥50M), the second
    // ¥30M (under it).
    const expense = async (each: Awaited<ReturnType<typeof shop>>) => {
      const posted = await books(
        each.fixture,
        each.admin,
        "POST",
        "/no-receipt",
        {
          bookDate: "2026-05-15",
          payee: "Corner shop",
          purpose: "Milk",
          amount: 5_000,
          accountCode: "supplies",
          paidBy: "drawer",
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      return (await postedEntry(each.fixture, each.admin, posted.body)).lines[0]
        ?.invoiceState;
    };
    const states: Record<string, unknown> = {};
    for (const [name, specifiedSales] of [
      ["over", 100_000_000],
      ["under", 30_000_000],
    ] as const) {
      const each = await shop("standard", {
        form: "company",
        firstMonth: "2024-04",
      });
      await each.post(
        "2024-05-31",
        "課税売上 10%",
        "credit",
        { accountCode: "sales", taxCategory: "sales_10" },
        200_000_000,
      );
      await each.post(
        "2025-05-31",
        "課税売上 10%",
        "credit",
        { accountCode: "sales", taxCategory: "sales_10" },
        specifiedSales,
      );
      states[name] = await expense(each);
    }
    // A ¥5,000 expense with no receipt: 控除不可 where the books prove both
    // periods over, 少額特例 where the specified period opens it.
    expect(states).toEqual({ over: "no_credit", under: "small_amount" });
    writeArtifact("plan-110/books-small-amount-base-period.json", {
      baseSalesWithTax: 200_000_000,
      specifiedSalesWithTax: { over: 100_000_000, under: 30_000_000 },
      expenseOf5000: states,
    });
  },
);

it(
  "refunds the input tax of an opening year with no sales by 個別対応方式, takes 一括比例配分方式 when it credits more, and keeps it in the next year",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const totalsOf = (view: Awaited<ReturnType<typeof readReturn>>) =>
      Object.fromEntries(view.totals.map((each) => [each.code, each.amount]));
    const bought = (accountCode: string, taxCategory: string): Line => ({
      accountCode,
      taxCategory,
      invoiceState: "qualified",
    });
    // 1. A company that opens its bakery after the year: it buys an oven,
    //    trial flour, the rent of the shop, a phone line and a trip, and it
    //    sells nothing. Before the fix, the return stopped and named an
    //    accountant. By hand, with the ratio 0%:
    //    - ⑰ A 216,000 × 6.24/108 = 12,480; B (3,300,000 + 660,000 + 66,000
    //      + 33,000) = 4,059,000 × 7.8/110 = 287,820.
    //    - ⑳ the phone and the trip, common: 99,000 × 7.8/110 = 7,020.
    //    - ⑲ = ⑰ − ⑳: A 12,480, B 280,800; ㉑ = ⑲ + ⑳ × 0 = 293,280.
    //    - ㉒ = ⑰ × 0 = 0, so 個別対応方式 credits more.
    //    - The refund: 293,280, and the local tax 293,280 × 22/78 = 82,720;
    //      376,000 in all.
    const opening = await shop("standard");
    await opening.post(
      "2026-06-10",
      "Oven",
      "debit",
      bought("machinery", "purchase_10"),
      3_300_000,
    );
    await opening.post(
      "2026-07-15",
      "Trial flour",
      "debit",
      bought("purchases", "purchase_8_reduced"),
      216_000,
    );
    await opening.post(
      "2026-08-25",
      "Shop rent",
      "debit",
      bought("rent", "purchase_10"),
      660_000,
    );
    await opening.post(
      "2026-09-30",
      "Phone line",
      "debit",
      bought("communication", "purchase_10"),
      66_000,
    );
    await opening.post(
      "2026-10-05",
      "Trip to the supplier",
      "debit",
      bought("travel", "purchase_10"),
      33_000,
    );
    const empty = await readReturn(
      opening.fixture,
      opening.admin,
      YEAR,
      "consumption",
    );
    expect(empty).toMatchObject({ state: "ready", creditMethod: "individual" });
    const emptyBoxes = returnBoxes(empty, "consumption_schedule_2_3");
    expect(emptyBoxes).toMatchObject({
      "⑦C": 0,
      "⑰A": 12_480,
      "⑰B": 287_820,
      "⑲A": 12_480,
      "⑲B": 280_800,
      "⑳B": 7_020,
      "㉑C": 293_280,
      "㉖C": 293_280,
    });
    expect(emptyBoxes["⑱C"]).toBeUndefined();
    expect(returnTexts(empty, "consumption_schedule_2_3")).toMatchObject({
      "⑧C": "0%",
      方式: "個別対応方式",
    });
    expect(totalsOf(empty)).toEqual({
      consumption_national: -293_280,
      consumption_local: -82_720,
      consumption_total: -376_000,
    });
    // The return lists the purchases of each account with the use that it
    // gave them, and keeps the method of the books against the 2割特例,
    // whose tax of no sales is 0.
    expect(
      [...(empty.purchaseUses ?? [])].sort((left, right) =>
        left.accountCode.localeCompare(right.accountCode),
      ),
    ).toEqual([
      { accountCode: "communication", use: "common", paid: 66_000 },
      { accountCode: "machinery", use: "taxable", paid: 3_300_000 },
      { accountCode: "purchases", use: "taxable", paid: 216_000 },
      { accountCode: "rent", use: "taxable", paid: 660_000 },
      { accountCode: "travel", use: "common", paid: 33_000 },
    ]);
    expect(empty.ways?.[0]).toMatchObject({
      code: "standard",
      total: -376_000,
      state: "chosen",
    });
    // 2. The phone line takes the orders of the shop: the person gives the
    //    account the use of the taxable sales. By hand: ⑳ is the trip,
    //    33,000 × 7.8/110 = 2,340; ⑲ B 287,820 − 2,340 = 285,480; ㉑
    //    297,960; the local tax 297,960 × 22/78 = 84,040; 382,000 in all.
    await saveFacts(opening.fixture, opening.admin, {
      purchaseUseByAccount: [{ accountCode: "communication", use: "taxable" }],
    });
    const phone = await readReturn(
      opening.fixture,
      opening.admin,
      YEAR,
      "consumption",
    );
    expect(returnBoxes(phone, "consumption_schedule_2_3")).toMatchObject({
      "⑲B": 285_480,
      "⑳B": 2_340,
      "㉑C": 297_960,
    });
    expect(totalsOf(phone)).toEqual({
      consumption_national: -297_960,
      consumption_local: -84_040,
      consumption_total: -382_000,
    });
    // 3. A bakery that lets two flats above the shop: the rent of a home is
    //    a non-taxable sale. In the year from April 2026 it sells 33,000,000
    //    with tax (30,000,000) and lets the flats for 3,000,000, so the
    //    ratio is 30,000,000 / 33,000,000, 90%. It buys flour for 1,080,000
    //    and repairs the flats for 11,000,000; the person gives the repairs
    //    the use of the non-taxable sales. By hand:
    //    - ⑰ A 1,080,000 × 6.24/108 = 62,400; B 11,000,000 × 7.8/110 =
    //      780,000.
    //    - 個別対応方式: ⑲ 62,400, ⑳ 0, ㉑ 62,400.
    //    - 一括比例配分方式: ㉒ A 62,400 × 30/33 = 56,727; B 780,000 × 30/33
    //      = 709,090; 765,817, which credits more.
    //    - ② 30,000,000 × 7.8% = 2,340,000; ⑨ 2,340,000 − 765,817 =
    //      1,574,183 → 1,574,100; the local tax 1,574,100 × 22/78 →
    //      443,900; 2,018,000.
    const flats = await shop("standard");
    const year2 = "2027-04";
    const yearOfFlats = async (
      year: string,
      dates: readonly [string, string],
    ) => {
      await flats.post(
        dates[0],
        "Bread and café",
        "credit",
        { accountCode: "sales", taxCategory: "sales_10" },
        33_000_000,
      );
      await flats.post(
        dates[0],
        "Rent of the flats",
        "credit",
        {
          accountCode: "miscellaneous_income",
          taxCategory: "sales_non_taxable",
        },
        3_000_000,
      );
      await flats.post(
        dates[1],
        "Flour",
        "debit",
        bought("purchases", "purchase_8_reduced"),
        1_080_000,
      );
      return readReturn(flats.fixture, flats.admin, year, "consumption");
    };
    await yearOfFlats(YEAR, ["2026-05-31", "2026-06-15"]);
    await flats.post(
      "2026-07-20",
      "Repairs of the flats",
      "debit",
      bought("repairs", "purchase_10"),
      11_000_000,
    );
    await saveFacts(flats.fixture, flats.admin, {
      purchaseUseByAccount: [{ accountCode: "repairs", use: "non_taxable" }],
    });
    const lumpSum = await readReturn(
      flats.fixture,
      flats.admin,
      YEAR,
      "consumption",
    );
    expect(lumpSum).toMatchObject({ state: "ready", creditMethod: "lump_sum" });
    const lumpBoxes = returnBoxes(lumpSum, "consumption_schedule_2_3");
    expect(lumpBoxes).toMatchObject({
      "④C": 30_000_000,
      "⑦C": 33_000_000,
      "⑰C": 842_400,
      "㉒A": 56_727,
      "㉒B": 709_090,
      "㉒C": 765_817,
      "㉖C": 765_817,
    });
    expect(lumpBoxes["㉑C"]).toBeUndefined();
    expect(returnTexts(lumpSum, "consumption_schedule_2_3")).toMatchObject({
      "⑧C": "90%",
      方式: "一括比例配分方式",
    });
    expect(totalsOf(lumpSum)).toEqual({
      consumption_national: 1_574_100,
      consumption_local: 443_900,
      consumption_total: 2_018_000,
    });
    // 4. The next year has the same sales and only the flour. 個別対応方式
    //    would credit 62,400, more than ㉒ 62,400 × 30/33 = 56,727; the law
    //    keeps 一括比例配分方式, as the year starts less than two years after
    //    1 April 2026. By hand: ⑨ 2,340,000 − 56,727 = 2,283,273 →
    //    2,283,200; the local tax 2,283,200 × 22/78 → 643,900; 2,927,100.
    const kept = await yearOfFlats(year2, ["2027-05-31", "2027-06-15"]);
    expect(kept).toMatchObject({ state: "ready", creditMethod: "lump_sum" });
    expect(returnBoxes(kept, "consumption_schedule_2_3")).toMatchObject({
      "㉒C": 56_727,
      "㉖C": 56_727,
    });
    const keptMethod = kept.forms
      .find((form) => form.code === "consumption_schedule_2_3")
      ?.boxes.find((each) => each.box === "方式");
    expect(keptMethod?.formula).toContain(
      "前の課税期間に選択した一括比例配分方式",
    );
    expect(keptMethod?.inputs).toEqual([
      { label: "個別対応方式（㉑）", amount: 62_400 },
      { label: "一括比例配分方式（㉒）", amount: 56_727 },
    ]);
    expect(totalsOf(kept)).toMatchObject({ consumption_total: 2_927_100 });
    writeArtifact("plan-113/books-consumption-partial-credit.json", {
      openingYear: {
        ratio: "0%",
        method: empty.creditMethod,
        refund: totalsOf(empty).consumption_total,
        afterPhoneUse: totalsOf(phone).consumption_total,
      },
      flats: {
        ratio: "90%",
        individual: 62_400,
        lumpSum: lumpBoxes["㉒C"],
        method: lumpSum.creditMethod,
        total: totalsOf(lumpSum).consumption_total,
      },
      nextYear: {
        method: kept.creditMethod,
        lumpSum: 56_727,
        total: totalsOf(kept).consumption_total,
      },
    });
  },
);
