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
import { expect, it } from "vitest";
import { parseBooksTaxDatesView } from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import {
  parseBooksReturnView,
  parseBooksYearFactsView,
  type BooksReturnView,
  type BooksYearFacts,
} from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { writeArtifact } from "./bake-support";
import { books } from "./books-support";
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

async function shop(taxMethod: "standard" | "simplified" | "exempt") {
  const fixture = await installMemoryFixture();
  const admin = await joinMember(
    fixture.organisationId,
    `tax-admin-${taxMethod}`,
    "admin",
  );
  const setUp = await books(fixture, fixture.author, "POST", "/setup", {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: YEAR,
    taxMethod,
    openingMemo: "Opening balances",
    openingLines: [
      { accountCode: BANK, side: "debit", amount: 900_000_000 },
      { accountCode: "capital_stock", side: "credit", amount: 900_000_000 },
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

async function consumptionReturn(
  fixture: MemoryFixture,
  person: Member,
): Promise<BooksReturnView> {
  const read = await books(
    fixture,
    person,
    "GET",
    `/years/${YEAR}/returns/consumption`,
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
  return Object.fromEntries(form.boxes.map((each) => [each.box, each.amount]));
}

async function saveFacts(
  fixture: MemoryFixture,
  person: Member,
  consumption: BooksYearFacts["consumption"],
) {
  const saved = await books(fixture, person, "POST", `/years/${YEAR}/facts`, {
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
    const defaults = {
      interimNational: 0,
      interimLocal: 0,
      badDebtsReduced: 0,
      badDebtsStandard: 0,
      simplifiedClassReduced: 3,
      simplifiedClassStandard: 4,
      simplifiedClassBySubAccount: [],
    };
    const facts = await saveFacts(general.fixture, general.admin, {
      ...defaults,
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

    const generalReturn = await consumptionReturn(
      general.fixture,
      general.admin,
    );
    expect(generalReturn).toMatchObject({
      state: "ready",
      dueDate: "2027-05-31",
    });
    const one = boxes(generalReturn, "consumption_schedule_1_3");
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
    const two = boxes(generalReturn, "consumption_schedule_2_3");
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
    expect(boxes(generalReturn, "consumption_1")).toMatchObject({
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
      ...defaults,
      badDebtsStandard: 560_000,
      simplifiedClassBySubAccount: [
        { subAccountCode: "counter", businessClass: 2 },
        { subAccountCode: "online", businessClass: 4 },
      ],
    });
    const simpleReturn = await consumptionReturn(simple.fixture, simple.admin);
    expect(simpleReturn.state).toBe("ready");
    expect(boxes(simpleReturn, "consumption_schedule_4_3")).toMatchObject({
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
    });
    expect(boxes(simpleReturn, "consumption_schedule_5_3")).toMatchObject({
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
    });
    expect(boxes(simpleReturn, "consumption_1")).toMatchObject({
      "①": 28_239_000,
      "②": 1_925_430,
      "④": 1_439_680,
      "⑨": 320_200,
      "⑮": 27_494_781,
      "⑳": 90_300,
      "㉖": 410_500,
    });

    // 3. An exempt shop has no return.
    const exempt = await shop("exempt");
    await exempt.post(
      "2026-05-31",
      "売上",
      "credit",
      sale("sales_8_reduced"),
      3_000_000,
    );
    expect(await consumptionReturn(exempt.fixture, exempt.admin)).toMatchObject(
      { state: "not_needed", reason: "exempt", forms: [], totals: [] },
    );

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

    writeArtifact("plan-113/books-consumption-tax.json", {
      sources: [
        "https://www.nta.go.jp/publication/pamph/shohi/kaisei/yoshiki/pdf/202411_01.pdf",
        "https://www.nta.go.jp/publication/pamph/shohi/kaisei/yoshiki/pdf/202411_02.pdf",
      ],
      general: generalReturn,
      simplified: simpleReturn,
    });
  },
);
