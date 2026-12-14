// The rule table of Japan for the first tax year of Plan 113: a business
// year that starts from 1 April 2026 to 31 March 2027, and the calendar
// years 2026 and 2027 of a sole proprietor. Each row was read at its source
// on 13 December 2026: the law at e-Gov, or the page of the National Tax
// Agency or of the Tokyo tax office.
//
// - A limit that the law states as "under" (未満) is the first amount that
//   is outside; a limit stated as "at most" (以下) is the last amount that is
//   inside. The note of the row says which.
// - A row whose source gives no start date starts on 1 April 2026: the table
//   makes no statement about an earlier year.
// - The scope is a small company of the plan: capital of ¥100M or less, one
//   place of business in the 23 wards of Tokyo, no group, no income outside
//   Japan. The rows of a sole proprietor are the short set of phase 9.
// - Before the next tax year, a person reads each row that ends on 31 March
//   2027 again: the special rate and the entertainment limit end there.
// - The dates of the invoice rules are the ones of the ledger contract
//   (`JP_INVOICE_STATES`), which the engine credits a purchase with: the rows
//   here add the source.
import {
  JP_INVOICE_STATES,
  type LedgerBooksForm,
} from "@kiji-kinetics/ledger-contracts";

import { BOOKS_SMALL_AMOUNT_LIMIT } from "./books-view.ts";
import { TAX_RULE_NO_END, type TaxChoice, type TaxRule } from "./tax-rules.ts";

const READ_ON = "2026-12-13";
/**
 * The first day of a row with no date of its own: each such rule has held
 * since this day at least, so a return of 2020 or later finds it. A rule
 * that began later, such as the defence special corporate tax, names its
 * own first day.
 */
const TABLE_START = "2020-01-01";
/** The defence special corporate tax: business years from 1 April 2026. */
const DEFENCE_TAX_START = "2026-04-01";

type Source = TaxRule["sources"][number];

/** The second read of the corporate and the Tokyo rows (the review of Plan 113). */
const SECOND_READ_ON = "2026-12-14";

function law(cite: string, lawId: string, readOn = READ_ON): Source {
  return {
    cite,
    url: `https://laws.e-gov.go.jp/law/${lawId}`,
    readOn,
  };
}
function page(cite: string, url: string, readOn = READ_ON): Source {
  return { cite, url, readOn };
}
function answer(code: string, folder: string): Source {
  return page(
    `国税庁 タックスアンサー No.${code}`,
    `https://www.nta.go.jp/taxes/shiraberu/taxanswer/${folder}/${code}.htm`,
  );
}

const CORPORATE_TAX_ACT = "340AC0000000034";
const CORPORATE_TAX_ORDER = "340CO0000000097";
const INCOME_TAX_ORDER = "340CO0000000096";
const SPECIAL_MEASURES_ACT = "332AC0000000026";
const LOCAL_CORPORATE_TAX_ACT = "426AC0000000011";
const DEFENCE_FUNDING_ACT = "505AC0000000069";
const CONSUMPTION_TAX_ACT = "363AC0000000108";
const CONSUMPTION_TAX_ORDER = "363CO0000000360";
const LOCAL_TAX_ACT = "325AC0000000226";
const GENERAL_TAX_ACT = "337AC0000000066";
const USEFUL_LIFE_ORDER = "340M50000040015";
const SPECIAL_BUSINESS_TAX_ACT = "431AC0000000004";

const TOKYO_CORPORATE_PAGE = page(
  "東京都主税局 法人事業税・法人都民税",
  "https://www.tax.metro.tokyo.lg.jp/kazei/work/houjinji",
);
const TOKYO_SOLE_PAGE = page(
  "東京都主税局 個人事業税",
  "https://www.tax.metro.tokyo.lg.jp/kazei/work/kojin_ji",
);
/** The rows of the return of depreciable assets were read on 14 December 2026. */
const ASSET_RETURN_READ_ON = "2026-12-14";
const TOKYO_ASSET_GUIDE: Source = {
  cite: "東京都主税局 令和9年度 固定資産税（償却資産）申告の手引き",
  url: "https://www.tax.metro.tokyo.lg.jp/documents/d/tax/R9_shinkokutebiki_mihiraki",
  readOn: ASSET_RETURN_READ_ON,
};
const INVOICE_QA_113 = page(
  "国税庁 インボイスQ&A 問113（令和8年4月改訂）",
  "https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa/113.pdf",
);
const FOOD_RATE_SITE = page(
  "国税庁 消費税率引下げ特設サイト（令和8年9月15日 閣議決定の大綱）",
  "https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/zeiritsuhikisage.htm",
);
const BLUE_DEDUCTION_CHART = page(
  "国税庁 青色申告特別控除の適用判定フローチャート（令和9年分から）",
  "https://www.nta.go.jp/taxes/shiraberu/shinkoku/kojin_jigyo/0026011-122.pdf",
);

/** The first day of the invoice system (適格請求書等保存方式). */
const INVOICE_SYSTEM_START = "2023-10-01";

function dayAfter(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** The credit steps of an invoice state of the contract, each with its first day. */
function invoiceSteps(code: string) {
  const steps =
    JP_INVOICE_STATES.find((state) => state.code === code)?.creditSteps ?? [];
  return steps.map((step, index) => ({
    validFrom:
      index === 0
        ? INVOICE_SYSTEM_START
        : dayAfter(steps[index - 1]?.until ?? INVOICE_SYSTEM_START),
    validUntil: step.until,
    creditPercent: step.creditPercent,
  }));
}
const SMALL_AMOUNT_END =
  invoiceSteps("small_amount").at(-1)?.validUntil ?? INVOICE_SYSTEM_START;

const COMPANY: readonly LedgerBooksForm[] = ["company"];
const SOLE: readonly LedgerBooksForm[] = ["sole_proprietor"];
const BOTH: readonly LedgerBooksForm[] = ["company", "sole_proprietor"];

type RuleInput = Readonly<{
  key: string;
  nameEn: string;
  nameJa: string;
  value: number;
  unit: TaxRule["unit"];
  forms?: readonly LedgerBooksForm[];
  dateOf: TaxRule["dateOf"];
  validFrom?: string;
  validUntil?: string;
  status?: TaxRule["status"];
  note?: string;
  sources: readonly Source[];
}>;

function rule(input: RuleInput): TaxRule {
  return {
    key: input.key,
    nameEn: input.nameEn,
    nameJa: input.nameJa,
    value: input.value,
    unit: input.unit,
    forms: [...(input.forms ?? COMPANY)],
    dateOf: input.dateOf,
    validFrom: input.validFrom ?? TABLE_START,
    validUntil: input.validUntil ?? TAX_RULE_NO_END,
    status: input.status ?? "law",
    note: input.note ?? "",
    sources: [...input.sources],
  };
}

const corporateTax: readonly TaxRule[] = [
  rule({
    key: "corporate.rate.standard",
    nameEn: "Corporate tax rate",
    nameJa: "法人税の税率",
    value: 23.2,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: "2018-04-01",
    sources: [
      law("法人税法 第66条第1項", CORPORATE_TAX_ACT),
      answer("5759", "hojin"),
    ],
  }),
  rule({
    key: "corporate.rate.small_company",
    nameEn: "Rate of a small company on income up to the limit",
    nameJa: "中小法人の軽減税率（年800万円以下の部分）",
    value: 19,
    unit: "percent",
    dateOf: "business_year_start",
    note: "The rate of the law. The special rate replaces it while that row is valid.",
    sources: [law("法人税法 第66条第2項", CORPORATE_TAX_ACT)],
  }),
  rule({
    key: "corporate.rate.small_company_special",
    nameEn: "Special rate of a small company on income up to the limit",
    nameJa: "中小企業者等の法人税率の特例",
    value: 15,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: "2012-04-01",
    validUntil: "2027-03-31",
    note: "For a company with capital of ¥100M or less at the year end that no large company owns. The return names it on the list of applied special measures (適用額明細書).",
    sources: [
      law("租税特別措置法 第42条の3の2", SPECIAL_MEASURES_ACT),
      answer("5759", "hojin"),
    ],
  }),
  rule({
    key: "corporate.rate.small_company_special_large_income",
    nameEn:
      "Special rate of a small company on income up to the limit, in a year with large income",
    nameJa:
      "中小企業者等の法人税率の特例（所得の金額が年10億円を超える事業年度）",
    value: 17,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: "2025-04-01",
    validUntil: "2027-03-31",
    note: "In place of the special rate, on the first ¥8M × months / 12 of income, when the income of the year is above ¥1,000M × months / 12. The rest of the income keeps the standard rate.",
    sources: [
      law("租税特別措置法 第42条の3の2第1項, 第3項", SPECIAL_MEASURES_ACT),
      answer("5759", "hojin"),
    ],
  }),
  rule({
    key: "corporate.rate.small_company_special_income_limit",
    nameEn:
      "Income of the year above which the special rate of a small company is 17%, for 12 months",
    nameJa: "中小企業者等の法人税率の特例の所得基準（年10億円）",
    value: 1_000_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    validFrom: "2025-04-01",
    validUntil: "2027-03-31",
    note: "Above this amount. For a year under 12 months: the amount × months / 12; a part of a month is a whole month.",
    sources: [
      law(
        "租税特別措置法 第42条の3の2第1項, 第3項, 第4項",
        SPECIAL_MEASURES_ACT,
      ),
    ],
  }),
  rule({
    key: "corporate.rate.small_company_income_limit",
    nameEn: "Income limit of the small company rate, for 12 months",
    nameJa: "軽減税率の適用所得（年800万円）",
    value: 8_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    note: "At most this amount. For a year under 12 months: the amount × months / 12.",
    sources: [law("法人税法 第66条第2項, 第4項", CORPORATE_TAX_ACT)],
  }),
  rule({
    key: "corporate.small_company.capital_limit",
    nameEn: "Capital limit of a small company",
    nameJa: "中小法人の資本金の額（1億円以下）",
    value: 100_000_000,
    unit: "yen",
    dateOf: "business_year_end",
    note: "At most this amount, at the end of the year.",
    sources: [
      law("法人税法 第66条第2項", CORPORATE_TAX_ACT),
      answer("5759", "hojin"),
    ],
  }),
  rule({
    key: "corporate.local_corporate_tax.rate",
    nameEn: "Local corporate tax rate, on the corporate tax",
    nameJa: "地方法人税の税率",
    value: 10.3,
    unit: "percent",
    dateOf: "business_year_start",
    sources: [law("地方法人税法 第10条", LOCAL_CORPORATE_TAX_ACT)],
  }),
  rule({
    key: "corporate.defence_tax.rate",
    nameEn: "Defence special corporate tax rate",
    nameJa: "防衛特別法人税の税率",
    value: 4,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: DEFENCE_TAX_START,
    note: "On the corporate tax of the year less the basic deduction. A new tax of the business years that start from 1 April 2026.",
    sources: [
      law(
        "我が国の防衛力の抜本的な強化等のために必要な財源の確保に関する特別措置法 第11条, 第14条",
        DEFENCE_FUNDING_ACT,
      ),
    ],
  }),
  rule({
    key: "corporate.defence_tax.rate",
    nameEn: "Defence special corporate tax rate, before the tax began",
    nameJa:
      "防衛特別法人税の税率（令和8年4月1日前に開始する事業年度：課税なし）",
    value: 0,
    unit: "percent",
    dateOf: "business_year_start",
    validUntil: "2026-03-31",
    note: "A business year that starts before 1 April 2026 pays no defence special corporate tax.",
    sources: [
      law(
        "我が国の防衛力の抜本的な強化等のために必要な財源の確保に関する特別措置法 第11条（課税事業年度）",
        DEFENCE_FUNDING_ACT,
      ),
    ],
  }),
  rule({
    key: "corporate.defence_tax.basic_deduction",
    nameEn:
      "Basic deduction of the defence special corporate tax, for 12 months",
    nameJa: "防衛特別法人税の基礎控除額（年500万円）",
    value: 5_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    validFrom: DEFENCE_TAX_START,
    note: "For a year under 12 months: the amount × months / 12. A company with corporate tax at or under it pays none.",
    sources: [
      law(
        "我が国の防衛力の抜本的な強化等のために必要な財源の確保に関する特別措置法 第13条第3項, 第8項",
        DEFENCE_FUNDING_ACT,
      ),
    ],
  }),
  rule({
    key: "corporate.defence_tax.basic_deduction",
    nameEn:
      "Basic deduction of the defence special corporate tax, before the tax began",
    nameJa:
      "防衛特別法人税の基礎控除額（令和8年4月1日前に開始する事業年度：課税なし）",
    value: 0,
    unit: "yen",
    dateOf: "business_year_start",
    validUntil: "2026-03-31",
    note: "No tax, so no deduction.",
    sources: [
      law(
        "我が国の防衛力の抜本的な強化等のために必要な財源の確保に関する特別措置法 第11条（課税事業年度）",
        DEFENCE_FUNDING_ACT,
      ),
    ],
  }),
  rule({
    key: "corporate.return.due_months",
    nameEn: "Months from the year end to the due date of the return",
    nameJa: "確定申告書の提出期限（事業年度終了の日の翌日から2月以内）",
    value: 2,
    unit: "months",
    dateOf: "business_year_end",
    sources: [law("法人税法 第74条第1項", CORPORATE_TAX_ACT)],
  }),
  rule({
    key: "corporate.interim.prior_tax_limit",
    nameEn:
      "Six-month amount of the last year's tax under which no interim return is due",
    nameJa: "中間申告を要しない金額（10万円以下）",
    value: 100_000,
    unit: "yen",
    dateOf: "business_year_start",
    note: "At most this amount, or no amount: no interim return. A first year has none.",
    sources: [law("法人税法 第71条第1項", CORPORATE_TAX_ACT)],
  }),
  rule({
    key: "corporate.e_filing.capital_limit",
    nameEn: "Capital above which a company must file through e-Tax",
    nameJa: "電子申告の義務化（資本金の額が1億円を超える法人）",
    value: 100_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    validFrom: "2020-04-01",
    note: "Capital above this amount at the start of the year: e-Tax only. Each other company may file on paper. The duty began with the business years that start from 1 April 2020.",
    sources: [
      law("法人税法 第75条の4第2項", CORPORATE_TAX_ACT),
      page(
        "国税庁 C1-1 法人税、地方法人税及び防衛特別法人税の申告",
        "https://www.nta.go.jp/taxes/tetsuzuki/shinsei/annai/hojin/shinkoku/01.htm",
      ),
    ],
  }),
  rule({
    key: "corporate.loss.carry_forward_years",
    nameEn: "Years that a blue-return loss carries forward",
    nameJa: "欠損金の繰越期間",
    value: 10,
    unit: "years",
    dateOf: "business_year_start",
    validFrom: "2018-04-01",
    note: "The date is the start of the year of the loss. A later year uses the loss when it starts at most this many years after the start of the year of the loss (開始の日前10年以内に開始した事業年度). The company files a return for each year after it and keeps the books.",
    sources: [
      law("法人税法 第57条第1項", CORPORATE_TAX_ACT),
      answer("5762", "hojin"),
    ],
  }),
  rule({
    key: "corporate.loss.small_company_deduction_percent",
    nameEn:
      "Part of the income that a small company may set against earlier losses",
    nameJa: "中小法人等の欠損金の控除限度",
    value: 100,
    unit: "percent",
    dateOf: "business_year_start",
    note: "Each other company: 50% of the income.",
    sources: [
      law("法人税法 第57条", CORPORATE_TAX_ACT),
      answer("5762", "hojin"),
    ],
  }),
  rule({
    key: "corporate.loss.carry_back_years",
    nameEn: "Years that a small company may carry a loss back for a refund",
    nameJa: "欠損金の繰戻しによる還付",
    value: 1,
    unit: "years",
    dateOf: "business_year_end",
    note: "A blue-return small company claims the refund with the return of the loss year, by its due date. The rule is stopped for each other company until 31 March 2028.",
    sources: [
      law("法人税法 第80条", CORPORATE_TAX_ACT),
      law("租税特別措置法 第66条の12", SPECIAL_MEASURES_ACT),
      answer("5763", "hojin"),
    ],
  }),
  rule({
    key: "corporate.blue_return.application_months",
    nameEn: "Months from the founding day to the blue return application",
    nameJa: "青色申告の承認申請の期限（設立の日以後3月を経過した日の前日）",
    value: 3,
    unit: "months",
    dateOf: "event",
    note: "The day before the earlier of 3 months after the founding day and the end of the first year. In a later year: the day before the year starts.",
    sources: [law("法人税法 第122条", CORPORATE_TAX_ACT)],
  }),
];

const entertainmentAndPay: readonly TaxRule[] = [
  rule({
    key: "corporate.entertainment.fixed_limit",
    nameEn:
      "Yearly entertainment cost that a small company deducts, for 12 months",
    nameJa: "交際費等の定額控除限度額（年800万円）",
    value: 8_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    validFrom: "2014-04-01",
    validUntil: "2027-03-31",
    note: "For capital of ¥100M or less at the year end. For a year under 12 months: the amount × months / 12.",
    sources: [
      law("租税特別措置法 第61条の4第2項", SPECIAL_MEASURES_ACT),
      answer("5265", "hojin"),
    ],
  }),
  rule({
    key: "corporate.entertainment.dining_percent",
    nameEn:
      "Part of the dining costs that a company deducts in place of the fixed limit",
    nameJa: "接待飲食費の50％相当額",
    value: 50,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: "2014-04-01",
    validUntil: "2027-03-31",
    sources: [
      law("租税特別措置法 第61条の4第1項", SPECIAL_MEASURES_ACT),
      answer("5265", "hojin"),
    ],
  }),
  rule({
    key: "corporate.entertainment.meal_per_person_limit",
    nameEn: "Meal cost for each person that is no entertainment cost",
    nameJa: "交際費等から除かれる飲食費（1人当たり10,000円以下）",
    value: 10_000,
    unit: "yen",
    dateOf: "event",
    validFrom: "2024-04-01",
    note: "At most this amount, by the tax method of the books. The company keeps the date, the people and their relation, the count, the amount and the place. A meal only for the company's own directors, staff or their family is outside.",
    sources: [answer("5265", "hojin")],
  }),
  rule({
    key: "corporate.director_pay.change_window_months",
    nameEn:
      "Months from the year start in which a change of regular director pay is deductible",
    nameJa: "定期同額給与の改定期限（会計期間開始の日から3月を経過する日）",
    value: 3,
    unit: "months",
    dateOf: "business_year_start",
    note: "A rise outside this window: the part above the pay before it, for each month after it, is not deductible (the answer of the tax agency below).",
    sources: [
      law("法人税法施行令 第69条第1項第1号イ", CORPORATE_TAX_ORDER),
      answer("5211", "hojin"),
      page(
        "国税庁 質疑応答事例 法人税 定期給与の額を改定した場合の損金不算入額（定期同額給与）",
        "https://www.nta.go.jp/law/shitsugi/hojin/11/03.htm",
      ),
    ],
  }),
  rule({
    key: "corporate.director_pay.notice_months_after_resolution",
    nameEn: "Months from the resolution to the notice of fixed director pay",
    nameJa: "事前確定届出給与の届出期限（決議をした日から1月を経過する日）",
    value: 1,
    unit: "months",
    dateOf: "event",
    note: "The due date is the earlier of this one and the one from the year start.",
    sources: [answer("5211", "hojin")],
  }),
  rule({
    key: "corporate.director_pay.notice_months_after_year_start",
    nameEn: "Months from the year start to the notice of fixed director pay",
    nameJa: "事前確定届出給与の届出期限（会計期間開始の日から4月を経過する日）",
    value: 4,
    unit: "months",
    dateOf: "business_year_start",
    sources: [answer("5211", "hojin")],
  }),
];

/** The small-asset rule: 第67条の5 for a company, 第28条の2 for a sole proprietor. */
const SMALL_ASSET_SOURCES = [
  law("租税特別措置法 第67条の5", SPECIAL_MEASURES_ACT),
  answer("5408", "hojin"),
  law("租税特別措置法 第28条の2", SPECIAL_MEASURES_ACT),
  answer("2100", "shotoku"),
];

const assets: readonly TaxRule[] = [
  rule({
    key: "assets.expense.cost_limit",
    nameEn: "Cost under which an asset is an expense of the year",
    nameJa: "少額の減価償却資産（取得価額10万円未満）",
    value: 100_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    note: "Under this amount, for each unit that is usually traded as one. The books record the whole cost as an expense in the year of first use.",
    sources: [
      law("法人税法施行令 第133条", CORPORATE_TAX_ORDER),
      answer("5403", "hojin"),
      answer("2100", "shotoku"),
    ],
  }),
  rule({
    key: "assets.three_year.cost_limit",
    nameEn: "Cost under which an asset may go in three equal years",
    nameJa: "一括償却資産（取得価額20万円未満）",
    value: 200_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    note: "Under this amount. The return adds 別表十六(八).",
    sources: [
      law("法人税法施行令 第133条の2", CORPORATE_TAX_ORDER),
      answer("5403", "hojin"),
      answer("2100", "shotoku"),
    ],
  }),
  rule({
    key: "assets.three_year.years",
    nameEn: "Years of the three-year write-off",
    nameJa: "一括償却資産の償却期間",
    value: 3,
    unit: "years",
    forms: BOTH,
    dateOf: "event",
    sources: [
      law("法人税法施行令 第133条の2", CORPORATE_TAX_ORDER),
      answer("2100", "shotoku"),
    ],
  }),
  rule({
    key: "assets.small_company.cost_limit",
    nameEn: "Cost under which a blue-return small company expenses an asset",
    nameJa: "中小企業者等の少額減価償却資産（取得価額30万円未満）",
    value: 300_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2006-04-01",
    validUntil: "2026-03-31",
    note: "Under this amount. The date is the day that the company got the asset.",
    sources: SMALL_ASSET_SOURCES,
  }),
  rule({
    key: "assets.small_company.cost_limit",
    nameEn: "Cost under which a blue-return small company expenses an asset",
    nameJa: "中小企業者等の少額減価償却資産（取得価額40万円未満）",
    value: 400_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2026-04-01",
    validUntil: "2029-03-31",
    note: "Under this amount; the 2026 reform raised it. The date is the day that the company got the asset. The books record the whole cost as an expense in the year of first use, and the return adds 別表十六(七). Not with the rule under ¥100,000 or the three-year rule for the same asset.",
    sources: SMALL_ASSET_SOURCES,
  }),
  rule({
    key: "assets.small_company.yearly_total_limit",
    nameEn: "Yearly total of the small-company asset rule, for 12 months",
    nameJa: "少額減価償却資産の取得価額の合計額の限度（年300万円）",
    value: 3_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "business_year_start",
    note: "The assets count up to this total. For a year under 12 months: the amount × months / 12, and a part of a month is a month.",
    sources: SMALL_ASSET_SOURCES,
  }),
  rule({
    key: "assets.small_company.staff_limit",
    nameEn:
      "Regular staff at or under which the small-company asset rule applies",
    nameJa: "少額減価償却資産の特例の従業員数基準（400人以下）",
    value: 400,
    unit: "people",
    dateOf: "event",
    validFrom: "2026-04-01",
    validUntil: "2029-03-31",
    note: "At most this number; 500 for an asset from before 1 April 2026.",
    sources: SMALL_ASSET_SOURCES,
  }),
  rule({
    key: "assets.small_company.staff_limit",
    nameEn:
      "Regular staff at or under which the small-company asset rule applies, before 1 April 2026",
    nameJa: "少額減価償却資産の特例の従業員数基準（500人以下）",
    value: 500,
    unit: "people",
    dateOf: "event",
    validFrom: "2020-04-01",
    validUntil: "2026-03-31",
    note: "At most this number, for an asset from 1 April 2020 to 31 March 2026.",
    sources: SMALL_ASSET_SOURCES,
  }),
  rule({
    key: "assets.short_year.rate_decimals",
    nameEn: "Decimals of the depreciation rate of a year under 12 months",
    nameJa:
      "事業年度が1年に満たない場合の償却率の端数（小数点以下3位未満切上げ）",
    value: 3,
    unit: "number",
    dateOf: "business_year_start",
    validFrom: "2007-04-01",
    note: "The rate × the months of the year / 12, rounded up at this decimal. The test of the guarantee amount uses the rate of a whole year, and the guarantee rate is not changed.",
    sources: [
      law("減価償却資産の耐用年数等に関する省令 第5条第2項", USEFUL_LIFE_ORDER),
      page(
        "国税庁 耐用年数の適用等に関する取扱通達 5-1-1",
        "https://www.nta.go.jp/law/tsutatsu/kobetsu/sonota/700525/05/05_01.htm",
      ),
    ],
  }),
  rule({
    key: "assets.deferred.free_write_off",
    nameEn: "Founding and opening costs: any amount in any year",
    nameJa: "創立費・開業費の償却限度額（その繰延資産の額）",
    value: 100,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2007-04-01",
    note: "The limit of a year is the whole amount that is left, so the shop chooses the year and the amount. A sole proprietor has opening costs only.",
    sources: [
      law("法人税法施行令 第14条第1項, 第64条第1項第1号", CORPORATE_TAX_ORDER),
      law("所得税法施行令 第7条第1項, 第137条第3項", INCOME_TAX_ORDER),
    ],
  }),
  rule({
    key: "assets.depreciation.last_book_value",
    nameEn: "Book value that stays at the end of the useful life",
    nameJa: "備忘価額",
    value: 1,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2007-04-01",
    sources: [answer("5410", "hojin"), answer("2100", "shotoku")],
  }),
];

/**
 * The special rule of a small invoice issuer (平成28年改正法 附則第51条の2
 * and 第51条の3), read on 14 December 2026: the questions and answers of the
 * tax office, and the guide of 付表6 in the forms of the consumption tax.
 */
const SMALL_ISSUER_READ_ON = "2026-12-14";
function smallIssuerSource(cite: string, path: string): Source {
  return {
    cite,
    url: `https://www.nta.go.jp/${path}`,
    readOn: SMALL_ISSUER_READ_ON,
  };
}
const SMALL_ISSUER_QA =
  "taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa";
const SMALL_ISSUER_FORMS = "law/tsutatsu/kobetsu/kansetsu/951225";
const SMALL_ISSUER_QA_114 = smallIssuerSource(
  "国税庁 インボイスQ&A 問114（2割特例、28年改正法附則51の2①②③）",
  `${SMALL_ISSUER_QA}/114.pdf`,
);
const SMALL_ISSUER_QA_115 = smallIssuerSource(
  "国税庁 インボイスQ&A 問115（2割特例の適用ができない課税期間）",
  `${SMALL_ISSUER_QA}/115.pdf`,
);
const SMALL_ISSUER_QA_114_2 = smallIssuerSource(
  "国税庁 インボイスQ&A 問114-2（3割特例、28年改正法附則51の3①②③）",
  `${SMALL_ISSUER_QA}/114-2.pdf`,
);
const SMALL_ISSUER_QA_115_2 = smallIssuerSource(
  "国税庁 インボイスQ&A 問115-2（3割特例の適用ができない課税期間）",
  `${SMALL_ISSUER_QA}/115-2.pdf`,
);
const SMALL_ISSUER_FORM_20 = smallIssuerSource(
  "国税庁 消費税関係申告書等の様式 付表6（令和5年10月1日以後終了課税期間用）",
  `${SMALL_ISSUER_FORMS}/pdf/youryou_029.pdf`,
);
const SMALL_ISSUER_FORM_30 = smallIssuerSource(
  "国税庁 消費税関係申告書等の様式 付表6（令和8年10月1日以後開始する課税期間用）",
  `${SMALL_ISSUER_FORMS}/pdf2/youryou_032.pdf`,
);
const consumptionTax: readonly TaxRule[] = [
  rule({
    key: "consumption.rate.standard.national",
    nameEn: "Consumption tax, standard rate, national part",
    nameJa: "消費税率（標準税率）",
    value: 7.8,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2019-10-01",
    note: "With the local part: 10%.",
    sources: [
      law("消費税法 第29条第1号", CONSUMPTION_TAX_ACT),
      answer("6303", "shohi"),
    ],
  }),
  rule({
    key: "consumption.rate.reduced.national",
    nameEn: "Consumption tax, reduced rate, national part",
    nameJa: "消費税率（軽減税率）",
    value: 6.24,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2019-10-01",
    note: "With the local part: 8%. Food and drink that is not alcohol and not a meal served at tables of the shop, and newspapers on a subscription.",
    sources: [
      law("消費税法 第29条第2号", CONSUMPTION_TAX_ACT),
      answer("6303", "shohi"),
      answer("6102", "shohi"),
    ],
  }),
  rule({
    key: "consumption.rate.food_temporary.national",
    nameEn: "Consumption tax on food for two years, national part",
    nameJa: "飲食料品に係る消費税率の臨時的な引下げ（国税分）",
    value: 0.78,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2027-04-01",
    validUntil: "2029-03-31",
    status: "announced",
    note: "With the local part: 1%. The same food as the reduced rate; newspapers stay at 8%. Decided by the Cabinet on 15 September 2026; the tax office says that it applies when the Diet passes the law.",
    sources: [FOOD_RATE_SITE],
  }),
  rule({
    key: "consumption.rate.local.numerator",
    nameEn:
      "Local consumption tax, as parts of the national tax: the upper number",
    nameJa: "地方消費税の税率（78分の22）の分子",
    value: 22,
    unit: "number",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2019-10-01",
    sources: [
      law("地方税法 第72条の83", LOCAL_TAX_ACT),
      answer("6303", "shohi"),
    ],
  }),
  rule({
    key: "consumption.rate.local.denominator",
    nameEn:
      "Local consumption tax, as parts of the national tax: the lower number",
    nameJa: "地方消費税の税率（78分の22）の分母",
    value: 78,
    unit: "number",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2019-10-01",
    sources: [
      law("地方税法 第72条の83", LOCAL_TAX_ACT),
      answer("6303", "shohi"),
    ],
  }),
  rule({
    key: "consumption.credit.full_credit_sales_limit",
    nameEn:
      "Taxable sales of a year at or under which the whole input tax counts",
    nameJa: "仕入税額の全額控除ができる課税売上高（5億円以下）",
    value: 500_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "With a taxable sales ratio of 95% or more. A period under 12 months: the sales × 12 / its months.",
    sources: [law("消費税法 第30条第2項, 第6項", CONSUMPTION_TAX_ACT)],
  }),
  rule({
    key: "consumption.credit.full_credit_ratio_percent",
    nameEn: "Taxable sales ratio at or above which the whole input tax counts",
    nameJa: "仕入税額の全額控除ができる課税売上割合（95％以上）",
    value: 95,
    unit: "percent",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "Under this ratio the input tax is split between taxable and other sales.",
    sources: [law("消費税法 第30条第2項", CONSUMPTION_TAX_ACT)],
  }),
  rule({
    key: "national_tax.base_rounding_unit",
    nameEn: "Unit under which a tax base of a national tax is dropped",
    nameJa: "国税の課税標準の端数計算（千円未満切捨て）",
    value: 1000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2019-10-01",
    sources: [law("国税通則法 第118条第1項", GENERAL_TAX_ACT)],
  }),
  rule({
    key: "national_tax.amount_rounding_unit",
    nameEn: "Unit under which the amount of a national tax is dropped",
    nameJa: "国税の確定金額の端数計算（百円未満切捨て）",
    value: 100,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2019-10-01",
    sources: [law("国税通則法 第119条第1項", GENERAL_TAX_ACT)],
  }),
  rule({
    key: "consumption.exempt.base_period_sales_limit",
    nameEn:
      "Taxable sales of the base period at or under which a shop is exempt",
    nameJa: "納税義務の免除（基準期間の課税売上高1,000万円以下）",
    value: 10_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "At most this amount. The base period is the business year two years before, or the calendar year two years before. A registered invoice issuer is never exempt.",
    sources: [
      law("消費税法 第9条第1項", CONSUMPTION_TAX_ACT),
      answer("6501", "shohi"),
    ],
  }),
  rule({
    key: "consumption.exempt.specified_period_limit",
    nameEn:
      "Sales or pay of the first six months of the last year above which a shop is taxable",
    nameJa: "特定期間における課税売上高又は給与等支払額（1,000万円超）",
    value: 10_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "Above this amount: taxable. The shop may test the taxable sales or the total pay; it chooses.",
    sources: [answer("6501", "shohi")],
  }),
  rule({
    key: "consumption.exempt.new_company_capital_limit",
    nameEn:
      "Capital at or above which a new company is taxable from its first year",
    nameJa: "新設法人の納税義務の免除の特例（資本金1,000万円以上）",
    value: 10_000_000,
    unit: "yen",
    dateOf: "tax_period_start",
    note: "At or above this amount at the start of a year that has no base period.",
    sources: [answer("6503", "shohi")],
  }),
  rule({
    key: "consumption.simplified.base_period_sales_limit",
    nameEn:
      "Taxable sales of the base period at or under which the simplified method is open",
    nameJa: "簡易課税制度（基準期間の課税売上高5,000万円以下）",
    value: 50_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "At most this amount. The shop files the choice by the day before the period starts.",
    sources: [
      law("消費税法 第37条第1項", CONSUMPTION_TAX_ACT),
      answer("6505", "shohi"),
    ],
  }),
  ...(
    [
      [1, 90, "Wholesale", "第1種事業（卸売業）"],
      [
        2,
        80,
        "Retail of goods that the shop bought and did not change",
        "第2種事業（小売業）",
      ],
      [
        3,
        70,
        "Making, with making and selling in the own shop",
        "第3種事業（製造業、製造小売業を含む）",
      ],
      [
        4,
        60,
        "Each other trade, such as a café or restaurant",
        "第4種事業（飲食店業など）",
      ],
      [5, 50, "Services", "第5種事業（サービス業等）"],
      [6, 40, "Real estate", "第6種事業（不動産業）"],
    ] as const
  ).map(([kind, percent, nameEn, nameJa]) =>
    rule({
      key: `consumption.simplified.deemed_purchase_rate.class_${kind}`,
      nameEn: `Deemed purchase rate, class ${kind}: ${nameEn}`,
      nameJa: `みなし仕入率 ${nameJa}`,
      value: percent,
      unit: "percent",
      forms: BOTH,
      dateOf: "tax_period_start",
      sources: [
        law("消費税法施行令 第57条", CONSUMPTION_TAX_ORDER),
        answer("6505", "shohi"),
        answer("6509", "shohi"),
      ],
    }),
  ),
  rule({
    key: "consumption.simplified.main_class_share",
    nameEn:
      "Share of one class at or above which its rate counts for all sales",
    nameJa: "簡易課税の特例計算（1種類の事業が75％以上）",
    value: 75,
    unit: "percent",
    forms: BOTH,
    dateOf: "tax_period_start",
    sources: [answer("6505", "shohi")],
  }),
  rule({
    key: "consumption.simplified.lock_years",
    nameEn: "Years that the simplified method stays after the choice",
    nameJa: "簡易課税制度選択の継続適用期間",
    value: 2,
    unit: "years",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "The planned food rate has a way out of the lock for the period that holds 1 April 2027.",
    sources: [answer("6505", "shohi"), FOOD_RATE_SITE],
  }),
  rule({
    key: "consumption.return.due_months",
    nameEn: "Months from the period end to the due date of the return",
    nameJa: "消費税の確定申告期限（課税期間の末日の翌日から2月以内）",
    value: 2,
    unit: "months",
    dateOf: "event",
    sources: [
      law("消費税法 第45条第1項", CONSUMPTION_TAX_ACT),
      answer("6601", "shohi"),
    ],
  }),
  rule({
    key: "consumption.return.sole_due_day",
    nameEn: "Due day of the consumption tax return of a sole proprietor",
    nameJa: "個人事業者の消費税の確定申告期限（3月31日）",
    value: 331,
    unit: "month_day",
    forms: SOLE,
    dateOf: "calendar_year",
    note: "Of the next year.",
    sources: [answer("6601", "shohi")],
  }),
  rule({
    key: "consumption.interim.prior_tax_limit",
    nameEn:
      "National tax of the last period above which an interim return is due",
    nameJa: "中間申告（直前の課税期間の確定消費税額48万円超）",
    value: 480_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    note: "Above this amount.",
    sources: [answer("6609", "shohi")],
  }),
  ...invoiceSteps("transitional").map((step) =>
    rule({
      key: "consumption.invoice.transition.credit_percent",
      nameEn: "Part of the input tax that counts with no qualified invoice",
      nameJa: "免税事業者等からの仕入れに係る経過措置",
      value: step.creditPercent,
      unit: "percent",
      forms: BOTH,
      dateOf: "event",
      validFrom: step.validFrom,
      validUntil: step.validUntil,
      note: "The date is the day of the purchase. The books name the purchase as one of this rule, and the shop keeps a bill or a receipt that names the seller.",
      sources: [INVOICE_QA_113, answer("6498", "shohi")],
    }),
  ),
  rule({
    key: "consumption.invoice.transition.supplier_yearly_limit",
    nameEn:
      "Purchases from one seller in a year above which the transition rule stops",
    nameJa:
      "経過措置の適用上限（一の免税事業者等からの課税仕入れ 税込み10億円）",
    value: 1_000_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    validFrom: "2024-10-01",
    validUntil: "2026-09-30",
    note: "With tax. The part above it gets no credit.",
    sources: [INVOICE_QA_113],
  }),
  rule({
    key: "consumption.invoice.transition.supplier_yearly_limit",
    nameEn:
      "Purchases from one seller in a year above which the transition rule stops",
    nameJa:
      "経過措置の適用上限（一の免税事業者等からの課税仕入れ 税込み1億円）",
    value: 100_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "tax_period_start",
    validFrom: "2026-10-01",
    validUntil: "2031-09-30",
    note: "With tax; the 2026 reform lowered it. The part above it gets no credit.",
    sources: [INVOICE_QA_113, answer("6498", "shohi")],
  }),
  rule({
    key: "consumption.invoice.small_amount.limit",
    nameEn: "Purchase with tax under which the books alone keep the input tax",
    nameJa: "少額特例（税込1万円未満の課税仕入れ）",
    value: BOOKS_SMALL_AMOUNT_LIMIT,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: INVOICE_SYSTEM_START,
    validUntil: SMALL_AMOUNT_END,
    note: "Under this amount, for the whole purchase.",
    sources: [answer("6496", "shohi")],
  }),
  rule({
    key: "consumption.invoice.small_amount.base_period_sales_limit",
    nameEn:
      "Taxable sales of the base period at or under which the small-amount rule is open",
    nameJa: "少額特例の対象者（基準期間における課税売上高1億円以下）",
    value: 100_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: INVOICE_SYSTEM_START,
    validUntil: SMALL_AMOUNT_END,
    note: "At most this amount, or the sales of the specified period at most ¥50M.",
    sources: [answer("6496", "shohi")],
  }),
  rule({
    key: "consumption.invoice.small_amount.specified_period_sales_limit",
    nameEn:
      "Taxable sales of the specified period at or under which the small-amount rule is open",
    nameJa: "少額特例の対象者（特定期間における課税売上高5,000万円以下）",
    value: 50_000_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: INVOICE_SYSTEM_START,
    validUntil: SMALL_AMOUNT_END,
    sources: [answer("6496", "shohi")],
  }),
  rule({
    key: "consumption.small_issuer.tax_percent_of_sales",
    nameEn:
      "Tax due as a part of the output tax, for a shop that is taxable only because it registered as an invoice issuer",
    nameJa: "小規模事業者に係る税額控除に関する経過措置（2割特例）",
    value: 20,
    unit: "percent",
    forms: BOTH,
    dateOf: "tax_period_start",
    validFrom: "2023-10-01",
    validUntil: "2026-09-30",
    note: "For a tax period that holds a day up to 30 September 2026. The input tax is 80% of the output tax with the tax of recovered bad debts, less the tax of the sales returns (付表6). The shop chooses it on the return, with no notice. Not open when the shop is taxable for another reason, such as taxable sales above ¥10M in the base period.",
    sources: [SMALL_ISSUER_QA_114, SMALL_ISSUER_QA_115, SMALL_ISSUER_FORM_20],
  }),
  rule({
    key: "consumption.small_issuer.tax_percent_of_sales",
    nameEn:
      "Tax due as a part of the output tax, for a sole proprietor who is taxable only because of the invoice registration",
    nameJa: "小規模個人事業者に係る税額控除に関する経過措置（3割特例）",
    value: 30,
    unit: "percent",
    forms: SOLE,
    dateOf: "tax_period_start",
    validFrom: "2027-01-01",
    validUntil: "2028-12-31",
    note: "The tax periods of 2027 and 2028, for a sole proprietor only: the input tax is 70% of the same base (付表6, the print from 1 October 2026). From 1 April 2028 the sales of specified small assets leave the base; Pantry does not separate them.",
    sources: [
      SMALL_ISSUER_QA_114_2,
      SMALL_ISSUER_QA_115_2,
      SMALL_ISSUER_FORM_30,
    ],
  }),
];

const BUSINESS_TAX_SOURCES = [
  law("地方税法 第72条の24の7第1項第3号", LOCAL_TAX_ACT),
  TOKYO_CORPORATE_PAGE,
];
const TOKYO_FAQ = page(
  "東京都主税局 よくある質問 法人事業税・法人都民税（税率の判定、均等割の従業者数）",
  "https://www.tax.metro.tokyo.lg.jp/shitsumon/work/a1",
  SECOND_READ_ON,
);
const PER_CAPITA_SOURCES = [
  law(
    "地方税法 第52条第1項, 第2項, 第3項, 第312条第1項, 第3項, 第5項, 第734条第3項",
    LOCAL_TAX_ACT,
    SECOND_READ_ON,
  ),
  page(
    "東京都主税局 均等割額の計算に関する明細書（第6号様式別表4の3）記載の手引（令和7年改正）I表",
    "https://www.tax.metro.tokyo.lg.jp/documents/d/tax/11_4_3b",
    SECOND_READ_ON,
  ),
  TOKYO_FAQ,
];

const localTax: readonly TaxRule[] = [
  rule({
    key: "local.tokyo.inhabitant.corporate_tax_part",
    nameEn:
      "Tokyo inhabitant tax of a company in the 23 wards, on the corporate tax",
    nameJa: "法人都民税 法人税割（23区、不均一課税適用法人の税率）",
    value: 7,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: "2019-10-01",
    note: "The prefecture part of 1.0% and the city part of 6.0%, for capital of ¥100M or less and corporate tax of ¥10M or less in the year. Each other company: the excess rate.",
    sources: [
      law("地方税法 第51条, 第314条の4, 第734条第3項", LOCAL_TAX_ACT),
      TOKYO_CORPORATE_PAGE,
    ],
  }),
  rule({
    key: "local.tokyo.inhabitant.excess_rate",
    nameEn:
      "Tokyo inhabitant tax of a company in the 23 wards, on the corporate tax, at the excess rate",
    nameJa: "法人都民税 法人税割（23区、超過税率）",
    value: 10.4,
    unit: "percent",
    dateOf: "business_year_start",
    validFrom: "2019-10-01",
    note: "The prefecture part of 2.0% and the city part of 8.4%, for a company with capital above ¥100M or corporate tax above ¥10M in the year.",
    sources: [
      law("地方税法 第51条, 第314条の4, 第734条第3項", LOCAL_TAX_ACT),
      TOKYO_CORPORATE_PAGE,
    ],
  }),
  rule({
    key: "local.tokyo.inhabitant.standard_rate_tax_limit",
    nameEn:
      "Corporate tax of the year at or under which Tokyo uses the standard rate, for 12 months",
    nameJa: "法人都民税 不均一課税の基準（法人税額が年1,000万円以下）",
    value: 10_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    note: "At most this amount of the corporate tax that is the base of the tax (課税標準となる法人税額). For a year under 12 months: the amount × months / 12.",
    sources: [TOKYO_CORPORATE_PAGE],
  }),
  ...(
    [
      [
        "small_capital",
        70_000,
        "資本金等の額が1,000万円以下、従業者数50人以下",
      ],
      [
        "small_capital_over_50_staff",
        140_000,
        "資本金等の額が1,000万円以下、従業者数50人超",
      ],
      [
        "mid_capital",
        180_000,
        "資本金等の額が1,000万円超1億円以下、従業者数50人以下",
      ],
      [
        "mid_capital_over_50_staff",
        200_000,
        "資本金等の額が1,000万円超1億円以下、従業者数50人超",
      ],
    ] as const
  ).map(([band, amount, condition]) =>
    rule({
      key: `local.tokyo.per_capita.${band}`,
      nameEn: `Per-capita tax of a company in the 23 wards only, for 12 months: ${band.replaceAll("_", " ")}`,
      nameJa: `法人都民税 均等割（特別区のみに事務所等を有する法人、${condition}）`,
      value: amount,
      unit: "yen",
      dateOf: "business_year_end",
      note: "The prefecture part and the ward part on one return, at the capital (資本金等の額) and the staff count of the last day of the year. The staff are the people that the company pays in the 23 wards, with the directors and the part-time staff. For a year under 12 months: the amount × the months with an office / 12.",
      sources: PER_CAPITA_SOURCES,
    }),
  ),
  rule({
    key: "local.tokyo.per_capita.small_capital_limit",
    nameEn: "Capital (資本金等の額) of the lowest per-capita band",
    nameJa: "法人都民税 均等割の資本金等の額の区分（1,000万円以下）",
    value: 10_000_000,
    unit: "yen",
    dateOf: "business_year_end",
    note: "At most this amount, at the end of the year.",
    sources: PER_CAPITA_SOURCES,
  }),
  rule({
    key: "local.tokyo.per_capita.staff_limit",
    nameEn: "Staff count of the lower per-capita amounts",
    nameJa: "法人都民税 均等割の従業者数の区分（50人以下）",
    value: 50,
    unit: "people",
    dateOf: "business_year_end",
    note: "At most this count, on the last day of the year.",
    sources: PER_CAPITA_SOURCES,
  }),
  ...(
    [
      [1, 3.5, 3.75, "年400万円以下の所得", "income up to ¥4M"],
      [
        2,
        5.3,
        5.665,
        "年400万円を超え年800万円以下の所得",
        "income above ¥4M up to ¥8M",
      ],
      [3, 7, 7.48, "年800万円を超える所得", "income above ¥8M"],
    ] as const
  ).flatMap(([band, standard, excess, nameJa, nameEn]) => [
    rule({
      key: `local.business_tax.rate.band_${band}`,
      nameEn: `Corporate business tax, ${nameEn}`,
      nameJa: `法人事業税 所得割（標準税率） ${nameJa}`,
      value: standard,
      unit: "percent",
      dateOf: "business_year_start",
      validFrom: "2022-04-01",
      note: "The standard rate. Tokyo uses it for capital of ¥100M or less with income of ¥25M or less in the year; the special business tax is always on the tax at this rate.",
      sources: BUSINESS_TAX_SOURCES,
    }),
    rule({
      key: `local.tokyo.business_tax.excess_rate.band_${band}`,
      nameEn: `Corporate business tax in Tokyo at the excess rate, ${nameEn}`,
      nameJa: `法人事業税 所得割（超過税率） ${nameJa}`,
      value: excess,
      unit: "percent",
      dateOf: "business_year_start",
      validFrom: "2022-04-01",
      note: "For a company of capital of ¥100M or less with income above ¥25M in the year.",
      sources: [...BUSINESS_TAX_SOURCES, TOKYO_FAQ],
    }),
  ]),
  rule({
    key: "local.business_tax.band_1_income_limit",
    nameEn: "Income limit of the first business tax band, for 12 months",
    nameJa: "法人事業税 所得割の区分（年400万円）",
    value: 4_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    sources: BUSINESS_TAX_SOURCES,
  }),
  rule({
    key: "local.business_tax.band_2_income_limit",
    nameEn: "Income limit of the second business tax band, for 12 months",
    nameJa: "法人事業税 所得割の区分（年800万円）",
    value: 8_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    sources: BUSINESS_TAX_SOURCES,
  }),
  rule({
    key: "local.tokyo.business_tax.standard_rate_income_limit",
    nameEn:
      "Income of the year at or under which Tokyo uses the standard business tax rate",
    nameJa: "法人事業税 不均一課税の基準（所得が年2,500万円以下）",
    value: 25_000_000,
    unit: "yen",
    dateOf: "business_year_start",
    note: "At most this amount of the income that is the base of the tax (所得割の課税標準). For a year under 12 months: the amount × months / 12. The revenue limit of ¥200M is for a company that pays the tax on its revenue (収入割), not for a shop.",
    sources: [TOKYO_CORPORATE_PAGE, TOKYO_FAQ],
  }),
  rule({
    key: "local.special_business_tax.rate",
    nameEn:
      "Special corporate business tax, on the business tax at the standard rate",
    nameJa: "特別法人事業税の税率",
    value: 37,
    unit: "percent",
    dateOf: "business_year_start",
    sources: [
      law(
        "特別法人事業税及び特別法人事業譲与税に関する法律 第7条第3号",
        SPECIAL_BUSINESS_TAX_ACT,
      ),
    ],
  }),
  rule({
    key: "local.return.due_months",
    nameEn: "Months from the year end to the due date of the local return",
    nameJa: "法人事業税・法人都民税の申告期限（事業年度終了の日から2か月以内）",
    value: 2,
    unit: "months",
    dateOf: "business_year_end",
    note: "A company in the 23 wards files one return, 第6号様式, with the Tokyo tax office.",
    sources: [TOKYO_CORPORATE_PAGE],
  }),
  rule({
    key: "local.depreciable_assets.return_due_day",
    nameEn: "Due day of the yearly return of depreciable assets",
    nameJa: "償却資産の申告期限（1月31日）",
    value: 131,
    unit: "month_day",
    forms: BOTH,
    dateOf: "calendar_year",
    note: "The assets that the shop has on 1 January.",
    sources: [law("地方税法 第383条", LOCAL_TAX_ACT)],
  }),
  rule({
    key: "local.depreciable_assets.exempt_base_limit",
    nameEn:
      "Tax base of depreciable assets under which no fixed asset tax is due",
    nameJa: "固定資産税の免税点（償却資産 150万円未満）",
    value: 1_500_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "calendar_year",
    validUntil: "2026-12-31",
    note: "Under this amount. The return is still due. The date is 1 January of the year of the tax (賦課期日, 地方税法 第359条).",
    sources: [law("地方税法 第351条", LOCAL_TAX_ACT)],
  }),
  rule({
    key: "local.depreciable_assets.exempt_base_limit",
    nameEn:
      "Tax base of depreciable assets under which no fixed asset tax is due",
    nameJa: "固定資産税の免税点（償却資産 180万円未満）",
    value: 1_800_000,
    unit: "yen",
    forms: BOTH,
    dateOf: "calendar_year",
    validFrom: "2027-01-01",
    note: "Under this amount; the 2026 reform raised it from the tax of 令和9年度, whose date is 1 January 2027. The return is still due.",
    sources: [
      {
        ...law(
          "地方税法 第351条（令和8年法律第2号 附則第14条第2項）",
          LOCAL_TAX_ACT,
        ),
        readOn: ASSET_RETURN_READ_ON,
      },
      TOKYO_ASSET_GUIDE,
    ],
  }),
  rule({
    key: "local.depreciable_assets.rate",
    nameEn: "Fixed asset tax rate on depreciable assets",
    nameJa: "固定資産税の税率（100分の1.4）",
    value: 1.4,
    unit: "percent",
    forms: BOTH,
    dateOf: "calendar_year",
    note: "The standard rate of the law; the 23 wards of Tokyo use it. The tax base drops the yen under 1,000 and the tax the yen under 100.",
    sources: [
      {
        ...law("地方税法 第350条第1項", LOCAL_TAX_ACT),
        readOn: ASSET_RETURN_READ_ON,
      },
      TOKYO_ASSET_GUIDE,
    ],
  }),
  rule({
    key: "local.depreciable_assets.value_floor_percent",
    nameEn: "Lowest value of a depreciable asset, as a part of its cost",
    nameJa: "償却資産の評価額の最低限度（取得価額の100分の5）",
    value: 5,
    unit: "percent",
    forms: BOTH,
    dateOf: "calendar_year",
    note: "The evaluation of the city (固定資産評価基準, 地方税法 第388条): a value under this part of the cost is this part of the cost.",
    sources: [TOKYO_ASSET_GUIDE],
  }),
  rule({
    key: "local_tax.base_rounding_unit",
    nameEn: "Unit under which a tax base of a local tax is dropped",
    nameJa: "地方税の課税標準額の端数計算（千円未満切捨て）",
    value: 1000,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    // The business tax of a sole proprietor reads it from the return of 2020.
    validFrom: "2020-01-01",
    sources: [
      {
        ...law("地方税法 第20条の4の2第1項", LOCAL_TAX_ACT),
        readOn: ASSET_RETURN_READ_ON,
      },
    ],
  }),
  rule({
    key: "local_tax.amount_rounding_unit",
    nameEn: "Unit under which the amount of a local tax is dropped",
    nameJa: "地方税の確定金額の端数計算（百円未満切捨て）",
    value: 100,
    unit: "yen",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2020-01-01",
    sources: [
      {
        ...law("地方税法 第20条の4の2第3項", LOCAL_TAX_ACT),
        readOn: ASSET_RETURN_READ_ON,
      },
    ],
  }),
  rule({
    key: "local.sole_business_tax.rate",
    nameEn: "Business tax of a sole proprietor, for a shop, a maker or a café",
    nameJa: "個人事業税の税率（第1種事業）",
    value: 5,
    unit: "percent",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2020-01-01",
    sources: [
      law("地方税法 第72条の49の17第1項第1号", LOCAL_TAX_ACT),
      TOKYO_SOLE_PAGE,
    ],
  }),
  rule({
    key: "local.sole_business_tax.owner_deduction",
    nameEn:
      "Owner deduction of the business tax of a sole proprietor, for 12 months",
    nameJa: "個人事業税の事業主控除（年290万円）",
    value: 2_900_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2020-01-01",
    note: "For a year under 12 months: the amount × months / 12.",
    sources: [law("地方税法 第72条の49の14", LOCAL_TAX_ACT)],
  }),
];

const incomeTax: readonly TaxRule[] = [
  rule({
    key: "income.return.due_day",
    nameEn: "Due day of the income tax return",
    nameJa: "所得税の確定申告期限（3月15日）",
    value: 315,
    unit: "month_day",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2020-01-01",
    note: "Of the next year.",
    sources: [answer("2020", "shotoku")],
  }),
  rule({
    key: "income.blue_return.application_due_day",
    nameEn:
      "Due day of the blue return application, in the year that it starts",
    nameJa: "青色申告承認申請書の提出期限（3月15日）",
    value: 315,
    unit: "month_day",
    forms: SOLE,
    dateOf: "calendar_year",
    note: "For a business that starts from 16 January: 2 months after the start.",
    sources: [answer("2070", "shotoku")],
  }),
  rule({
    key: "income.blue_deduction.paper",
    nameEn: "Blue return deduction with double-entry books and a paper return",
    nameJa: "青色申告特別控除（55万円）",
    value: 550_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2020-01-01",
    validUntil: "2026-12-31",
    sources: [answer("2072", "shotoku")],
  }),
  rule({
    key: "income.blue_deduction.paper",
    nameEn: "Blue return deduction with double-entry books and a paper return",
    nameJa: "青色申告特別控除（書面申告 10万円）",
    value: 100_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2027-01-01",
    note: "From the return of 2027, a paper return has the deduction of simple books.",
    sources: [BLUE_DEDUCTION_CHART, answer("2072", "shotoku")],
  }),
  rule({
    key: "income.blue_deduction.e_filing",
    nameEn:
      "Blue return deduction with double-entry books and an e-Tax return in time",
    nameJa: "青色申告特別控除（65万円）",
    value: 650_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2020-01-01",
    note: "Since the return of 2020. The return goes through e-Tax with the balance sheet and the profit and loss statement, by the due date.",
    sources: [answer("2072", "shotoku"), BLUE_DEDUCTION_CHART],
  }),
  rule({
    key: "income.blue_deduction.e_filing_digital_books",
    nameEn:
      "Blue return deduction with an e-Tax return and books in the approved digital form",
    nameJa: "青色申告特別控除（75万円）",
    value: 750_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2027-01-01",
    note: "The books meet the rule of 優良な電子帳簿 or of デジタルシームレス保存, and the notice for it reaches the tax office by the due date of the return.",
    sources: [BLUE_DEDUCTION_CHART, answer("2072", "shotoku")],
  }),
  rule({
    key: "income.blue_deduction.simple_books",
    nameEn: "Blue return deduction with simple books",
    nameJa: "青色申告特別控除（10万円）",
    value: 100_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2026-01-01",
    sources: [answer("2072", "shotoku")],
  }),
  rule({
    key: "income.blue_deduction.simple_books_revenue_limit",
    nameEn:
      "Revenue two years before above which simple books get no deduction",
    nameJa: "簡易簿記の適用除外（前々年の総収入金額1,000万円超）",
    value: 10_000_000,
    unit: "yen",
    forms: SOLE,
    dateOf: "calendar_year",
    validFrom: "2027-01-01",
    note: "Above this amount.",
    sources: [BLUE_DEDUCTION_CHART],
  }),
];

const PENALTY_SOURCES = [answer("2024", "shotoku"), answer("2026", "shotoku")];
const DELAY_TAX_SOURCE = [answer("9205", "osirase")];

const withholdingAndPenalties: readonly TaxRule[] = [
  rule({
    key: "withholding.half_year.staff_limit",
    nameEn: "Regular paid staff under which withheld tax may go twice a year",
    nameJa: "源泉所得税の納期の特例（給与の支給人員が常時10人未満）",
    value: 10,
    unit: "people",
    forms: BOTH,
    dateOf: "event",
    note: "Under this number, with an approved application.",
    sources: [answer("2505", "gensen")],
  }),
  rule({
    key: "withholding.half_year.first_due_day",
    nameEn: "Due day of the tax withheld from January to June",
    nameJa: "納期の特例の納付期限（7月10日）",
    value: 710,
    unit: "month_day",
    forms: BOTH,
    dateOf: "calendar_year",
    sources: [answer("2505", "gensen")],
  }),
  rule({
    key: "withholding.half_year.second_due_day",
    nameEn: "Due day of the tax withheld from July to December",
    nameJa: "納期の特例の納付期限（翌年1月20日）",
    value: 120,
    unit: "month_day",
    forms: BOTH,
    dateOf: "calendar_year",
    note: "Of the next year.",
    sources: [answer("2505", "gensen")],
  }),
  rule({
    key: "penalty.under_reported.rate",
    nameEn: "Penalty on tax that a return left out, after an audit",
    nameJa: "過少申告加算税",
    value: 10,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    note: "5% when the shop corrects the return after the notice of an audit and before the audit finds it. The part above the larger of the tax first filed and ¥500,000 has 5 points more.",
    sources: PENALTY_SOURCES,
  }),
  rule({
    key: "penalty.no_return.rate",
    nameEn:
      "Penalty on tax of a return that was not filed in time, after an audit",
    nameJa: "無申告加算税",
    value: 15,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    note: "20% on the part above ¥500,000 and 30% on the part above ¥3M. 5% for a late return that the shop files by itself before a notice.",
    sources: PENALTY_SOURCES,
  }),
  rule({
    key: "penalty.delay_tax.first_two_months",
    nameEn: "Delay tax for a year, to two months after the due date",
    nameJa: "延滞税（納期限の翌日から2か月を経過する日まで）",
    value: 2.8,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    sources: DELAY_TAX_SOURCE,
  }),
  rule({
    key: "penalty.delay_tax.first_two_months",
    nameEn: "Delay tax for a year, to two months after the due date",
    nameJa: "延滞税（納期限の翌日から2か月を経過する日まで）",
    value: 3.2,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2027-01-01",
    validUntil: "2027-12-31",
    sources: DELAY_TAX_SOURCE,
  }),
  rule({
    key: "penalty.delay_tax.after_two_months",
    nameEn: "Delay tax for a year, from two months after the due date",
    nameJa: "延滞税（納期限の翌日から2か月を経過した日以後）",
    value: 9.1,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    sources: DELAY_TAX_SOURCE,
  }),
  rule({
    key: "penalty.delay_tax.after_two_months",
    nameEn: "Delay tax for a year, from two months after the due date",
    nameJa: "延滞税（納期限の翌日から2か月を経過した日以後）",
    value: 9.5,
    unit: "percent",
    forms: BOTH,
    dateOf: "event",
    validFrom: "2027-01-01",
    validUntil: "2027-12-31",
    sources: DELAY_TAX_SOURCE,
  }),
];

/**
 * The rows of Japan for a business year that starts from 1 April 2026 to 31
 * March 2027.
 */
export const JP_TAX_RULES_2026: readonly TaxRule[] = [
  ...corporateTax,
  ...entertainmentAndPay,
  ...assets,
  ...consumptionTax,
  ...localTax,
  ...incomeTax,
  ...withholdingAndPenalties,
];

type ChoiceOption = TaxChoice["options"][number];

function option(
  code: string,
  nameEn: string,
  nameJa: string,
  note: string,
  ruleKeys: readonly string[] = [],
): ChoiceOption {
  return { code, nameEn, nameJa, note, ruleKeys: [...ruleKeys] };
}

/**
 * The choices of the law for a small shop, each with the option of the
 * lowest tax first in the usual case.
 */
export const JP_TAX_CHOICES_2026: readonly TaxChoice[] = [
  {
    key: "assets.write_off",
    nameEn: "How the cost of an asset becomes an expense",
    nameJa: "減価償却資産の損金算入の方法",
    forms: [...COMPANY],
    options: [
      option(
        "expense",
        "An expense of the year",
        "少額の減価償却資産",
        "Cost under ¥100,000, or a use of under one year.",
        ["assets.expense.cost_limit"],
      ),
      option(
        "small_company",
        "An expense of the year, small-company rule",
        "少額減価償却資産の特例",
        "Cost under ¥400,000, up to ¥3M in the year, with a blue return.",
        [
          "assets.small_company.cost_limit",
          "assets.small_company.yearly_total_limit",
          "assets.small_company.staff_limit",
        ],
      ),
      option(
        "three_year",
        "Three equal years",
        "一括償却資産",
        "Cost under ¥200,000. It has no yearly total.",
        ["assets.three_year.cost_limit", "assets.three_year.years"],
      ),
      option(
        "declining_balance",
        "Declining balance over the useful life",
        "定率法",
        "Machines, tools and fixtures. It is the method of the law for a company that filed no choice.",
        ["assets.depreciation.last_book_value"],
      ),
      option(
        "straight_line",
        "Straight line over the useful life",
        "定額法",
        "The only method for a building and for equipment attached to it. A company chooses it for other assets with a notice by the due date of the return.",
        ["assets.depreciation.last_book_value"],
      ),
    ],
    fixedBy:
      "The entry of the year of first use: an asset that the books first record as an asset cannot become an expense in a later year.",
    sources: [
      law(
        "法人税法施行令 第48条の2, 第53条, 第133条, 第133条の2",
        CORPORATE_TAX_ORDER,
      ),
      law("租税特別措置法 第67条の5", SPECIAL_MEASURES_ACT),
      answer("5403", "hojin"),
      answer("5409", "hojin"),
    ],
  },
  {
    key: "corporate.entertainment.limit",
    nameEn: "The deductible part of the entertainment costs",
    nameJa: "交際費等の損金算入限度額",
    forms: [...COMPANY],
    options: [
      option(
        "fixed_limit",
        "Up to the fixed yearly limit",
        "定額控除限度額",
        "The better one while the dining costs are ¥16M or less in the year.",
        ["corporate.entertainment.fixed_limit"],
      ),
      option(
        "dining_half",
        "Half of the dining costs",
        "接待飲食費の50％",
        "The better one only when half of the dining costs is above the fixed limit.",
        ["corporate.entertainment.dining_percent"],
      ),
    ],
    fixedBy: "The return of the year (別表十五).",
    sources: [
      law("租税特別措置法 第61条の4", SPECIAL_MEASURES_ACT),
      answer("5265", "hojin"),
    ],
  },
  {
    key: "corporate.loss.use",
    nameEn: "The use of a loss of the year",
    nameJa: "欠損金の繰戻し還付と繰越控除",
    forms: [...COMPANY],
    options: [
      option(
        "carry_back",
        "A refund of the tax of the year before",
        "欠損金の繰戻しによる還付",
        "Money back now, when the year before had corporate tax.",
        ["corporate.loss.carry_back_years"],
      ),
      option(
        "carry_forward",
        "A deduction from the income of later years",
        "欠損金の繰越控除",
        "The only way in a first year.",
        [
          "corporate.loss.carry_forward_years",
          "corporate.loss.small_company_deduction_percent",
        ],
      ),
    ],
    fixedBy:
      "The refund claim goes in with the return of the loss year, by its due date.",
    sources: [answer("5762", "hojin"), answer("5763", "hojin")],
  },
  {
    key: "consumption.method",
    nameEn: "The consumption tax method of a period",
    nameJa: "消費税の計算方法（免税・簡易課税・一般課税）",
    forms: [...BOTH],
    options: [
      option(
        "standard",
        "Standard method",
        "一般課税（本則課税）",
        "The output tax less the input tax of the books. The only method that gives a refund: a shop that sells food at the planned 1% and buys at 8% and 10% can get one.",
        [
          "consumption.rate.standard.national",
          "consumption.rate.reduced.national",
          "consumption.rate.food_temporary.national",
        ],
      ),
      option(
        "simplified",
        "Simplified method",
        "簡易課税",
        "The input tax is a fixed part of the output tax by the class of trade. The better one when the real input tax is lower than that part.",
        [
          "consumption.simplified.base_period_sales_limit",
          "consumption.simplified.lock_years",
        ],
      ),
      option(
        "exempt",
        "Exempt",
        "免税事業者",
        "No return and no tax, and no refund. A shop that is a registered invoice issuer cannot be exempt.",
        [
          "consumption.exempt.base_period_sales_limit",
          "consumption.exempt.specified_period_limit",
        ],
      ),
    ],
    fixedBy:
      "A notice by the day before the period starts. The planned food rate lets a food seller file the notice inside the period that holds 1 April 2027.",
    sources: [answer("6501", "shohi"), answer("6505", "shohi"), FOOD_RATE_SITE],
  },
  {
    key: "consumption.exempt.specified_period_test",
    nameEn: "The amount that the six-month test reads",
    nameJa: "特定期間の判定（課税売上高又は給与等支払額）",
    forms: [...BOTH],
    options: [
      option(
        "lower_amount",
        "The lower of the taxable sales and the total pay",
        "課税売上高と給与等支払額のいずれか低い方",
        "The shop stays exempt when one of the two is ¥10M or less.",
        ["consumption.exempt.specified_period_limit"],
      ),
      option("sales", "The taxable sales", "課税売上高", "", [
        "consumption.exempt.specified_period_limit",
      ]),
    ],
    fixedBy: "",
    sources: [answer("6501", "shohi")],
  },
  {
    key: "income.blue_deduction",
    nameEn: "The blue return deduction of a sole proprietor, from 2027",
    nameJa: "青色申告特別控除（令和9年分以後）",
    forms: [...SOLE],
    options: [
      option(
        "e_filing_digital_books",
        "e-Tax and books in the approved digital form",
        "75万円",
        "",
        ["income.blue_deduction.e_filing_digital_books"],
      ),
      option("e_filing", "e-Tax with double-entry books", "65万円", "", [
        "income.blue_deduction.e_filing",
      ]),
      option(
        "paper",
        "A paper return",
        "10万円",
        "A paper return loses ¥550,000 of deduction against e-Tax.",
        ["income.blue_deduction.paper"],
      ),
    ],
    fixedBy: "The way that the return of the year goes in, by 15 March.",
    sources: [BLUE_DEDUCTION_CHART, answer("2072", "shotoku")],
  },
];
