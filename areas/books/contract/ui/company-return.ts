// The corporate tax return and the Tokyo return of a small company (Plan 113
// phases 5 and 6): from the profit of the books to the income (別表四), the
// taxes (別表一 with the local corporate tax and the defence special
// corporate tax), the entertainment limit (別表十五), the losses (別表七(一)),
// the retained earnings and the taxes paid (別表五(一), 五(二)), the
// write-off sheets (別表十六), and the inhabitant tax and the business tax of
// a company in the 23 wards of Tokyo. The box numbers are those of the forms
// of the tax agency for a business year that ends from 1 April 2026, read on
// 13 December 2026. Each rate, limit and rounding unit is a row of the rule
// table.
//
// The scope is the plain case: capital of ¥100M or less, one place in the 23
// wards, no group, no income outside Japan, the provision for the taxes of
// the year on 未払法人税等. The taxes of a year carry into the next year: its
// losses, and the business tax that the next year deducts when it is paid.
import { ledgerLastDay } from "@kiji-kinetics/ledger-contracts";

import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  circled,
  eraDate,
  percentOf,
  returnBox as box,
  returnTextBox as textBox,
  roundDown as down,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
} from "./tax-return.ts";

/** One asset on a write-off sheet of a return: the corporate return and the blue return statements. */
export type ReturnAssetRow = Readonly<{
  name: string;
  classNameJa: string;
  rule: string | null;
  method: "straight_line" | "declining_balance" | "equal_months" | "immediate";
  acquiredOn: string;
  inUseOn: string;
  lifeYears: number | null;
  cost: number;
  openingBookValue: number;
  limit: number;
  posted: number;
  /** The rate of the year over 1,000, and the figures of a declining balance. */
  ratePerMille: number | null;
  adjustedAmount: number | null;
  guaranteeAmount: number | null;
  guaranteePer100k: number | null;
  revisedBase: number | null;
  revisedRatePerMille: number | null;
  /** The business year of the first use, for the sheet of three equal years. */
  useYear: Readonly<{ year: string; firstMonth: string; lastMonth: string }>;
}>;

/** The books and the facts of one business year of a company. */
export type CompanyYearInputs = Readonly<{
  year: string;
  firstMonth: string;
  lastMonth: string;
  months: number;
  /** 資本金 at the year end. */
  capital: number;
  /** The revenue of the year: sales and other income. */
  revenue: number;
  /** 当期利益: the profit of the books after the income taxes. */
  netIncome: number;
  /** The expense on 法人税、住民税及び事業税 in the year. */
  incomeTaxesExpense: number;
  /** 未払法人税等: the provision of the year, the payments from it, its balances. */
  provisionAdded: number;
  provisionPaid: number;
  provisionOpening: number;
  provisionClosing: number;
  /** 繰越利益剰余金 at the start and at the end, with the profit of the year. */
  retainedOpening: number;
  retainedClosing: number;
  /** The interim taxes that the company declared and expensed: facts of the year. */
  interim: Readonly<{
    corporate: number;
    localCorporate: number;
    defence: number;
    inhabitant: number;
    enterprise: number;
  }>;
  /** Income tax withheld from bank interest, expensed in the year. */
  withheldIncomeTax: number;
  /** A write-off above the limit, and director pay that is not deductible. */
  depreciationExcess: number;
  directorPayExcess: number;
  entertainment: number;
  /** The part of the entertainment costs that is dining with guests. */
  entertainmentDining: number;
  assets: readonly ReturnAssetRow[];
}>;

/** What one year gives the next: the losses and the taxes that are not paid yet. */
export type CompanyCarry = Readonly<{
  /** The losses that later years can still use, the oldest first. */
  losses: readonly Readonly<{
    year: string;
    firstMonth: string;
    lastMonth: string;
    amount: number;
  }>[];
  /** The final taxes of the year before, which this year pays. */
  unpaid: Readonly<{
    corporate: number;
    inhabitant: number;
    enterprise: number;
  }>;
}>;

export const COMPANY_CARRY_NONE: CompanyCarry = {
  losses: [],
  unpaid: { corporate: 0, inhabitant: 0, enterprise: 0 },
};

type Rules = Readonly<{
  standardRate: number;
  smallRate: number;
  smallIncomeLimit: number;
  smallRateSpecial: boolean;
  localCorporateRate: number;
  defenceRate: number;
  defenceDeduction: number;
  lossYears: number;
  lossPercent: number;
  entertainmentLimit: number;
  diningPercent: number;
  baseUnit: number;
  taxUnit: number;
  /** The rounding of the inhabitant tax and the business tax (地方税法). */
  localBaseUnit: number;
  localTaxUnit: number;
  capitalLimit: number;
  inhabitantRate: number;
  inhabitantTaxLimit: number;
  perCapita: number;
  businessRates: readonly [number, number, number];
  businessLimits: readonly [number, number];
  businessIncomeLimit: number;
  businessRevenueLimit: number;
  specialBusinessRate: number;
  dueMonths: number;
}>;

function rulesOf(inputs: CompanyYearInputs): Rules | undefined {
  const start = `${inputs.firstMonth}-01`;
  const end = ledgerLastDay(inputs.lastMonth);
  const on = (key: string, date = start) =>
    taxRuleOn(JP_TAX_RULES_2026, key, date)?.value;
  const special = on("corporate.rate.small_company_special");
  const values = {
    standardRate: on("corporate.rate.standard"),
    smallRate: special ?? on("corporate.rate.small_company"),
    smallIncomeLimit: on("corporate.rate.small_company_income_limit"),
    localCorporateRate: on("corporate.local_corporate_tax.rate"),
    defenceRate: on("corporate.defence_tax.rate"),
    defenceDeduction: on("corporate.defence_tax.basic_deduction"),
    lossYears: on("corporate.loss.carry_forward_years"),
    lossPercent: on("corporate.loss.small_company_deduction_percent"),
    entertainmentLimit: on("corporate.entertainment.fixed_limit"),
    diningPercent: on("corporate.entertainment.dining_percent"),
    baseUnit: on("national_tax.base_rounding_unit"),
    taxUnit: on("national_tax.amount_rounding_unit"),
    localBaseUnit: on("local_tax.base_rounding_unit"),
    localTaxUnit: on("local_tax.amount_rounding_unit"),
    capitalLimit: on("corporate.small_company.capital_limit", end),
    inhabitantRate: on("local.tokyo.inhabitant.corporate_tax_part"),
    inhabitantTaxLimit: on("local.tokyo.inhabitant.standard_rate_tax_limit"),
    perCapitaPrefecture: on("local.inhabitant.per_capita.prefecture_part"),
    perCapitaCity: on("local.inhabitant.per_capita.city_part"),
    band1: on("local.business_tax.rate.band_1"),
    band2: on("local.business_tax.rate.band_2"),
    band3: on("local.business_tax.rate.band_3"),
    limit1: on("local.business_tax.band_1_income_limit"),
    limit2: on("local.business_tax.band_2_income_limit"),
    businessIncomeLimit: on(
      "local.tokyo.business_tax.standard_rate_income_limit",
    ),
    businessRevenueLimit: on(
      "local.tokyo.business_tax.standard_rate_revenue_limit",
    ),
    specialBusinessRate: on("local.special_business_tax.rate"),
    dueMonths: on("corporate.return.due_months", end),
  };
  const entries = Object.entries(values);
  if (entries.some(([, value]) => value === undefined)) return undefined;
  const v = Object.fromEntries(entries) as Record<keyof typeof values, number>;
  return {
    standardRate: v.standardRate,
    smallRate: v.smallRate,
    smallIncomeLimit: v.smallIncomeLimit,
    smallRateSpecial: special !== undefined,
    localCorporateRate: v.localCorporateRate,
    defenceRate: v.defenceRate,
    defenceDeduction: v.defenceDeduction,
    lossYears: v.lossYears,
    lossPercent: v.lossPercent,
    entertainmentLimit: v.entertainmentLimit,
    diningPercent: v.diningPercent,
    baseUnit: v.baseUnit,
    taxUnit: v.taxUnit,
    localBaseUnit: v.localBaseUnit,
    localTaxUnit: v.localTaxUnit,
    capitalLimit: v.capitalLimit,
    inhabitantRate: v.inhabitantRate,
    inhabitantTaxLimit: v.inhabitantTaxLimit,
    perCapita: v.perCapitaPrefecture + v.perCapitaCity,
    businessRates: [v.band1, v.band2, v.band3],
    businessLimits: [v.limit1, v.limit2],
    businessIncomeLimit: v.businessIncomeLimit,
    businessRevenueLimit: v.businessRevenueLimit,
    specialBusinessRate: v.specialBusinessRate,
    dueMonths: v.dueMonths,
  };
}

/** A yearly amount of the rule table for the months of the year. */
function forMonths(amount: number, months: number): number {
  return Math.floor((amount * months) / 12);
}

function yearRange(year: Readonly<{ firstMonth: string; lastMonth: string }>) {
  return `${eraDate(`${year.firstMonth}-01`)}～${eraDate(ledgerLastDay(year.lastMonth))}`;
}

/** The columns of 別表十六(八) for past business years; the sixth is this year. */
const PAST_COLUMNS = 5;

/** The sheets of the write-off: 別表十六(一), (二), (六), (七) and (八). */
function assetForms(inputs: CompanyYearInputs): BooksReturnForm[] {
  const forms: BooksReturnForm[] = [];
  const sheets = (
    code: string,
    numberJa: string,
    nameJa: string,
    rows: readonly ReturnAssetRow[],
    perSheet: number,
    boxesOf: (asset: ReturnAssetRow, column: number) => BooksReturnBox[],
    tail: (last: boolean) => BooksReturnBox[] = () => [],
  ) => {
    for (let first = 0; first < rows.length; first += perSheet) {
      const page = rows.slice(first, first + perSheet);
      const sheet = first / perSheet + 1;
      forms.push({
        code,
        numberJa: sheet === 1 ? numberJa : `${numberJa} ${sheet}枚目`,
        nameJa,
        boxes: [
          ...page.flatMap((asset, index) => boxesOf(asset, index + 1)),
          ...tail(first + perSheet >= rows.length),
        ],
      });
    }
  };
  const head = (asset: ReturnAssetRow, column: number) => {
    const [kind, ...detail] = asset.classNameJa.split(" ");
    return [
      textBox(`1-${column}`, "種類", kind ?? ""),
      textBox(
        `3-${column}`,
        "細目",
        `${detail.join(" ")} ${asset.name}`.trim(),
      ),
      textBox(`4-${column}`, "取得年月日", eraDate(asset.acquiredOn)),
      textBox(
        `5-${column}`,
        "事業の用に供した年月",
        eraDate(asset.inUseOn).replace(/[0-9]+日$/u, ""),
      ),
      ...(asset.lifeYears === null
        ? []
        : [textBox(`6-${column}`, "耐用年数", `${asset.lifeYears}年`)]),
      box(`7-${column}`, "取得価額又は製作価額", asset.cost),
      box(`9-${column}`, "差引取得価額", asset.cost, "(7)－(8)"),
    ];
  };
  const bookValue = (asset: ReturnAssetRow, column: number) => {
    const closing = asset.openingBookValue - asset.posted;
    return [
      box(
        `10-${column}`,
        "償却額計算の対象となる期末現在の帳簿記載金額",
        closing,
      ),
      box(`13-${column}`, "差引帳簿記載金額", closing, "(10)－(11)－(12)"),
      box(`14-${column}`, "損金に計上した当期償却額", asset.posted),
      box(`16-${column}`, "合計", asset.openingBookValue, "(13)＋(14)＋(15)"),
    ];
  };
  const result = (
    asset: ReturnAssetRow,
    column: number,
    ids: Readonly<{
      limit: string;
      total: string;
      posted: string;
      short: string;
      over: string;
    }>,
  ) => [
    box(`${ids.limit}-${column}`, "当期分の普通償却限度額等", asset.limit),
    box(`${ids.total}-${column}`, "合計", asset.limit),
    box(`${ids.posted}-${column}`, "当期償却額", asset.posted),
    box(
      `${ids.short}-${column}`,
      "償却不足額",
      Math.max(0, asset.limit - asset.posted),
    ),
    box(
      `${ids.over}-${column}`,
      "償却超過額",
      Math.max(0, asset.posted - asset.limit),
    ),
  ];
  const rate = (perMille: number | null) =>
    perMille === null ? "" : (perMille / 1000).toFixed(3);
  sheets(
    "corporate_16_1",
    "別表十六(一)",
    "旧定額法又は定額法による減価償却資産の償却額の計算に関する明細書",
    inputs.assets.filter((each) => each.method === "straight_line"),
    5,
    (asset, column) => [
      ...head(asset, column),
      ...bookValue(asset, column),
      box(
        `25-${column}`,
        "定額法の償却額計算の基礎となる金額",
        asset.cost,
        "(9)",
      ),
      textBox(`26-${column}`, "定額法の償却率", rate(asset.ratePerMille)),
      box(`27-${column}`, "算出償却額", asset.limit, "(25)×(26)", {
        ruleKey: "assets.short_year.rate_decimals",
      }),
      box(`29-${column}`, "計", asset.limit, "(27)＋(28)"),
      ...result(asset, column, {
        limit: "30",
        total: "34",
        posted: "35",
        short: "36",
        over: "37",
      }),
    ],
  );
  sheets(
    "corporate_16_2",
    "別表十六(二)",
    "旧定率法又は定率法による減価償却資産の償却額の計算に関する明細書",
    inputs.assets.filter((each) => each.method === "declining_balance"),
    5,
    (asset, column) => [
      ...head(asset, column),
      ...bookValue(asset, column),
      box(
        `18-${column}`,
        "償却額計算の基礎となる金額",
        asset.openingBookValue,
        "(16)－(17)",
      ),
      textBox(`25-${column}`, "定率法の償却率", rate(asset.ratePerMille)),
      box(`26-${column}`, "調整前償却額", asset.adjustedAmount, "(18)×(25)"),
      textBox(
        `27-${column}`,
        "保証率",
        asset.guaranteePer100k === null
          ? ""
          : (asset.guaranteePer100k / 100_000).toFixed(5),
      ),
      box(`28-${column}`, "償却保証額", asset.guaranteeAmount, "(9)×(27)"),
      ...(asset.revisedBase === null
        ? []
        : [
            box(`29-${column}`, "改定取得価額", asset.revisedBase),
            textBox(
              `30-${column}`,
              "改定償却率",
              rate(asset.revisedRatePerMille),
            ),
            box(`31-${column}`, "改定償却額", asset.limit, "(29)×(30)"),
          ]),
      box(`33-${column}`, "計", asset.limit, "((26)又は(31))＋(32)"),
      ...result(asset, column, {
        limit: "34",
        total: "38",
        posted: "39",
        short: "40",
        over: "41",
      }),
    ],
  );
  sheets(
    "corporate_16_6",
    "別表十六(六)",
    "繰延資産の償却額の計算に関する明細書",
    inputs.assets.filter((each) => each.rule === "deferred"),
    5,
    (asset, column) => [
      textBox(`23-${column}`, "繰延資産の種類", asset.name),
      box(`24-${column}`, "支出した金額", asset.cost),
      box(
        `25-${column}`,
        "前期までに償却した金額",
        asset.cost - asset.openingBookValue,
      ),
      box(`26-${column}`, "当期償却額", asset.posted),
      box(
        `27-${column}`,
        "期末現在の帳簿価額",
        asset.openingBookValue - asset.posted,
      ),
    ],
  );
  const small = inputs.assets.filter(
    (each) =>
      each.rule === "small_company" &&
      each.inUseOn.slice(0, 7) >= inputs.firstMonth &&
      each.inUseOn.slice(0, 7) <= inputs.lastMonth,
  );
  const smallTotal = small.reduce((sum, each) => sum + each.cost, 0);
  sheets(
    "corporate_16_7",
    "別表十六(七)",
    "少額減価償却資産の取得価額の損金算入の特例に関する明細書",
    small,
    15,
    (asset, column) => {
      const [kind, ...detail] = asset.classNameJa.split(" ");
      return [
        textBox(`1-${column}`, "種類", kind ?? ""),
        textBox(
          `3-${column}`,
          "細目",
          `${detail.join(" ")} ${asset.name}`.trim(),
        ),
        textBox(
          `4-${column}`,
          "事業の用に供した年月",
          eraDate(asset.inUseOn).replace(/[0-9]+日$/u, ""),
        ),
        box(`5-${column}`, "取得価額又は製作価額", asset.cost),
        box(`7-${column}`, "差引改定取得価額", asset.cost, "(5)－(6)"),
      ];
    },
    (last) =>
      last
        ? [
            box(
              "8",
              "当期の少額減価償却資産の取得価額の合計額",
              smallTotal,
              "(7)の計",
              {
                ruleKey: "assets.small_company.yearly_total_limit",
              },
            ),
          ]
        : [],
  );
  // Three equal years: one column for each business year of first use. The
  // form has five columns for past years and a sixth for this year (当期分).
  // A past year with nothing left to write off leaves the form first.
  const groups = new Map<string, ReturnAssetRow[]>();
  for (const asset of inputs.assets.filter(
    (each) => each.rule === "three_year",
  ))
    groups.set(asset.useYear.year, [
      ...(groups.get(asset.useYear.year) ?? []),
      asset,
    ]);
  const sorted = [...groups].sort(([left], [right]) =>
    left.localeCompare(right),
  );
  const past = sorted.filter(([year]) => year !== inputs.year);
  const open = past.filter(([, assets]) =>
    assets.some((each) => each.limit > 0 || each.posted > 0),
  );
  const shown = (past.length > PAST_COLUMNS ? open : past).slice(-PAST_COLUMNS);
  const columns: [number, ReturnAssetRow[]][] = [
    ...shown.map(([, assets], index): [number, ReturnAssetRow[]] => [
      index + 1,
      assets,
    ]),
    ...sorted
      .filter(([year]) => year === inputs.year)
      .map(([, assets]): [number, ReturnAssetRow[]] => [
        PAST_COLUMNS + 1,
        assets,
      ]),
  ];
  if (columns.length > 0)
    forms.push({
      code: "corporate_16_8",
      numberJa: "別表十六(八)",
      nameJa: "一括償却資産の損金算入に関する明細書",
      boxes: columns.flatMap(([column, assets]) => {
        const sum = (pick: (asset: ReturnAssetRow) => number) =>
          assets.reduce((total, each) => total + pick(each), 0);
        const limit = sum((each) => each.limit);
        const posted = sum((each) => each.posted);
        return [
          textBox(
            `1-${column}`,
            "事業の用に供した事業年度",
            yearRange(assets[0]!.useYear),
          ),
          box(
            `2-${column}`,
            "同上の事業年度において事業の用に供した一括償却資産の取得価額の合計額",
            sum((each) => each.cost),
          ),
          textBox(`3-${column}`, "当期の月数", `${inputs.months}`),
          box(`4-${column}`, "当期分の損金算入限度額", limit, "(2)×(3)/36", {
            ruleKey: "assets.three_year.years",
          }),
          box(`5-${column}`, "当期損金経理額", posted),
          box(
            `6-${column}`,
            "損金算入不足額",
            Math.max(0, limit - posted),
            "(4)－(5)",
          ),
          box(
            `7-${column}`,
            "損金算入限度超過額",
            Math.max(0, posted - limit),
            "(5)－(4)",
          ),
        ];
      }),
    });
  return forms;
}

/** The taxes of a year that the provision of the year must hold. */
export type CompanyTaxes = Readonly<{
  /** 所得金額 (a loss is negative), and the loss that carries forward. */
  income: number;
  corporate: number;
  localCorporate: number;
  defence: number;
  inhabitant: number;
  enterprise: number;
}>;

type CompanyReturn = Readonly<{
  corporate: BooksReturnView;
  local: BooksReturnView;
  /** Null when the year is outside the scope. */
  taxes: CompanyTaxes | null;
  carry: CompanyCarry;
}>;

function stopped(
  inputs: CompanyYearInputs,
  kind: "corporate_tax" | "local_tax",
  reason: NonNullable<BooksReturnView["reason"]>,
): BooksReturnView {
  return {
    year: inputs.year,
    kind,
    state: "out_of_scope",
    reason,
    forms: [],
    totals: [],
    dueDate: null,
  };
}

/**
 * The corporate tax return and the Tokyo return of one business year, from
 * the books of the year, the facts and what the year before carried.
 */
export function companyReturn(
  inputs: CompanyYearInputs,
  carry: CompanyCarry,
): CompanyReturn {
  const rules = rulesOf(inputs);
  if (rules === undefined || inputs.capital > (rules?.capitalLimit ?? 0)) {
    const reason = rules === undefined ? "rules_missing" : "form_not_supported";
    return {
      corporate: stopped(inputs, "corporate_tax", reason),
      local: stopped(inputs, "local_tax", reason),
      taxes: null,
      carry,
    };
  }
  const { months, interim } = inputs;
  const [dueYear, dueMonth] = inputs.lastMonth.split("-").map(Number) as [
    number,
    number,
  ];
  const dueDate = new Date(Date.UTC(dueYear, dueMonth + rules.dueMonths, 0))
    .toISOString()
    .slice(0, 10);

  // 別表十五: the larger of half of the dining costs and the fixed limit.
  const diningBase = percentOf(inputs.entertainmentDining, rules.diningPercent);
  const fixedLimit = Math.min(
    inputs.entertainment,
    forMonths(rules.entertainmentLimit, months),
  );
  const entertainmentLimit = Math.max(diningBase, fixedLimit);
  const entertainmentExcess = inputs.entertainment - entertainmentLimit;

  // 別表四: from the profit of the books to the income.
  const interimCorporate =
    interim.corporate + interim.localCorporate + interim.defence;
  // Taxes on 法人税等 that neither the provision nor a fact explains count as
  // corporate tax: not deductible.
  const unexplained = Math.max(
    0,
    inputs.incomeTaxesExpense -
      inputs.provisionAdded -
      interimCorporate -
      interim.inhabitant -
      interim.enterprise -
      inputs.withheldIncomeTax,
  );
  const expensedCorporate = interimCorporate + unexplained;
  const added =
    expensedCorporate +
    interim.inhabitant +
    inputs.provisionAdded +
    inputs.depreciationExcess +
    inputs.directorPayExcess +
    entertainmentExcess;
  const enterprisePaid = carry.unpaid.enterprise;
  const provisional = inputs.netIncome + added - enterprisePaid;
  const beforeLosses = provisional + inputs.withheldIncomeTax;

  // 別表七(一): the losses that the law still carries, the oldest first.
  const usable = carry.losses.filter((each) => {
    const [year, month] = each.lastMonth.split("-").map(Number) as [
      number,
      number,
    ];
    const lastStart = `${year + rules.lossYears}-${String(month).padStart(2, "0")}`;
    return inputs.firstMonth <= lastStart;
  });
  const lossLimit =
    beforeLosses > 0 ? percentOf(beforeLosses, rules.lossPercent) : 0;
  let room = lossLimit;
  const lossRows = usable.map((each) => {
    const used = Math.min(room, each.amount);
    room -= used;
    return { ...each, used, left: each.amount - used };
  });
  const lossUsed = lossLimit - room;
  const income = beforeLosses - lossUsed;
  const newLoss = income < 0 ? -income : 0;
  const lossesAfter = [
    ...lossRows
      .filter((each) => each.left > 0)
      .map((each) => ({
        year: each.year,
        firstMonth: each.firstMonth,
        lastMonth: each.lastMonth,
        amount: each.left,
      })),
    ...(newLoss > 0
      ? [
          {
            year: inputs.year,
            firstMonth: inputs.firstMonth,
            lastMonth: inputs.lastMonth,
            amount: newLoss,
          },
        ]
      : []),
  ];
  const lossCarried = lossesAfter.reduce((sum, each) => sum + each.amount, 0);

  // 別表一: the corporate tax, the local corporate tax, the defence tax.
  const taxable = income > 0 ? down(income, rules.baseUnit) : 0;
  const lowBand = Math.min(
    taxable,
    down(forMonths(rules.smallIncomeLimit, months), rules.baseUnit),
  );
  const highBand = taxable - lowBand;
  const lowTax = percentOf(lowBand, rules.smallRate);
  const highTax = percentOf(highBand, rules.standardRate);
  const corporateTax = lowTax + highTax;
  const credited = Math.min(corporateTax, inputs.withheldIncomeTax);
  const creditLeft = inputs.withheldIncomeTax - credited;
  const corporateDue = down(corporateTax - credited, rules.taxUnit);
  const corporatePay = Math.max(0, corporateDue - interim.corporate);
  const corporateInterimBack = Math.max(0, interim.corporate - corporateDue);
  const localBase = down(corporateTax, rules.baseUnit);
  const localTax = percentOf(localBase, rules.localCorporateRate);
  const localDue = down(localTax, rules.taxUnit);
  const localPay = Math.max(0, localDue - interim.localCorporate);
  const defenceDeduction = forMonths(rules.defenceDeduction, months);
  const defenceBase = down(
    Math.max(0, corporateTax - defenceDeduction),
    rules.baseUnit,
  );
  const defenceTax = percentOf(defenceBase, rules.defenceRate);
  const defenceDue = down(defenceTax, rules.taxUnit);
  const defencePay = Math.max(0, defenceDue - interim.defence);

  // The Tokyo return: the inhabitant tax and the business tax.
  const yearly = (amount: number) =>
    down(forMonths(amount, months), rules.localBaseUnit);
  const outsideTokyoRates =
    corporateTax > forMonths(rules.inhabitantTaxLimit, months) ||
    income > forMonths(rules.businessIncomeLimit, months) ||
    inputs.revenue > forMonths(rules.businessRevenueLimit, months);
  const inhabitantBase = down(corporateTax, rules.localBaseUnit);
  const inhabitantRaw = percentOf(inhabitantBase, rules.inhabitantRate);
  const inhabitantOnTax = down(inhabitantRaw, rules.localTaxUnit);
  const perCapita = down(
    forMonths(rules.perCapita, months),
    rules.localTaxUnit,
  );
  const band1 = Math.min(taxable, yearly(rules.businessLimits[0]));
  const band2 = Math.min(
    taxable - band1,
    yearly(rules.businessLimits[1]) - yearly(rules.businessLimits[0]),
  );
  const band3 = taxable - band1 - band2;
  const bandTax = [band1, band2, band3].map((band, index) =>
    down(percentOf(band, rules.businessRates[index]!), rules.localTaxUnit),
  ) as [number, number, number];
  const businessTax = bandTax[0] + bandTax[1] + bandTax[2];
  const specialBusinessTax = down(
    percentOf(businessTax, rules.specialBusinessRate),
    rules.localTaxUnit,
  );

  const nationalFinal = corporatePay + localPay + defencePay;
  // The interim tax of the facts comes off the tax on the corporate tax and
  // off the business tax; the per-capita tax and the special business tax
  // stay whole.
  const inhabitantTaxFinal = Math.max(0, inhabitantOnTax - interim.inhabitant);
  const inhabitantFinal = inhabitantTaxFinal + perCapita;
  const businessFinal = Math.max(0, businessTax - interim.enterprise);
  const specialFinal = specialBusinessTax;
  const enterpriseFinal = businessFinal + specialFinal;

  const four: BooksReturnForm = {
    code: "corporate_4",
    numberJa: "別表四（簡易様式）",
    nameJa: "所得の金額の計算に関する明細書（簡易様式）",
    boxes: [
      box(
        "1①",
        "当期利益又は当期欠損の額",
        inputs.netIncome,
        "損益計算書の当期純利益",
      ),
      box("1②", "当期利益又は当期欠損の額・留保", inputs.netIncome),
      box(
        "2①",
        "損金経理をした法人税、地方法人税及び防衛特別法人税",
        expensedCorporate,
        "中間申告分の法人税等",
      ),
      box(
        "3①",
        "損金経理をした道府県民税及び市町村民税",
        interim.inhabitant,
        "中間申告分の都民税",
      ),
      box(
        "4①",
        "損金経理をした納税充当金",
        inputs.provisionAdded,
        "未払法人税等の当期繰入額",
      ),
      box(
        "6①",
        "減価償却の償却超過額",
        inputs.depreciationExcess,
        "別表十六 償却超過額の計",
      ),
      box("7①", "役員給与の損金不算入額", inputs.directorPayExcess, "", {
        ruleKey: "corporate.director_pay.change_window_months",
      }),
      box(
        "8①",
        "交際費等の損金不算入額",
        entertainmentExcess,
        "別表十五「5」",
        {
          ruleKey: "corporate.entertainment.fixed_limit",
        },
      ),
      box("11①", "加算小計", added, "(2)～(10)の計"),
      box(
        "13①",
        "納税充当金から支出した事業税等の金額",
        enterprisePaid,
        "別表五(二)「35」",
      ),
      box("22①", "減算小計", enterprisePaid, "(12)～(21)の計"),
      box("23①", "仮計", provisional, "(1)＋(11)－(22)"),
      box("26①", "仮計", provisional, "(23)から(25)までの計"),
      box(
        "29①",
        "法人税額から控除される所得税額",
        inputs.withheldIncomeTax,
        "別表六(一)「6の③」",
      ),
      box("34①", "合計", beforeLosses, "(26)＋(27)＋(29)＋(30)＋(31)＋(32)"),
      box("39①", "差引計", beforeLosses, "(34)＋(37)＋(38)"),
      box("43①", "差引計", beforeLosses, "(39)＋(40)±(41)"),
      box("44①", "欠損金等の当期控除額", -lossUsed, "別表七(一)「4の計」", {
        ruleKey: "corporate.loss.carry_forward_years",
      }),
      box("45①", "総計", income, "(43)＋(44)"),
      box("52①", "所得金額又は欠損金額", income, "(45)"),
    ],
  };
  const one: BooksReturnForm = {
    code: "corporate_1",
    numberJa: "別表一",
    nameJa: "各事業年度の所得に係る申告書－内国法人の分",
    boxes: [
      textBox("事業年度", "事業年度", yearRange(inputs)),
      box("1", "所得金額又は欠損金額", income, "別表四「52の①」"),
      box("2", "法人税額", corporateTax, "(77)＋(78)＋(79)"),
      box("9", "法人税額計", corporateTax, "(2)－(3)＋(4)＋(6)＋(8)"),
      box("12", "控除税額", credited, "(18)と(9)のうち少ない金額"),
      box(
        "13",
        "差引所得に対する法人税額",
        corporateDue,
        "(9)－(10)－(11)－(12)（百円未満切捨て）",
        {
          ruleKey: "national_tax.amount_rounding_unit",
        },
      ),
      box("14", "中間申告分の法人税額", interim.corporate),
      box("15", "差引確定法人税額", corporatePay, "(13)－(14)"),
      box("16", "所得税の額", inputs.withheldIncomeTax, "別表六(一)「6の③」"),
      box("18", "控除税額の計", inputs.withheldIncomeTax, "(16)＋(17)"),
      box("19", "控除した金額", credited, "(12)"),
      box("20", "控除しきれなかった金額", creditLeft, "(18)－(19)"),
      box("21", "所得税額等の還付金額", creditLeft, "(20)"),
      box("22", "中間納付額", corporateInterimBack, "(14)－(13)"),
      box(
        "24",
        "還付金額の計",
        creditLeft + corporateInterimBack,
        "(21)＋(22)＋(23)",
      ),
      box("26", "欠損金等の当期控除額", lossUsed, "別表七(一)「4の計」"),
      box("27", "翌期へ繰り越す欠損金額", lossCarried, "別表七(一)「5の合計」"),
      box(
        "28",
        "基準法人税額・所得の金額に対する法人税額",
        corporateTax,
        "(2)－(3)＋(4)＋(6)＋(9の外書)",
      ),
      box("30", "課税標準法人税額", localBase, "(28)＋(29)（千円未満切捨て）", {
        ruleKey: "national_tax.base_rounding_unit",
      }),
      box("31", "地方法人税額", localTax, "(82)"),
      box("34", "所得地方法人税額", localTax, "(31)＋(32)＋(33)"),
      box(
        "38",
        "差引地方法人税額",
        localDue,
        "(34)－(35)－(36)－(37)（百円未満切捨て）",
      ),
      box("39", "中間申告分の地方法人税額", interim.localCorporate),
      box("40", "差引確定地方法人税額", localPay, "(38)－(39)"),
      box(
        "45",
        "基準法人税額・所得の金額に対する法人税額",
        corporateTax,
        "(2)－(3)＋(4)＋(6)＋(9の外書)",
      ),
      box("47", "基礎控除額", defenceDeduction, "500万円×当期の月数/12", {
        ruleKey: "corporate.defence_tax.basic_deduction",
      }),
      box("49", "課税標準法人税額", defenceBase, "(67)＋(69)"),
      box("50", "防衛特別法人税額", defenceTax, "(68)"),
      box("53", "防衛特別法人税額計", defenceTax, "(50)＋(51)＋(52)"),
      box(
        "57",
        "差引防衛特別法人税額",
        defenceDue,
        "(53)－(54)－(55)－(56)（百円未満切捨て）",
      ),
      box("58", "中間申告分の防衛特別法人税額", interim.defence),
      box("59", "差引確定防衛特別法人税額", defencePay, "(57)－(58)"),
      box(
        "67",
        "所得の金額に対する法人税額に係る課税標準法人税額",
        defenceBase,
        "(45)－(47)（千円未満切捨て、マイナスは0）",
      ),
      box("68", "同上の4％相当額", defenceTax, "(67)×4％", {
        ruleKey: "corporate.defence_tax.rate",
      }),
      box(
        "74",
        "(1)のうち中小法人等の年800万円相当額以下の金額",
        lowBand,
        "(1)と800万円×当期の月数/12のうち少ない金額（千円未満切捨て）",
        {
          ruleKey: "corporate.rate.small_company_income_limit",
        },
      ),
      box("76", "その他の所得金額", highBand, "(1)－(74)－(75)"),
      box(
        "77",
        `(74)の${rules.smallRate}％相当額`,
        lowTax,
        `(74)×${rules.smallRate}％`,
        {
          ruleKey: rules.smallRateSpecial
            ? "corporate.rate.small_company_special"
            : "corporate.rate.small_company",
        },
      ),
      box(
        "79",
        `(76)の${rules.standardRate}％相当額`,
        highTax,
        `(76)×${rules.standardRate}％`,
        {
          ruleKey: "corporate.rate.standard",
        },
      ),
      box("80", "所得の金額に対する法人税額", localBase, "(28)"),
      box(
        "82",
        `(80)の${rules.localCorporateRate}％相当額`,
        localTax,
        `(80)×${rules.localCorporateRate}％`,
        {
          ruleKey: "corporate.local_corporate_tax.rate",
        },
      ),
    ],
  };
  const fifteen: BooksReturnForm = {
    code: "corporate_15",
    numberJa: "別表十五",
    nameJa: "交際費等の損金算入に関する明細書",
    boxes: [
      box("1", "支出交際費等の額", inputs.entertainment, "(8)の計"),
      box(
        "2",
        "支出接待飲食費損金算入基準額",
        diningBase,
        `(9)の計×${rules.diningPercent}/100`,
        {
          ruleKey: "corporate.entertainment.dining_percent",
        },
      ),
      box(
        "3",
        "中小法人等の定額控除限度額",
        fixedLimit,
        "(1)と800万円×当期の月数/12のうち少ない金額",
        {
          ruleKey: "corporate.entertainment.fixed_limit",
        },
      ),
      box("4", "損金算入限度額", entertainmentLimit, "(2)又は(3)"),
      box("5", "損金不算入額", entertainmentExcess, "(1)－(4)"),
      box("6-交際費", "支出額", inputs.entertainment),
      box("8-交際費", "差引交際費等の額", inputs.entertainment, "(6)－(7)"),
      box("9-交際費", "(8)のうち接待飲食費の額", inputs.entertainmentDining),
      box("6-計", "支出額の計", inputs.entertainment),
      box("8-計", "差引交際費等の額の計", inputs.entertainment),
      box("9-計", "接待飲食費の額の計", inputs.entertainmentDining),
    ],
  };
  const seven: BooksReturnForm = {
    code: "corporate_7_1",
    numberJa: "別表七(一)",
    nameJa: "欠損金の損金算入等に関する明細書",
    boxes: [
      box("1", "控除前所得金額", Math.max(0, beforeLosses), "別表四「43の①」"),
      box("2", "損金算入限度額", lossLimit, `(1)×${rules.lossPercent}/100`, {
        ruleKey: "corporate.loss.small_company_deduction_percent",
      }),
      ...lossRows.flatMap((each, index) => [
        textBox(`事業年度-${index + 1}`, "事業年度", yearRange(each)),
        box(`3-${index + 1}`, "控除未済欠損金額", each.amount),
        box(`4-${index + 1}`, "当期控除額", each.used),
        box(`5-${index + 1}`, "翌期繰越額", each.left, "(3)－(4)"),
      ]),
      box(
        "3-計",
        "控除未済欠損金額の計",
        lossRows.reduce((sum, each) => sum + each.amount, 0),
      ),
      box("4-計", "当期控除額の計", lossUsed),
      box(
        "5-計",
        "翌期繰越額の計",
        lossRows.reduce((sum, each) => sum + each.left, 0),
      ),
      box("当期分-欠損金額", "当期分・欠損金額", newLoss, "別表四「52の①」"),
      box("当期分-青色欠損金額", "当期分・青色欠損金額", newLoss),
      box("5-当期分", "当期分・翌期繰越額", newLoss),
      box("5-合計", "翌期繰越額の合計", lossCarried),
    ],
  };
  const unpaidNational = nationalFinal;
  const fiveOne: BooksReturnForm = {
    code: "corporate_5_1",
    numberJa: "別表五(一)",
    nameJa: "利益積立金額及び資本金等の額の計算に関する明細書",
    boxes: [
      box("25①", "繰越損益金・期首現在利益積立金額", inputs.retainedOpening),
      box("25②", "繰越損益金・当期の減", inputs.retainedOpening),
      box("25③", "繰越損益金・当期の増", inputs.retainedClosing),
      box(
        "25④",
        "繰越損益金・差引翌期首現在利益積立金額",
        inputs.retainedClosing,
        "①－②＋③",
      ),
      box("26①", "納税充当金・期首", inputs.provisionOpening),
      box("26②", "納税充当金・当期の減", inputs.provisionPaid),
      box("26③", "納税充当金・当期の増", inputs.provisionAdded),
      box("26④", "納税充当金・翌期首", inputs.provisionClosing, "①－②＋③"),
      box(
        "27①",
        "未納法人税、未納地方法人税及び未納防衛特別法人税・期首",
        -carry.unpaid.corporate,
      ),
      box("27②", "同・当期の減", -(carry.unpaid.corporate + interimCorporate)),
      box("27③中間", "同・当期の増（中間）", -interimCorporate),
      box("27③確定", "同・当期の増（確定）", -unpaidNational),
      box("27④", "同・翌期首", -unpaidNational, "①－②＋③"),
      box("29①", "未納道府県民税・期首", -carry.unpaid.inhabitant),
      box(
        "29②",
        "同・当期の減",
        -(carry.unpaid.inhabitant + interim.inhabitant),
      ),
      box("29③中間", "同・当期の増（中間）", -interim.inhabitant),
      box("29③確定", "同・当期の増（確定）", -inhabitantFinal),
      box("29④", "同・翌期首", -inhabitantFinal, "①－②＋③"),
      box(
        "31①",
        "差引合計額・期首",
        inputs.retainedOpening +
          inputs.provisionOpening -
          carry.unpaid.corporate -
          carry.unpaid.inhabitant,
      ),
      box(
        "31④",
        "差引合計額・翌期首",
        inputs.retainedClosing +
          inputs.provisionClosing -
          unpaidNational -
          inhabitantFinal,
      ),
      box("32①", "資本金又は出資金・期首", inputs.capital),
      box("32④", "資本金又は出資金・翌期首", inputs.capital),
      box("36①", "資本金等の額の差引合計額・期首", inputs.capital),
      box("36④", "資本金等の額の差引合計額・翌期首", inputs.capital),
    ],
  };
  const paidFromProvision =
    carry.unpaid.corporate + carry.unpaid.inhabitant + carry.unpaid.enterprise;
  const fiveTwo: BooksReturnForm = {
    code: "corporate_5_2",
    numberJa: "別表五(二)",
    nameJa: "租税公課の納付状況等に関する明細書",
    boxes: [
      box("1①", "法人税等・前期分・期首現在未納税額", carry.unpaid.corporate),
      box("1③", "同・充当金取崩しによる納付", carry.unpaid.corporate),
      box("3②", "法人税等・当期分中間・当期発生税額", interimCorporate),
      box("3⑤", "同・損金経理による納付", interimCorporate),
      box("4②", "法人税等・当期分確定・当期発生税額", unpaidNational),
      box("4⑥", "同・期末現在未納税額", unpaidNational),
      box(
        "5②",
        "法人税等・計・当期発生税額",
        interimCorporate + unpaidNational,
      ),
      box("5③", "同・充当金取崩しによる納付", carry.unpaid.corporate),
      box("5⑥", "同・期末現在未納税額", unpaidNational),
      box(
        "6①",
        "道府県民税・前期分・期首現在未納税額",
        carry.unpaid.inhabitant,
      ),
      box("6③", "同・充当金取崩しによる納付", carry.unpaid.inhabitant),
      box("8②", "道府県民税・当期分中間・当期発生税額", interim.inhabitant),
      box("8⑤", "同・損金経理による納付", interim.inhabitant),
      box("9②", "道府県民税・当期分確定・当期発生税額", inhabitantFinal),
      box("9⑥", "同・期末現在未納税額", inhabitantFinal),
      box(
        "10③",
        "道府県民税・計・充当金取崩しによる納付",
        carry.unpaid.inhabitant,
      ),
      box("10⑥", "同・期末現在未納税額", inhabitantFinal),
      box(
        "16②",
        "事業税及び特別法人事業税・前期分・当期発生税額",
        carry.unpaid.enterprise,
      ),
      box("16③", "同・充当金取崩しによる納付", carry.unpaid.enterprise),
      box(
        "18②",
        "事業税及び特別法人事業税・当期中間分・当期発生税額",
        interim.enterprise,
      ),
      box("18⑤", "同・損金経理による納付", interim.enterprise),
      box(
        "19③",
        "事業税及び特別法人事業税・計・充当金取崩しによる納付",
        carry.unpaid.enterprise,
      ),
      box("30", "期首納税充当金", inputs.provisionOpening),
      box("31", "損金経理をした納税充当金", inputs.provisionAdded),
      box("33", "繰入額の計", inputs.provisionAdded, "(31)＋(32)"),
      box(
        "34",
        "取崩額・法人税額等",
        carry.unpaid.corporate + carry.unpaid.inhabitant,
        "(5の③)＋(10の③)＋(15の③)",
      ),
      box(
        "35",
        "取崩額・事業税及び特別法人事業税",
        carry.unpaid.enterprise,
        "(19の③)",
      ),
      box(
        "40",
        "取崩額の計",
        paidFromProvision,
        "(34)＋(35)＋(36)＋(37)＋(38)＋(39)",
      ),
      box(
        "41",
        "期末納税充当金",
        inputs.provisionOpening + inputs.provisionAdded - paidFromProvision,
        "(30)＋(33)－(40)",
      ),
    ],
  };
  // The list of applied special measures: the reduced rate and the small-asset rule.
  const smallAssetTotal = inputs.assets
    .filter(
      (each) =>
        each.rule === "small_company" &&
        each.inUseOn.slice(0, 7) >= inputs.firstMonth &&
        each.inUseOn.slice(0, 7) <= inputs.lastMonth,
    )
    .reduce((sum, each) => sum + each.cost, 0);
  const measures: BooksReturnForm = {
    code: "corporate_special_measures",
    numberJa: "適用額明細書",
    nameJa: "適用額明細書",
    boxes: [
      ...(rules.smallRateSpecial && lowBand > 0
        ? [
            box(
              "第42条の3の2第1項第1号",
              "中小企業者等の法人税率の特例・適用額",
              lowBand,
              "別表一「74」",
              {
                ruleKey: "corporate.rate.small_company_special",
              },
            ),
          ]
        : []),
      ...(smallAssetTotal > 0
        ? [
            box(
              "第67条の5第1項",
              "中小企業者等の少額減価償却資産の取得価額の損金算入の特例・適用額",
              smallAssetTotal,
              "別表十六(七)「8」",
              {
                ruleKey: "assets.small_company.cost_limit",
              },
            ),
          ]
        : []),
    ],
  };
  const corporateForms = [
    one,
    four,
    fiveOne,
    fiveTwo,
    ...(carry.losses.length > 0 || newLoss > 0 ? [seven] : []),
    ...(inputs.entertainment > 0 ? [fifteen] : []),
    ...assetForms(inputs),
    ...(measures.boxes.length > 0 ? [measures] : []),
  ];
  const corporate: BooksReturnView = {
    year: inputs.year,
    kind: "corporate_tax",
    state: "ready",
    reason: null,
    forms: corporateForms,
    totals: [
      {
        code: "corporate",
        nameJa: "法人税",
        nameEn: "Corporate tax",
        amount: corporatePay - creditLeft - corporateInterimBack,
      },
      {
        code: "local_corporate",
        nameJa: "地方法人税",
        nameEn: "Local corporate tax",
        amount: localPay,
      },
      {
        code: "defence",
        nameJa: "防衛特別法人税",
        nameEn: "Defence special corporate tax",
        amount: defencePay,
      },
    ],
    dueDate,
  };
  const bandNames = [
    "年400万円以下の金額",
    "年400万円を超え年800万円以下の金額",
    "年800万円を超える金額",
  ];
  const local: BooksReturnView = outsideTokyoRates
    ? stopped(inputs, "local_tax", "form_not_supported")
    : {
        year: inputs.year,
        kind: "local_tax",
        state: "ready",
        reason: null,
        forms: [
          {
            code: "local_tokyo_6",
            numberJa: "第6号様式",
            nameJa: "法人都民税・法人事業税・特別法人事業税の確定申告書",
            boxes: [
              textBox("事業年度", "事業年度", yearRange(inputs)),
              box(
                circled(1),
                "法人税法の規定によって計算した法人税額",
                corporateTax,
                "別表一「2」",
              ),
              box(
                circled(5),
                "課税標準となる法人税額",
                inhabitantBase,
                "①＋②－③＋④（千円未満切捨て）",
              ),
              box(
                circled(7),
                "法人税割額",
                inhabitantRaw,
                `⑤×${rules.inhabitantRate}/100`,
                {
                  ruleKey: "local.tokyo.inhabitant.corporate_tax_part",
                },
              ),
              box(
                circled(13),
                "差引法人税割額",
                inhabitantOnTax,
                "⑦－⑧＋⑨－⑩－⑪－⑫（百円未満切捨て）",
              ),
              box(
                circled(14),
                "既に納付の確定した当期分の法人税割額",
                interim.inhabitant,
              ),
              box(
                circled(16),
                "この申告により納付すべき法人税割額",
                inhabitantTaxFinal,
                "⑬－⑭－⑮",
              ),
              textBox(
                circled(17),
                "算定期間中において事務所等を有していた月数",
                `${months}`,
              ),
              box(
                circled(18),
                "均等割額",
                perCapita,
                `${rules.perCapita}円×⑰/12（百円未満切捨て）`,
                {
                  ruleKey: "local.inhabitant.per_capita.city_part",
                },
              ),
              box(
                circled(20),
                "この申告により納付すべき均等割額",
                perCapita,
                "⑱－⑲",
              ),
              box(
                circled(21),
                "この申告により納付すべき都民税額",
                inhabitantFinal,
                "⑯＋⑳",
              ),
              box(circled(23), "差引", inhabitantFinal, "㉑－㉒"),
              box(circled(24), "特別区分の課税標準額", inhabitantBase, "⑤"),
              box(
                circled(25),
                "同上に対する税額",
                inhabitantRaw,
                `㉔×${rules.inhabitantRate}/100`,
              ),
              box(
                circled(28),
                "所得金額総額",
                Math.max(0, income),
                "(68)－(69)",
              ),
              ...[band1, band2, band3].flatMap((band, index) => [
                box(
                  `${circled(29 + index)}課税標準`,
                  bandNames[index]!,
                  band,
                  "千円未満切捨て",
                  {
                    ruleKey: `local.business_tax.rate.band_${index + 1}`,
                  },
                ),
                box(
                  `${circled(29 + index)}税額`,
                  `${bandNames[index]}の税額`,
                  bandTax[index]!,
                  `×${rules.businessRates[index]}/100（百円未満切捨て）`,
                  {
                    ruleKey: `local.business_tax.rate.band_${index + 1}`,
                  },
                ),
              ]),
              box(
                `${circled(32)}課税標準`,
                "所得割の計",
                taxable,
                "㉙＋㉚＋㉛",
              ),
              box(
                `${circled(32)}税額`,
                "所得割の税額の計",
                businessTax,
                "㉙＋㉚＋㉛",
              ),
              box(circled(40), "合計事業税額", businessTax, "㉜＋㉟＋㊲＋㊴"),
              box(circled(43), "差引事業税額", businessTax, "㊵－㊶－㊷"),
              box(
                circled(44),
                "既に納付の確定した当期分の事業税額",
                interim.enterprise,
              ),
              box(
                circled(46),
                "この申告により納付すべき事業税額",
                businessFinal,
                "㊸－㊹－㊺",
              ),
              box(circled(47), "㊻の内訳・所得割", businessFinal),
              box(
                "(53)課税標準",
                "所得割に係る特別法人事業税額の課税標準",
                businessTax,
                "標準税率による所得割額",
              ),
              box(
                "(53)税額",
                "所得割に係る特別法人事業税額",
                specialBusinessTax,
                `×${rules.specialBusinessRate}/100（百円未満切捨て）`,
                {
                  ruleKey: "local.special_business_tax.rate",
                },
              ),
              box(
                "(55)",
                "合計特別法人事業税額",
                specialBusinessTax,
                "(53)＋(54)",
              ),
              box(
                "(57)",
                "差引特別法人事業税額",
                specialBusinessTax,
                "(55)－(56)",
              ),
              box(
                "(60)",
                "この申告により納付すべき特別法人事業税額",
                specialFinal,
                "(57)－(58)－(59)",
              ),
              box(
                "(63)",
                "所得金額（法人税の明細書（別表4）の(34)）",
                beforeLosses,
              ),
              box("(68)", "仮計", beforeLosses, "(63)＋(64)＋(65)－(66)－(67)"),
              box("(69)", "繰越欠損金額等の当期控除額", lossUsed),
              box(
                "(70)",
                "法人税の所得金額（法人税の明細書（別表4）の(52)）",
                income,
              ),
            ],
          },
        ],
        totals: [
          {
            code: "inhabitant",
            nameJa: "法人都民税",
            nameEn: "Tokyo inhabitant tax",
            amount: inhabitantFinal,
          },
          {
            code: "enterprise",
            nameJa: "法人事業税・特別法人事業税",
            nameEn: "Business tax and special business tax",
            amount: enterpriseFinal,
          },
        ],
        dueDate,
      };
  return {
    corporate,
    local,
    taxes: {
      income,
      corporate: corporatePay,
      localCorporate: localPay,
      defence: defencePay,
      inhabitant: inhabitantFinal,
      enterprise: enterpriseFinal,
    },
    carry: {
      losses: lossesAfter,
      unpaid: {
        corporate: nationalFinal,
        inhabitant: inhabitantFinal,
        enterprise: enterpriseFinal,
      },
    },
  };
}
