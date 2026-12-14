// The forms that a small shop in Japan hands in for a year (Plan 113, phase
// 1): the exact list for a small company in the 23 wards of Tokyo, and the
// short list for a sole proprietor with a blue return (phase 9). Each form
// has the condition that makes the shop need it, and its source, read on 13
// December 2026. Phases 4 to 7 build one sheet for each form; a form whose
// condition is false for the shop is not shown.
import { Type, type Static } from "typebox";

import { StrictObject } from "@kiji-kinetics/contract-schema";
import {
  ledgerBooksFormSchema,
  ledgerDateSchema,
} from "@kiji-kinetics/ledger-contracts";

/** The return that a form is a part of, in the order that Pantry fills them. */
const taxReturnSchema = Type.Union([
  Type.Literal("consumption_tax"),
  Type.Literal("corporate_tax"),
  Type.Literal("local_tax"),
  Type.Literal("income_tax"),
]);

/**
 * `always`: each shop of the scope hands it in. Each other value is the fact
 * of the year that makes the shop need the form.
 */
const taxFormNeedSchema = Type.Union([
  Type.Literal("always"),
  Type.Literal("standard_method"),
  Type.Literal("simplified_method"),
  Type.Literal("small_issuer_rule"),
  Type.Literal("withheld_tax_on_interest"),
  Type.Literal("loss_now_or_before"),
  Type.Literal("entertainment_costs"),
  Type.Literal("straight_line_assets"),
  Type.Literal("declining_balance_assets"),
  Type.Literal("deferred_assets"),
  Type.Literal("small_company_asset_rule"),
  Type.Literal("three_year_assets"),
  Type.Literal("special_measure_applied"),
  Type.Literal("loss_carry_back"),
  Type.Literal("depreciable_assets"),
]);

export const taxFormSchema = StrictObject({
  /** A stable code of the form. */
  code: Type.String({ pattern: "^[a-z0-9_]+$" }),
  taxReturn: taxReturnSchema,
  forms: Type.Array(ledgerBooksFormSchema, { minItems: 1 }),
  /** The number of the form, as the office prints it. */
  numberJa: Type.String({ minLength: 1 }),
  /** The name of the form, as the office prints it. */
  nameJa: Type.String({ minLength: 1 }),
  nameEn: Type.String({ minLength: 1 }),
  need: taxFormNeedSchema,
  /** The office that gets it. */
  office: Type.Union([
    Type.Literal("tax_office"),
    Type.Literal("tokyo_tax_office"),
  ]),
  /** The format of the data through e-Tax or eLTAX, when one is fixed. */
  eFilingFormat: Type.Array(
    Type.Union([
      Type.Literal("xml"),
      Type.Literal("xbrl"),
      Type.Literal("csv"),
    ]),
  ),
  source: StrictObject({
    cite: Type.String({ minLength: 1 }),
    url: Type.String({ pattern: "^https://" }),
    readOn: ledgerDateSchema,
  }),
});
type TaxForm = Static<typeof taxFormSchema>;

const READ_ON = "2026-12-13";

const CORPORATE_FORMS = {
  cite: "国税庁 令和8年4月以降に提供した法人税等各種別表関係（令和8年4月1日以後終了事業年度等分）",
  url: "https://www.nta.go.jp/taxes/tetsuzuki/shinsei/annai/hojin/shinkoku/itiran2026/01.htm",
  readOn: READ_ON,
} as const;
const CORPORATE_RETURN = {
  cite: "国税庁 C1-1 法人税、地方法人税及び防衛特別法人税の申告",
  url: "https://www.nta.go.jp/taxes/tetsuzuki/shinsei/annai/hojin/shinkoku/01.htm",
  readOn: READ_ON,
} as const;
const E_TAX_FORMATS = {
  cite: "国税庁 ファイル形式を定める国税庁告示（令和8年国税庁告示第4号）の概要",
  url: "https://www.e-tax.nta.go.jp/hojin/gimuka/r8_4go_outline_2026.pdf",
  readOn: READ_ON,
} as const;
const CONSUMPTION_FORMS = {
  cite: "国税庁 消費税率引下げに対応した消費税申告書様式（令和8年10月9日、ドラフト版）",
  url: "https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/0026010-002-01.pdf",
  readOn: READ_ON,
} as const;
/** The list of the consumption tax forms, with both prints of 付表6, read on 14 December 2026. */
const SMALL_ISSUER_FORMS = {
  cite: "国税庁 消費税関係申告書等の様式の制定について（最終改正 令和8年8月31日）、付表6",
  url: "https://www.nta.go.jp/law/tsutatsu/kobetsu/kansetsu/951225/01.htm",
  readOn: "2026-12-14",
} as const;
const TOKYO_RETURN = {
  cite: "東京都主税局 法人事業税・法人都民税",
  url: "https://www.tax.metro.tokyo.lg.jp/kazei/work/houjinji",
  readOn: READ_ON,
} as const;
/** The forms of the return of depreciable assets (地方税法 第383条), read on 14 December 2026. */
const ASSET_RETURN = {
  cite: "東京都主税局 固定資産税（償却資産）申請様式",
  url: "https://www.tax.metro.tokyo.lg.jp/application/kakusyuyoshiki/shomei/z10",
  readOn: "2026-12-14",
} as const;
const BLUE_RETURN = {
  cite: "国税庁 タックスアンサー No.2072 青色申告特別控除",
  url: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/2072.htm",
  readOn: READ_ON,
} as const;

type FormInput = Readonly<{
  code: string;
  taxReturn: TaxForm["taxReturn"];
  numberJa: string;
  nameJa: string;
  nameEn: string;
  need?: TaxForm["need"];
  sole?: boolean;
  office?: TaxForm["office"];
  eFilingFormat?: TaxForm["eFilingFormat"];
  source: TaxForm["source"];
}>;

function form(input: FormInput): TaxForm {
  return {
    code: input.code,
    taxReturn: input.taxReturn,
    forms: input.sole === true ? ["sole_proprietor"] : ["company"],
    numberJa: input.numberJa,
    nameJa: input.nameJa,
    nameEn: input.nameEn,
    need: input.need ?? "always",
    office: input.office ?? "tax_office",
    eFilingFormat: input.eFilingFormat ?? ["xml"],
    source: { ...input.source },
  };
}

function schedule(
  code: string,
  numberJa: string,
  nameJa: string,
  nameEn: string,
  need: TaxForm["need"] = "always",
): TaxForm {
  return form({
    code: `corporate_${code}`,
    taxReturn: "corporate_tax",
    numberJa,
    nameJa,
    nameEn,
    need,
    eFilingFormat: ["xml"],
    source: CORPORATE_FORMS,
  });
}

function consumption(
  code: string,
  numberJa: string,
  nameJa: string,
  nameEn: string,
  need: TaxForm["need"],
  sole: boolean,
  source: TaxForm["source"] = CONSUMPTION_FORMS,
): TaxForm {
  return form({
    code: sole ? `sole_${code}` : code,
    taxReturn: "consumption_tax",
    numberJa,
    nameJa,
    nameEn,
    need,
    sole,
    source,
  });
}

function consumptionForms(sole: boolean): TaxForm[] {
  return [
    consumption(
      "consumption_1",
      "第一表",
      "消費税及び地方消費税の申告書",
      "The consumption tax return, sheet 1 (one print for the standard method, one for the simplified method)",
      "always",
      sole,
    ),
    consumption(
      "consumption_2",
      "第二表",
      "課税標準額等の内訳書",
      "The breakdown of the tax base, sheet 2",
      "always",
      sole,
    ),
    consumption(
      "consumption_schedule_1_3",
      "付表1-3",
      "税率別消費税額計算表 兼 地方消費税の課税標準となる消費税額計算表（一般）",
      "Tax for each rate, standard method",
      "standard_method",
      sole,
    ),
    consumption(
      "consumption_schedule_2_3",
      "付表2-3",
      "課税売上割合・控除対象仕入税額等の計算表（一般）",
      "The taxable sales ratio and the input tax, standard method",
      "standard_method",
      sole,
    ),
    consumption(
      "consumption_schedule_4_3",
      "付表4-3",
      "税率別消費税額計算表 兼 地方消費税の課税標準となる消費税額計算表（簡易）",
      "Tax for each rate, simplified method",
      "simplified_method",
      sole,
    ),
    consumption(
      "consumption_schedule_5_3",
      "付表5-3",
      "控除対象仕入税額等の計算表（簡易）",
      "The input tax, simplified method",
      "simplified_method",
      sole,
    ),
    consumption(
      "consumption_schedule_6",
      "付表6",
      "税率別消費税額計算表（小規模事業者に係る税額控除に関する経過措置を適用する課税期間用）",
      "Tax for each rate, for the 20% and the 30% rule of a small invoice issuer (one print for each rule)",
      "small_issuer_rule",
      sole,
      SMALL_ISSUER_FORMS,
    ),
  ];
}

/**
 * The forms of a small company: capital of ¥100M or less, one place of
 * business in the 23 wards of Tokyo, no group, no income outside Japan.
 */
export const JP_COMPANY_TAX_FORMS: readonly TaxForm[] = [
  ...consumptionForms(false),
  schedule(
    "1",
    "別表一",
    "各事業年度の所得に係る申告書－内国法人の分",
    "The return: the income, the corporate tax, the local corporate tax and the defence special corporate tax",
  ),
  schedule(
    "2",
    "別表二",
    "同族会社等の判定に関する明細書",
    "The test of a family company",
  ),
  schedule(
    "4",
    "別表四",
    "所得の金額の計算に関する明細書",
    "From the profit of the books to the taxable income (a simple print exists)",
  ),
  schedule(
    "5_1",
    "別表五(一)",
    "利益積立金額及び資本金等の額の計算に関する明細書",
    "Retained earnings and capital for tax",
  ),
  schedule(
    "5_2",
    "別表五(二)",
    "租税公課の納付状況等に関する明細書",
    "Taxes paid and due",
  ),
  schedule(
    "6_1",
    "別表六(一)",
    "所得税額の控除に関する明細書",
    "The credit of income tax withheld, for example from bank interest",
    "withheld_tax_on_interest",
  ),
  schedule(
    "7_1",
    "別表七(一)",
    "欠損金の損金算入等に関する明細書",
    "The losses of earlier years and their use",
    "loss_now_or_before",
  ),
  schedule(
    "15",
    "別表十五",
    "交際費等の損金算入に関する明細書",
    "Entertainment costs against the limit",
    "entertainment_costs",
  ),
  schedule(
    "16_1",
    "別表十六(一)",
    "旧定額法又は定額法による減価償却資産の償却額の計算に関する明細書",
    "Depreciation, straight line",
    "straight_line_assets",
  ),
  schedule(
    "16_2",
    "別表十六(二)",
    "旧定率法又は定率法による減価償却資産の償却額の計算に関する明細書",
    "Depreciation, declining balance",
    "declining_balance_assets",
  ),
  schedule(
    "16_6",
    "別表十六(六)",
    "繰延資産の償却額の計算に関する明細書",
    "Deferred assets, such as the founding costs",
    "deferred_assets",
  ),
  schedule(
    "16_7",
    "別表十六(七)",
    "少額減価償却資産の取得価額の損金算入の特例に関する明細書",
    "Assets under the small-company limit",
    "small_company_asset_rule",
  ),
  schedule(
    "16_8",
    "別表十六(八)",
    "一括償却資産の損金算入に関する明細書",
    "Assets in three equal years",
    "three_year_assets",
  ),
  form({
    code: "corporate_special_measures",
    taxReturn: "corporate_tax",
    numberJa: "適用額明細書",
    nameJa: "適用額明細書",
    nameEn:
      "The list of applied special measures, such as the 15% rate and the small-company asset rule: with no list, the measure does not apply",
    need: "special_measure_applied",
    source: {
      cite: "租税特別措置の適用状況の透明化等に関する法律 第3条",
      url: "https://laws.e-gov.go.jp/law/422AC0000000008",
      readOn: READ_ON,
    },
  }),
  form({
    code: "corporate_statements",
    taxReturn: "corporate_tax",
    numberJa: "財務諸表",
    nameJa: "貸借対照表、損益計算書、株主資本等変動計算書、個別注記表",
    nameEn: "The financial statements",
    eFilingFormat: ["xbrl", "csv"],
    source: E_TAX_FORMATS,
  }),
  form({
    code: "corporate_account_details",
    taxReturn: "corporate_tax",
    numberJa: "勘定科目内訳明細書",
    nameJa: "勘定科目内訳明細書（令和6年3月1日以後終了事業年度分）",
    nameEn: "The details of each account",
    eFilingFormat: ["xml", "csv"],
    source: CORPORATE_RETURN,
  }),
  form({
    code: "corporate_business_outline",
    taxReturn: "corporate_tax",
    numberJa: "法人事業概況説明書",
    nameJa: "法人事業概況説明書（令和6年3月1日以後終了事業年度分）",
    nameEn: "The business outline",
    source: CORPORATE_RETURN,
  }),
  form({
    code: "corporate_loss_carry_back",
    taxReturn: "corporate_tax",
    numberJa: "欠損金の繰戻しによる還付請求書",
    nameJa: "欠損金の繰戻しによる還付請求書",
    nameEn: "The claim of a refund for a loss carried back",
    need: "loss_carry_back",
    source: {
      cite: "国税庁 タックスアンサー No.5763 欠損金の繰戻しによる還付",
      url: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/hojin/5763.htm",
      readOn: READ_ON,
    },
  }),
  form({
    code: "local_tokyo_6",
    taxReturn: "local_tax",
    numberJa: "第6号様式",
    nameJa: "法人都民税・法人事業税・特別法人事業税の確定申告書",
    nameEn:
      "The Tokyo return: the inhabitant tax, the business tax and the special business tax on one return",
    office: "tokyo_tax_office",
    source: TOKYO_RETURN,
  }),
  form({
    code: "local_depreciable_assets",
    taxReturn: "local_tax",
    numberJa: "償却資産申告書",
    nameJa: "償却資産申告書（償却資産課税台帳）",
    nameEn: "The yearly return of depreciable assets, by 31 January",
    need: "depreciable_assets",
    office: "tokyo_tax_office",
    source: ASSET_RETURN,
  }),
];

/** The short list of a sole proprietor with a blue return (phase 9). */
export const JP_SOLE_PROPRIETOR_TAX_FORMS: readonly TaxForm[] = [
  form({
    code: "sole_income_return",
    taxReturn: "income_tax",
    numberJa: "確定申告書",
    nameJa: "所得税及び復興特別所得税の確定申告書",
    nameEn: "The income tax return",
    sole: true,
    source: BLUE_RETURN,
  }),
  form({
    code: "sole_blue_statements",
    taxReturn: "income_tax",
    numberJa: "青色申告決算書",
    nameJa: "青色申告決算書（貸借対照表、損益計算書）",
    nameEn:
      "The blue return statements: the profit and loss statement and the balance sheet",
    sole: true,
    source: BLUE_RETURN,
  }),
  ...consumptionForms(true),
  form({
    code: "sole_depreciable_assets",
    taxReturn: "local_tax",
    numberJa: "償却資産申告書",
    nameJa: "償却資産申告書（償却資産課税台帳）",
    nameEn: "The yearly return of depreciable assets, by 31 January",
    need: "depreciable_assets",
    sole: true,
    office: "tokyo_tax_office",
    source: ASSET_RETURN,
  }),
];
