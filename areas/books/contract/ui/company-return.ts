import {
  ledgerDepreciationRows,
  ledgerLastDay,
  ledgerNextMonth,
  type LedgerBusinessYear,
  type LedgerDepreciationRow,
} from "@kiji-kinetics/ledger-contracts";

import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  circled,
  eraDate,
  eraMonth,
  eraPeriod as yearRange,
  percentOf,
  returnBox as box,
  returnTextBox as textBox,
  roundDown as down,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
} from "./tax-return.ts";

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
  useYear: Readonly<{ year: string; firstMonth: string; lastMonth: string }>;
}> &
  ReturnAssetFigures;

type ReturnAssetFigures = Readonly<{
  yearMonths: number;
  ratePerMille: number | null;
  baseRatePerMille: number | null;
  decliningRatePerMille: number | null;
  decliningAmount: number | null;
  adjustedAmount: number | null;
  guaranteeAmount: number | null;
  guaranteePer100k: number | null;
  revisedBase: number | null;
}>;

function perMille(numerator: number | null, denominator: number | null) {
  return numerator === null || denominator === null
    ? null
    : Math.round((numerator * 1000) / denominator);
}

export function returnAssetFigures(
  terms: Parameters<typeof ledgerDepreciationRows>[0],
  business: LedgerBusinessYear,
  row: LedgerDepreciationRow,
): ReturnAssetFigures {
  const declining =
    terms.method === "declining_balance"
      ? ledgerDepreciationRows(
          {
            ...terms,
            cost: row.openingBookValue,
            openingAccumulated: 0,
            residual: 0,
            guaranteePer100k: 0,
          },
          [{ ...business, posted: null }],
        )[0]
      : undefined;
  return {
    yearMonths: row.yearMonths,
    ratePerMille: perMille(row.rateNumerator, row.rateDenominator),
    baseRatePerMille: terms.ratePerMille,
    decliningRatePerMille:
      declining === undefined
        ? null
        : perMille(declining.rateNumerator, declining.rateDenominator),
    decliningAmount: declining?.limit ?? null,
    adjustedAmount: row.adjustedAmount,
    guaranteeAmount: row.guaranteeAmount,
    guaranteePer100k: terms.guaranteePer100k,
    revisedBase: row.revisedBase,
  };
}

export type CompanyYearInputs = Readonly<{
  year: string;
  firstMonth: string;
  lastMonth: string;
  months: number;
  capital: number;
  staff?: number;
  netIncome: number;
  incomeTaxesExpense: number;
  provisionAdded: number;
  provisionPaid: number;
  provisionOpening: number;
  provisionClosing: number;
  retainedOpening: number;
  retainedClosing: number;
  interim: Readonly<{
    corporate: number;
    localCorporate: number;
    defence: number;
    inhabitant: number;
    perCapita?: number;
    enterprise: number;
    specialBusiness?: number;
  }>;
  withheldIncomeTax: number;
  depreciationExcess: number;
  directorPayExcess: number;
  entertainment: number;
  entertainmentDining: number;
  assets: readonly ReturnAssetRow[];
}>;

export type CompanyCarry = Readonly<{
  losses: readonly Readonly<{
    year: string;
    firstMonth: string;
    lastMonth: string;
    amount: number;
  }>[];
  unpaid: Readonly<{
    corporate: number;
    inhabitant: number;
    enterprise: number;
  }>;
  refunds: Readonly<{
    national: number;
    inhabitant: number;
    incomeTax: number;
  }>;
}>;

export const COMPANY_CARRY_NONE: CompanyCarry = {
  losses: [],
  unpaid: { corporate: 0, inhabitant: 0, enterprise: 0 },
  refunds: { national: 0, inhabitant: 0, incomeTax: 0 },
};

type Rules = Readonly<{
  standardRate: number;
  smallRate: number;
  smallIncomeLimit: number;
  smallRateSpecial: boolean;
  largeIncome: Readonly<{ rate: number; limit: number }> | null;
  localCorporateRate: number;
  defenceRate: number;
  defenceDeduction: number;
  lossPercent: number;
  entertainmentLimit: number;
  diningPercent: number;
  baseUnit: number;
  taxUnit: number;
  localBaseUnit: number;
  localTaxUnit: number;
  capitalLimit: number;
  inhabitantRates: Readonly<{ standard: number; excess: number }>;
  inhabitantTaxLimit: number;
  perCapita: Readonly<{ amount: number; key: string }>;
  businessRates: Readonly<{
    standard: readonly [number, number, number];
    excess: readonly [number, number, number];
  }>;
  businessLimits: readonly [number, number];
  businessIncomeLimit: number;
  specialBusinessRate: number;
  dueMonths: number;
}>;

function perCapitaKey(
  inputs: CompanyYearInputs,
  capitalLimit: number,
  staffLimit: number,
): string {
  const capital = inputs.capital <= capitalLimit ? "small" : "mid";
  const staff = (inputs.staff ?? 0) > staffLimit ? "_over_50_staff" : "";
  return `local.tokyo.per_capita.${capital}_capital${staff}`;
}

function rulesOf(inputs: CompanyYearInputs): Rules | undefined {
  const start = `${inputs.firstMonth}-01`;
  const end = ledgerLastDay(inputs.lastMonth);
  const on = (key: string, date = start) =>
    taxRuleOn(JP_TAX_RULES_2026, key, date)?.value;
  const special = on("corporate.rate.small_company_special");
  const largeRate = on("corporate.rate.small_company_special_large_income");
  const largeLimit = on("corporate.rate.small_company_special_income_limit");
  const perCapitaCapital = on(
    "local.tokyo.per_capita.small_capital_limit",
    end,
  );
  const staffLimit = on("local.tokyo.per_capita.staff_limit", end);
  const perCapita =
    perCapitaCapital === undefined || staffLimit === undefined
      ? undefined
      : perCapitaKey(inputs, perCapitaCapital, staffLimit);
  const values = {
    standardRate: on("corporate.rate.standard"),
    smallRate: special ?? on("corporate.rate.small_company"),
    smallIncomeLimit: on("corporate.rate.small_company_income_limit"),
    localCorporateRate: on("corporate.local_corporate_tax.rate"),
    defenceRate: on("corporate.defence_tax.rate"),
    defenceDeduction: on("corporate.defence_tax.basic_deduction"),
    lossPercent: on("corporate.loss.small_company_deduction_percent"),
    entertainmentLimit: on("corporate.entertainment.fixed_limit"),
    diningPercent: on("corporate.entertainment.dining_percent"),
    baseUnit: on("national_tax.base_rounding_unit"),
    taxUnit: on("national_tax.amount_rounding_unit"),
    localBaseUnit: on("local_tax.base_rounding_unit"),
    localTaxUnit: on("local_tax.amount_rounding_unit"),
    capitalLimit: on("corporate.small_company.capital_limit", end),
    inhabitantRate: on("local.tokyo.inhabitant.corporate_tax_part"),
    inhabitantExcess: on("local.tokyo.inhabitant.excess_rate"),
    inhabitantTaxLimit: on("local.tokyo.inhabitant.standard_rate_tax_limit"),
    perCapita: perCapita === undefined ? undefined : on(perCapita, end),
    band1: on("local.business_tax.rate.band_1"),
    band2: on("local.business_tax.rate.band_2"),
    band3: on("local.business_tax.rate.band_3"),
    excess1: on("local.tokyo.business_tax.excess_rate.band_1"),
    excess2: on("local.tokyo.business_tax.excess_rate.band_2"),
    excess3: on("local.tokyo.business_tax.excess_rate.band_3"),
    limit1: on("local.business_tax.band_1_income_limit"),
    limit2: on("local.business_tax.band_2_income_limit"),
    businessIncomeLimit: on(
      "local.tokyo.business_tax.standard_rate_income_limit",
    ),
    specialBusinessRate: on("local.special_business_tax.rate"),
    dueMonths: on("corporate.return.due_months", end),
  };
  const entries = Object.entries(values);
  if (
    perCapita === undefined ||
    entries.some(([, value]) => value === undefined)
  )
    return undefined;
  const v = Object.fromEntries(entries) as Record<keyof typeof values, number>;
  return {
    standardRate: v.standardRate,
    smallRate: v.smallRate,
    smallIncomeLimit: v.smallIncomeLimit,
    smallRateSpecial: special !== undefined,
    largeIncome:
      largeRate === undefined || largeLimit === undefined
        ? null
        : { rate: largeRate, limit: largeLimit },
    localCorporateRate: v.localCorporateRate,
    defenceRate: v.defenceRate,
    defenceDeduction: v.defenceDeduction,
    lossPercent: v.lossPercent,
    entertainmentLimit: v.entertainmentLimit,
    diningPercent: v.diningPercent,
    baseUnit: v.baseUnit,
    taxUnit: v.taxUnit,
    localBaseUnit: v.localBaseUnit,
    localTaxUnit: v.localTaxUnit,
    capitalLimit: v.capitalLimit,
    inhabitantRates: { standard: v.inhabitantRate, excess: v.inhabitantExcess },
    inhabitantTaxLimit: v.inhabitantTaxLimit,
    perCapita: { amount: v.perCapita, key: perCapita },
    businessRates: {
      standard: [v.band1, v.band2, v.band3],
      excess: [v.excess1, v.excess2, v.excess3],
    },
    businessLimits: [v.limit1, v.limit2],
    businessIncomeLimit: v.businessIncomeLimit,
    specialBusinessRate: v.specialBusinessRate,
    dueMonths: v.dueMonths,
  };
}

function forMonths(amount: number, months: number): number {
  return Math.floor((amount * months) / 12);
}

const PAST_COLUMNS = 5;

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
      textBox(`5-${column}`, "事業の用に供した年月", eraMonth(asset.inUseOn)),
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
      textBox(
        `25-${column}`,
        "定率法の償却率",
        asset.yearMonths < 12 &&
          asset.baseRatePerMille !== asset.decliningRatePerMille
          ? `(${rate(asset.baseRatePerMille)}) ${rate(asset.decliningRatePerMille)}`
          : rate(asset.decliningRatePerMille),
      ),
      box(
        `26-${column}`,
        "調整前償却額",
        asset.decliningAmount,
        "(18)×(25)×事業供用月数/当期の月数",
        asset.adjustedAmount === asset.decliningAmount ||
          asset.adjustedAmount === null
          ? {}
          : {
              inputs: [
                {
                  label: "(18)×年の償却率（償却保証額と比べる額）",
                  amount: asset.adjustedAmount,
                },
              ],
            },
      ),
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
            textBox(`30-${column}`, "改定償却率", rate(asset.ratePerMille)),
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
        textBox(`4-${column}`, "事業の用に供した年月", eraMonth(asset.inUseOn)),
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

export type CompanyTaxes = Readonly<{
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

function afterInterim(due: number, interim: number) {
  return {
    net: due - interim,
    pay: Math.max(0, due - interim),
    back: Math.max(0, interim - due),
  };
}

function exactPercentOf(amount: number, percent: number): number {
  return Math.floor((amount * Math.round(percent * 1000)) / 100_000);
}

function yearsAfter(month: string, years: number): string {
  return `${Number(month.slice(0, 4)) + years}${month.slice(4)}`;
}

function companyFigures(
  inputs: CompanyYearInputs,
  carry: CompanyCarry,
  rules: Rules,
) {
  const { months, interim } = inputs;
  const interimPerCapita = interim.perCapita ?? 0;
  const interimSpecial = interim.specialBusiness ?? 0;

  const diningBase = percentOf(inputs.entertainmentDining, rules.diningPercent);
  const fixedLimit = Math.min(
    inputs.entertainment,
    forMonths(rules.entertainmentLimit, months),
  );
  const entertainmentLimit = Math.max(diningBase, fixedLimit);
  const entertainmentExcess = inputs.entertainment - entertainmentLimit;

  let paidLeft = Math.max(0, inputs.provisionPaid);
  const payFrom = (owed: number) => {
    const paid = Math.min(paidLeft, owed);
    paidLeft -= paid;
    return paid;
  };
  const paid = {
    corporate: payFrom(carry.unpaid.corporate),
    inhabitant: payFrom(carry.unpaid.inhabitant),
    enterprise: payFrom(carry.unpaid.enterprise),
  };
  const paidOther = paidLeft;
  const left = {
    corporate: carry.unpaid.corporate - paid.corporate,
    inhabitant: carry.unpaid.inhabitant - paid.inhabitant,
    enterprise: carry.unpaid.enterprise - paid.enterprise,
  };

  const interimCorporate =
    interim.corporate + interim.localCorporate + interim.defence;
  const interimInhabitant = interim.inhabitant + interimPerCapita;
  const interimEnterprise = interim.enterprise + interimSpecial;
  const unexplained = Math.max(
    0,
    inputs.incomeTaxesExpense -
      inputs.provisionAdded -
      interimCorporate -
      interimInhabitant -
      interimEnterprise -
      inputs.withheldIncomeTax,
  );
  const expensedCorporate = interimCorporate + unexplained;
  const added =
    expensedCorporate +
    interimInhabitant +
    inputs.provisionAdded +
    inputs.depreciationExcess +
    inputs.directorPayExcess +
    entertainmentExcess;
  const enterprisePaid = paid.enterprise;
  const refundsBack = carry.refunds.national + carry.refunds.inhabitant;
  const incomeTaxBack = carry.refunds.incomeTax;
  const deducted = enterprisePaid + refundsBack + incomeTaxBack;
  const provisional = inputs.netIncome + added - deducted;
  const beforeLosses = provisional + inputs.withheldIncomeTax;

  const nextFirstMonth = ledgerNextMonth(inputs.lastMonth);
  const lossRows: {
    year: string;
    firstMonth: string;
    lastMonth: string;
    amount: number;
    used: number;
    left: number;
    expires: boolean;
  }[] = [];
  const lossLimit =
    beforeLosses > 0 ? percentOf(beforeLosses, rules.lossPercent) : 0;
  let room = lossLimit;
  for (const each of carry.losses) {
    const years = taxRuleOn(
      JP_TAX_RULES_2026,
      "corporate.loss.carry_forward_years",
      `${each.firstMonth}-01`,
    )?.value;
    const lastStart =
      years === undefined ? null : yearsAfter(each.firstMonth, years);
    if (lastStart === null || inputs.firstMonth > lastStart) continue;
    const used = Math.min(room, each.amount);
    room -= used;
    lossRows.push({
      ...each,
      used,
      left: each.amount - used,
      expires: lastStart < nextFirstMonth,
    });
  }
  const lossUsed = lossLimit - room;
  const income = beforeLosses - lossUsed;
  const newLoss = income < 0 ? -income : 0;
  const lossesAfter = [
    ...lossRows
      .filter((each) => each.left > 0 && !each.expires)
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

  const taxable = income > 0 ? down(income, rules.baseUnit) : 0;
  const lowBand = Math.min(
    taxable,
    down(forMonths(rules.smallIncomeLimit, months), rules.baseUnit),
  );
  const largeIncome =
    rules.smallRateSpecial &&
    rules.largeIncome !== null &&
    income * 12 > rules.largeIncome.limit * months;
  const smallRate =
    largeIncome && rules.largeIncome !== null
      ? rules.largeIncome.rate
      : rules.smallRate;
  const highBand = taxable - lowBand;
  const lowTax = percentOf(lowBand, smallRate);
  const highTax = percentOf(highBand, rules.standardRate);
  const corporateTax = lowTax + highTax;
  const credited = Math.min(corporateTax, inputs.withheldIncomeTax);
  const creditLeft = inputs.withheldIncomeTax - credited;
  const corporateDue = down(corporateTax - credited, rules.taxUnit);
  const corporateAfter = afterInterim(corporateDue, interim.corporate);
  const localBase = down(corporateTax, rules.baseUnit);
  const localTax = percentOf(localBase, rules.localCorporateRate);
  const localDue = down(localTax, rules.taxUnit);
  const localAfter = afterInterim(localDue, interim.localCorporate);
  const defenceDeduction = forMonths(rules.defenceDeduction, months);
  const defenceBase = down(
    Math.max(0, corporateTax - defenceDeduction),
    rules.baseUnit,
  );
  const defenceTax = percentOf(defenceBase, rules.defenceRate);
  const defenceDue = down(defenceTax, rules.taxUnit);
  const defenceAfter = afterInterim(defenceDue, interim.defence);

  const inhabitantBase = down(corporateTax, rules.localBaseUnit);
  const inhabitantExcess =
    inhabitantBase * 12 > rules.inhabitantTaxLimit * months;
  const inhabitantRate = inhabitantExcess
    ? rules.inhabitantRates.excess
    : rules.inhabitantRates.standard;
  const inhabitantRaw = percentOf(inhabitantBase, inhabitantRate);
  const inhabitantOnTax = down(inhabitantRaw, rules.localTaxUnit);
  const perCapita = down(
    forMonths(rules.perCapita.amount, months),
    rules.localTaxUnit,
  );
  const yearly = (amount: number) =>
    down(forMonths(amount, months), rules.localBaseUnit);
  const band1 = Math.min(taxable, yearly(rules.businessLimits[0]));
  const band2 = Math.min(
    taxable - band1,
    yearly(rules.businessLimits[1]) - yearly(rules.businessLimits[0]),
  );
  const bands = [band1, band2, taxable - band1 - band2] as const;
  const businessExcess = taxable * 12 > rules.businessIncomeLimit * months;
  const businessRates = businessExcess
    ? rules.businessRates.excess
    : rules.businessRates.standard;
  const bandTaxAt = (rates: readonly [number, number, number]) =>
    bands.map((band, index) =>
      down(exactPercentOf(band, rates[index]!), rules.localTaxUnit),
    ) as [number, number, number];
  const bandTax = bandTaxAt(businessRates);
  const businessTax = bandTax[0] + bandTax[1] + bandTax[2];
  const standardTax = bandTaxAt(rules.businessRates.standard).reduce(
    (sum, each) => sum + each,
    0,
  );
  const specialBusinessTax = down(
    percentOf(standardTax, rules.specialBusinessRate),
    rules.localTaxUnit,
  );
  const inhabitantTaxNet = inhabitantOnTax - interim.inhabitant;
  const perCapitaNet = perCapita - interimPerCapita;
  const businessNet = businessTax - interim.enterprise;
  const specialNet = specialBusinessTax - interimSpecial;
  const positive = (...amounts: number[]) =>
    amounts.reduce((sum, each) => sum + Math.max(0, each), 0);
  const inhabitantPay = positive(inhabitantTaxNet, perCapitaNet);
  const inhabitantBack = positive(-inhabitantTaxNet, -perCapitaNet);
  const enterprisePay = positive(businessNet, specialNet);
  const tokyoBack = inhabitantBack + positive(-businessNet, -specialNet);

  const nationalPay = corporateAfter.pay + localAfter.pay + defenceAfter.pay;
  const nationalBack =
    corporateAfter.back + localAfter.back + defenceAfter.back;
  return {
    diningBase,
    fixedLimit,
    entertainmentLimit,
    entertainmentExcess,
    paid,
    paidOther,
    left,
    interimCorporate,
    interimInhabitant,
    interimEnterprise,
    interimPerCapita,
    interimSpecial,
    expensedCorporate,
    added,
    enterprisePaid,
    refundsBack,
    incomeTaxBack,
    deducted,
    provisional,
    beforeLosses,
    lossRows,
    lossLimit,
    lossUsed,
    income,
    newLoss,
    lossesAfter,
    lossCarried,
    taxable,
    lowBand,
    highBand,
    largeIncome,
    smallRate,
    lowTax,
    highTax,
    corporateTax,
    credited,
    creditLeft,
    corporateDue,
    corporateAfter,
    localBase,
    localTax,
    localDue,
    localAfter,
    defenceDeduction,
    defenceBase,
    defenceTax,
    defenceDue,
    defenceAfter,
    inhabitantBase,
    inhabitantExcess,
    inhabitantRate,
    inhabitantRaw,
    inhabitantOnTax,
    perCapita,
    bands,
    businessExcess,
    businessRates,
    bandTax,
    businessTax,
    standardTax,
    specialBusinessTax,
    inhabitantTaxNet,
    perCapitaNet,
    businessNet,
    specialNet,
    inhabitantPay,
    inhabitantBack,
    enterprisePay,
    tokyoBack,
    nationalPay,
    nationalBack,
    nationalNet: nationalPay - nationalBack,
    inhabitantNet: inhabitantTaxNet + perCapitaNet,
  };
}

type Figures = ReturnType<typeof companyFigures>;

function sheetFour(inputs: CompanyYearInputs, f: Figures): BooksReturnForm {
  return {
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
        f.expensedCorporate,
        "中間申告分の法人税等",
      ),
      box(
        "3①",
        "損金経理をした道府県民税及び市町村民税",
        f.interimInhabitant,
        "中間申告分の都民税（法人税割と均等割）",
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
        f.entertainmentExcess,
        "別表十五「5」",
        {
          ruleKey: "corporate.entertainment.fixed_limit",
        },
      ),
      box("11①", "加算小計", f.added, "(2)～(10)の計"),
      box(
        "13①",
        "納税充当金から支出した事業税等の金額",
        f.enterprisePaid,
        "別表五(二)「35」",
      ),
      ...(f.refundsBack > 0
        ? [
            box(
              "18①",
              "法人税等の中間納付額及び過誤納に係る還付金額",
              f.refundsBack,
              "前期の確定申告による中間納付額の還付",
            ),
          ]
        : []),
      ...(f.incomeTaxBack > 0
        ? [
            box(
              "19①",
              "所得税額等及び欠損金の繰戻しによる還付金額等",
              f.incomeTaxBack,
              "前期の別表一「21」",
            ),
          ]
        : []),
      box("22①", "減算小計", f.deducted, "(12)～(21)の計"),
      box("23①", "仮計", f.provisional, "(1)＋(11)－(22)"),
      box("26①", "仮計", f.provisional, "(23)から(25)までの計"),
      box(
        "29①",
        "法人税額から控除される所得税額",
        inputs.withheldIncomeTax,
        "別表六(一)「6の③」",
      ),
      box("34①", "合計", f.beforeLosses, "(26)＋(27)＋(29)＋(30)＋(31)＋(32)"),
      box("39①", "差引計", f.beforeLosses, "(34)＋(37)＋(38)"),
      box("43①", "差引計", f.beforeLosses, "(39)＋(40)±(41)"),
      box("44①", "欠損金等の当期控除額", -f.lossUsed, "別表七(一)「4の計」", {
        ruleKey: "corporate.loss.carry_forward_years",
      }),
      box("45①", "総計", f.income, "(43)＋(44)"),
      box("52①", "所得金額又は欠損金額", f.income, "(45)"),
    ],
  };
}

function sheetOne(
  inputs: CompanyYearInputs,
  rules: Rules,
  f: Figures,
): BooksReturnForm {
  return {
    code: "corporate_1",
    numberJa: "別表一",
    nameJa: "各事業年度の所得に係る申告書－内国法人の分",
    boxes: [
      textBox("事業年度", "事業年度", yearRange(inputs)),
      box("1", "所得金額又は欠損金額", f.income, "別表四「52の①」"),
      box("2", "法人税額", f.corporateTax, "(77)＋(78)＋(79)"),
      box("9", "法人税額計", f.corporateTax, "(2)－(3)＋(4)＋(6)＋(8)"),
      box("12", "控除税額", f.credited, "(18)と(9)のうち少ない金額"),
      box(
        "13",
        "差引所得に対する法人税額",
        f.corporateDue,
        "(9)－(10)－(11)－(12)（百円未満切捨て）",
        {
          ruleKey: "national_tax.amount_rounding_unit",
        },
      ),
      box("14", "中間申告分の法人税額", inputs.interim.corporate),
      box(
        "15",
        "差引確定法人税額",
        f.corporateAfter.pay,
        "(13)－(14)（マイナスの場合は(22)へ）",
      ),
      box("16", "所得税の額", inputs.withheldIncomeTax, "別表六(一)「6の③」"),
      box("18", "控除税額の計", inputs.withheldIncomeTax, "(16)＋(17)"),
      box("19", "控除した金額", f.credited, "(12)"),
      box("20", "控除しきれなかった金額", f.creditLeft, "(18)－(19)"),
      box("21", "所得税額等の還付金額", f.creditLeft, "(20)"),
      box("22", "中間納付額", f.corporateAfter.back, "(14)－(13)"),
      box(
        "24",
        "還付金額の計",
        f.creditLeft + f.corporateAfter.back,
        "(21)＋(22)＋(23)",
      ),
      box("26", "欠損金等の当期控除額", f.lossUsed, "別表七(一)「4の計」"),
      box(
        "27",
        "翌期へ繰り越す欠損金額",
        f.lossCarried,
        "別表七(一)「5の合計」",
      ),
      box(
        "28",
        "基準法人税額・所得の金額に対する法人税額",
        f.corporateTax,
        "(2)－(3)＋(4)＋(6)＋(9の外書)",
      ),
      box(
        "30",
        "課税標準法人税額",
        f.localBase,
        "(28)＋(29)（千円未満切捨て）",
        {
          ruleKey: "national_tax.base_rounding_unit",
        },
      ),
      box("31", "地方法人税額", f.localTax, "(82)"),
      box("34", "所得地方法人税額", f.localTax, "(31)＋(32)＋(33)"),
      box(
        "38",
        "差引地方法人税額",
        f.localDue,
        "(34)－(35)－(36)－(37)（百円未満切捨て）",
      ),
      box("39", "中間申告分の地方法人税額", inputs.interim.localCorporate),
      box(
        "40",
        "差引確定地方法人税額",
        f.localAfter.pay,
        "(38)－(39)（マイナスの場合は(42)へ）",
      ),
      box("42", "中間納付額", f.localAfter.back, "(39)－(38)"),
      box("43", "還付金額の計", f.localAfter.back, "(41)＋(42)"),
      box(
        "45",
        "基準法人税額・所得の金額に対する法人税額",
        f.corporateTax,
        "(2)－(3)＋(4)＋(6)＋(9の外書)",
      ),
      box("47", "基礎控除額", f.defenceDeduction, "500万円×当期の月数/12", {
        ruleKey: "corporate.defence_tax.basic_deduction",
      }),
      box("49", "課税標準法人税額", f.defenceBase, "(67)＋(69)"),
      box("50", "防衛特別法人税額", f.defenceTax, "(68)"),
      box("53", "防衛特別法人税額計", f.defenceTax, "(50)＋(51)＋(52)"),
      box(
        "57",
        "差引防衛特別法人税額",
        f.defenceDue,
        "(53)－(54)－(55)－(56)（百円未満切捨て）",
      ),
      box("58", "中間申告分の防衛特別法人税額", inputs.interim.defence),
      box(
        "59",
        "差引確定防衛特別法人税額",
        f.defenceAfter.pay,
        "(57)－(58)（マイナスの場合は(61)へ）",
      ),
      box("61", "中間納付額", f.defenceAfter.back, "(58)－(57)"),
      box("62", "還付金額の計", f.defenceAfter.back, "(60)＋(61)"),
      box(
        "67",
        "所得の金額に対する法人税額に係る課税標準法人税額",
        f.defenceBase,
        "(45)－(47)（千円未満切捨て、マイナスは0）",
      ),
      box("68", "同上の4％相当額", f.defenceTax, "(67)×4％", {
        ruleKey: "corporate.defence_tax.rate",
      }),
      box(
        "74",
        "(1)のうち中小法人等の年800万円相当額以下の金額",
        f.lowBand,
        "(1)と800万円×当期の月数/12のうち少ない金額（千円未満切捨て）",
        {
          ruleKey: "corporate.rate.small_company_income_limit",
        },
      ),
      box("76", "その他の所得金額", f.highBand, "(1)－(74)－(75)"),
      box(
        "77",
        `(74)の${f.smallRate}％相当額`,
        f.lowTax,
        `(74)×${f.smallRate}％`,
        {
          ruleKey: f.largeIncome
            ? "corporate.rate.small_company_special_large_income"
            : rules.smallRateSpecial
              ? "corporate.rate.small_company_special"
              : "corporate.rate.small_company",
        },
      ),
      box(
        "79",
        `(76)の${rules.standardRate}％相当額`,
        f.highTax,
        `(76)×${rules.standardRate}％`,
        {
          ruleKey: "corporate.rate.standard",
        },
      ),
      box("80", "所得の金額に対する法人税額", f.localBase, "(28)"),
      box(
        "82",
        `(80)の${rules.localCorporateRate}％相当額`,
        f.localTax,
        `(80)×${rules.localCorporateRate}％`,
        {
          ruleKey: "corporate.local_corporate_tax.rate",
        },
      ),
    ],
  };
}

function sheetFifteen(
  inputs: CompanyYearInputs,
  rules: Rules,
  f: Figures,
): BooksReturnForm {
  return {
    code: "corporate_15",
    numberJa: "別表十五",
    nameJa: "交際費等の損金算入に関する明細書",
    boxes: [
      box("1", "支出交際費等の額", inputs.entertainment, "(8)の計"),
      box(
        "2",
        "支出接待飲食費損金算入基準額",
        f.diningBase,
        `(9)の計×${rules.diningPercent}/100`,
        {
          ruleKey: "corporate.entertainment.dining_percent",
        },
      ),
      box(
        "3",
        "中小法人等の定額控除限度額",
        f.fixedLimit,
        "(1)と800万円×当期の月数/12のうち少ない金額",
        {
          ruleKey: "corporate.entertainment.fixed_limit",
        },
      ),
      box("4", "損金算入限度額", f.entertainmentLimit, "(2)又は(3)"),
      box("5", "損金不算入額", f.entertainmentExcess, "(1)－(4)"),
      box("6-交際費", "支出額", inputs.entertainment),
      box("8-交際費", "差引交際費等の額", inputs.entertainment, "(6)－(7)"),
      box("9-交際費", "(8)のうち接待飲食費の額", inputs.entertainmentDining),
      box("6-計", "支出額の計", inputs.entertainment),
      box("8-計", "差引交際費等の額の計", inputs.entertainment),
      box("9-計", "接待飲食費の額の計", inputs.entertainmentDining),
    ],
  };
}

function sheetSeven(rules: Rules, f: Figures): BooksReturnForm {
  const carried = (each: Figures["lossRows"][number]) =>
    each.expires ? 0 : each.left;
  return {
    code: "corporate_7_1",
    numberJa: "別表七(一)",
    nameJa: "欠損金の損金算入等に関する明細書",
    boxes: [
      box(
        "1",
        "控除前所得金額",
        Math.max(0, f.beforeLosses),
        "別表四「43の①」",
      ),
      box("2", "損金算入限度額", f.lossLimit, `(1)×${rules.lossPercent}/100`, {
        ruleKey: "corporate.loss.small_company_deduction_percent",
      }),
      ...f.lossRows.flatMap((each, index) => [
        textBox(`事業年度-${index + 1}`, "事業年度", yearRange(each)),
        box(`3-${index + 1}`, "控除未済欠損金額", each.amount),
        box(`4-${index + 1}`, "当期控除額", each.used),
        box(
          `5-${index + 1}`,
          "翌期繰越額",
          carried(each),
          each.expires ? "繰越期限の到来により翌期へ繰り越さない" : "(3)－(4)",
          {
            ruleKey: "corporate.loss.carry_forward_years",
            ...(each.expires && each.left > 0
              ? { inputs: [{ label: "切り捨てる欠損金額", amount: each.left }] }
              : {}),
          },
        ),
      ]),
      box(
        "3-計",
        "控除未済欠損金額の計",
        f.lossRows.reduce((sum, each) => sum + each.amount, 0),
      ),
      box("4-計", "当期控除額の計", f.lossUsed),
      box(
        "5-計",
        "翌期繰越額の計",
        f.lossRows.reduce((sum, each) => sum + carried(each), 0),
      ),
      box("当期分-欠損金額", "当期分・欠損金額", f.newLoss, "別表四「52の①」"),
      box("当期分-青色欠損金額", "当期分・青色欠損金額", f.newLoss),
      box("5-当期分", "当期分・翌期繰越額", f.newLoss),
      box("5-合計", "翌期繰越額の合計", f.lossCarried),
    ],
  };
}

function sheetFiveOne(
  inputs: CompanyYearInputs,
  carry: CompanyCarry,
  f: Figures,
): BooksReturnForm {
  const national = {
    opening: -carry.unpaid.corporate + carry.refunds.national,
    down: -(f.paid.corporate + f.interimCorporate) + carry.refunds.national,
    interim: -f.interimCorporate,
    final: -f.nationalNet,
    closing: -f.left.corporate - f.nationalNet,
  };
  const inhabitant = {
    opening: -carry.unpaid.inhabitant + carry.refunds.inhabitant,
    down: -(f.paid.inhabitant + f.interimInhabitant) + carry.refunds.inhabitant,
    interim: -f.interimInhabitant,
    final: -f.inhabitantNet,
    closing: -f.left.inhabitant - f.inhabitantNet,
  };
  return {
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
        national.opening,
      ),
      box("27②", "同・当期の減", national.down),
      box("27③中間", "同・当期の増（中間）", national.interim),
      box("27③確定", "同・当期の増（確定）", national.final),
      box("27④", "同・翌期首", national.closing, "①－②＋③"),
      box("29①", "未納道府県民税・期首", inhabitant.opening),
      box("29②", "同・当期の減", inhabitant.down),
      box("29③中間", "同・当期の増（中間）", inhabitant.interim),
      box("29③確定", "同・当期の増（確定）", inhabitant.final),
      box("29④", "同・翌期首", inhabitant.closing, "①－②＋③"),
      box(
        "31①",
        "差引合計額・期首",
        inputs.retainedOpening +
          inputs.provisionOpening +
          national.opening +
          inhabitant.opening,
      ),
      box(
        "31④",
        "差引合計額・翌期首",
        inputs.retainedClosing +
          inputs.provisionClosing +
          national.closing +
          inhabitant.closing,
      ),
      box("32①", "資本金又は出資金・期首", inputs.capital),
      box("32④", "資本金又は出資金・翌期首", inputs.capital),
      box("36①", "資本金等の額の差引合計額・期首", inputs.capital),
      box("36④", "資本金等の額の差引合計額・翌期首", inputs.capital),
    ],
  };
}

function sheetFiveTwo(
  inputs: CompanyYearInputs,
  carry: CompanyCarry,
  f: Figures,
): BooksReturnForm {
  const provisionPaid = Math.max(0, inputs.provisionPaid);
  return {
    code: "corporate_5_2",
    numberJa: "別表五(二)",
    nameJa: "租税公課の納付状況等に関する明細書",
    boxes: [
      box("1①", "法人税等・前期分・期首現在未納税額", carry.unpaid.corporate),
      box("1③", "同・充当金取崩しによる納付", f.paid.corporate),
      box("1⑥", "同・期末現在未納税額", f.left.corporate, "①－③"),
      box("3②", "法人税等・当期分中間・当期発生税額", f.interimCorporate),
      box("3⑤", "同・損金経理による納付", f.interimCorporate),
      box("4②", "法人税等・当期分確定・当期発生税額", f.nationalNet),
      box("4⑥", "同・期末現在未納税額", f.nationalNet),
      box("5①", "法人税等・計・期首現在未納税額", carry.unpaid.corporate),
      box(
        "5②",
        "法人税等・計・当期発生税額",
        f.interimCorporate + f.nationalNet,
      ),
      box("5③", "同・充当金取崩しによる納付", f.paid.corporate),
      box("5⑤", "同・損金経理による納付", f.interimCorporate),
      box(
        "5⑥",
        "同・期末現在未納税額",
        f.left.corporate + f.nationalNet,
        "①＋②－③－④－⑤",
      ),
      box(
        "6①",
        "道府県民税・前期分・期首現在未納税額",
        carry.unpaid.inhabitant,
      ),
      box("6③", "同・充当金取崩しによる納付", f.paid.inhabitant),
      box("6⑥", "同・期末現在未納税額", f.left.inhabitant, "①－③"),
      box("8②", "道府県民税・当期分中間・当期発生税額", f.interimInhabitant),
      box("8⑤", "同・損金経理による納付", f.interimInhabitant),
      box("9②", "道府県民税・当期分確定・当期発生税額", f.inhabitantNet),
      box("9⑥", "同・期末現在未納税額", f.inhabitantNet),
      box("10①", "道府県民税・計・期首現在未納税額", carry.unpaid.inhabitant),
      box(
        "10②",
        "道府県民税・計・当期発生税額",
        f.interimInhabitant + f.inhabitantNet,
      ),
      box("10③", "道府県民税・計・充当金取崩しによる納付", f.paid.inhabitant),
      box("10⑤", "同・損金経理による納付", f.interimInhabitant),
      box(
        "10⑥",
        "同・期末現在未納税額",
        f.left.inhabitant + f.inhabitantNet,
        "①＋②－③－④－⑤",
      ),
      box(
        "16②",
        "事業税及び特別法人事業税・前期分・当期発生税額",
        carry.unpaid.enterprise,
      ),
      box("16③", "同・充当金取崩しによる納付", f.paid.enterprise),
      box("16⑥", "同・期末現在未納税額", f.left.enterprise, "②－③"),
      box(
        "18②",
        "事業税及び特別法人事業税・当期中間分・当期発生税額",
        f.interimEnterprise,
      ),
      box("18⑤", "同・損金経理による納付", f.interimEnterprise),
      box(
        "19②",
        "事業税及び特別法人事業税・計・当期発生税額",
        carry.unpaid.enterprise + f.interimEnterprise,
      ),
      box(
        "19③",
        "事業税及び特別法人事業税・計・充当金取崩しによる納付",
        f.paid.enterprise,
      ),
      box("19⑤", "同・損金経理による納付", f.interimEnterprise),
      box("19⑥", "同・期末現在未納税額", f.left.enterprise),
      box("30", "期首納税充当金", inputs.provisionOpening),
      box("31", "損金経理をした納税充当金", inputs.provisionAdded),
      box("33", "繰入額の計", inputs.provisionAdded, "(31)＋(32)"),
      box(
        "34",
        "取崩額・法人税額等",
        f.paid.corporate + f.paid.inhabitant,
        "(5の③)＋(10の③)＋(15の③)",
      ),
      box(
        "35",
        "取崩額・事業税及び特別法人事業税",
        f.paid.enterprise,
        "(19の③)",
      ),
      ...(f.paidOther > 0
        ? [
            box(
              "38",
              "取崩額・その他",
              f.paidOther,
              "前期分の税額を超える取崩し",
            ),
          ]
        : []),
      box(
        "40",
        "取崩額の計",
        provisionPaid,
        "(34)＋(35)＋(36)＋(37)＋(38)＋(39)",
      ),
      box(
        "41",
        "期末納税充当金",
        inputs.provisionOpening + inputs.provisionAdded - provisionPaid,
        "(30)＋(33)－(40)",
      ),
    ],
  };
}

function tokyoSix(
  inputs: CompanyYearInputs,
  rules: Rules,
  f: Figures,
): BooksReturnForm {
  const bandNames = [
    "年400万円以下の金額",
    "年400万円を超え年800万円以下の金額",
    "年800万円を超える金額",
  ];
  const inhabitantKey = f.inhabitantExcess
    ? "local.tokyo.inhabitant.excess_rate"
    : "local.tokyo.inhabitant.corporate_tax_part";
  return {
    code: "local_tokyo_6",
    numberJa: "第6号様式",
    nameJa: "法人都民税・法人事業税・特別法人事業税の確定申告書",
    boxes: [
      textBox("事業年度", "事業年度", yearRange(inputs)),
      box(
        circled(1),
        "法人税法の規定によって計算した法人税額",
        f.corporateTax,
        "別表一「2」",
      ),
      box(
        circled(5),
        "課税標準となる法人税額",
        f.inhabitantBase,
        "①＋②－③＋④（千円未満切捨て）",
        { ruleKey: "local.tokyo.inhabitant.standard_rate_tax_limit" },
      ),
      box(
        circled(7),
        "法人税割額",
        f.inhabitantRaw,
        `⑤×${f.inhabitantRate}/100`,
        { ruleKey: inhabitantKey },
      ),
      box(
        circled(13),
        "差引法人税割額",
        f.inhabitantOnTax,
        "⑦－⑧＋⑨－⑩－⑪－⑫（百円未満切捨て）",
      ),
      box(
        circled(14),
        "既に納付の確定した当期分の法人税割額",
        inputs.interim.inhabitant,
      ),
      box(
        circled(16),
        "この申告により納付すべき法人税割額",
        f.inhabitantTaxNet,
        "⑬－⑭－⑮（マイナスは△）",
      ),
      textBox(
        circled(17),
        "算定期間中において事務所等を有していた月数",
        `${inputs.months}`,
      ),
      box(
        circled(18),
        "均等割額",
        f.perCapita,
        `${rules.perCapita.amount}円×⑰/12（百円未満切捨て）`,
        { ruleKey: rules.perCapita.key },
      ),
      box(
        circled(19),
        "既に納付の確定した当期分の均等割額",
        f.interimPerCapita,
      ),
      box(
        circled(20),
        "この申告により納付すべき均等割額",
        f.perCapitaNet,
        "⑱－⑲（マイナスは△）",
      ),
      box(
        circled(21),
        "この申告により納付すべき都民税額",
        f.inhabitantPay,
        "⑯＋⑳（プラスの金額のみ）",
      ),
      box(circled(23), "差引", f.inhabitantPay, "㉑－㉒"),
      box(circled(24), "特別区分の課税標準額", f.inhabitantBase, "⑤"),
      box(
        circled(25),
        "同上に対する税額",
        f.inhabitantRaw,
        `㉔×${f.inhabitantRate}/100`,
        { ruleKey: inhabitantKey },
      ),
      box(circled(28), "所得金額総額", Math.max(0, f.income), "(68)－(69)"),
      ...f.bands.flatMap((band, index) => {
        const ruleKey = f.businessExcess
          ? `local.tokyo.business_tax.excess_rate.band_${index + 1}`
          : `local.business_tax.rate.band_${index + 1}`;
        return [
          box(
            `${circled(29 + index)}課税標準`,
            bandNames[index]!,
            band,
            "千円未満切捨て",
            { ruleKey },
          ),
          box(
            `${circled(29 + index)}税額`,
            `${bandNames[index]}の税額`,
            f.bandTax[index]!,
            `×${f.businessRates[index]}/100（百円未満切捨て）`,
            { ruleKey },
          ),
        ];
      }),
      box(`${circled(32)}課税標準`, "所得割の計", f.taxable, "㉙＋㉚＋㉛", {
        ruleKey: "local.tokyo.business_tax.standard_rate_income_limit",
      }),
      box(
        `${circled(32)}税額`,
        "所得割の税額の計",
        f.businessTax,
        "㉙＋㉚＋㉛",
      ),
      box(circled(40), "合計事業税額", f.businessTax, "㉜＋㉟＋㊲＋㊴"),
      box(circled(43), "差引事業税額", f.businessTax, "㊵－㊶－㊷"),
      box(
        circled(44),
        "既に納付の確定した当期分の事業税額",
        inputs.interim.enterprise,
      ),
      box(
        circled(46),
        "この申告により納付すべき事業税額",
        f.businessNet,
        "㊸－㊹－㊺（マイナスは△）",
      ),
      box(circled(47), "㊻の内訳・所得割", f.businessNet),
      box(
        "(53)課税標準",
        "所得割に係る特別法人事業税額の課税標準",
        f.standardTax,
        f.businessExcess
          ? "標準税率による所得割額（第6号様式別表14の基準法人所得割額）"
          : "標準税率による所得割額（㉜の税額）",
      ),
      box(
        "(53)税額",
        "所得割に係る特別法人事業税額",
        f.specialBusinessTax,
        `×${rules.specialBusinessRate}/100（百円未満切捨て）`,
        {
          ruleKey: "local.special_business_tax.rate",
        },
      ),
      box("(55)", "合計特別法人事業税額", f.specialBusinessTax, "(53)＋(54)"),
      box("(57)", "差引特別法人事業税額", f.specialBusinessTax, "(55)－(56)"),
      box(
        "(58)",
        "既に納付の確定した当期分の特別法人事業税額",
        f.interimSpecial,
      ),
      box(
        "(60)",
        "この申告により納付すべき特別法人事業税額",
        f.specialNet,
        "(57)－(58)－(59)（マイナスは△）",
      ),
      box("(63)", "所得金額（法人税の明細書（別表4）の(34)）", f.beforeLosses),
      box("(68)", "仮計", f.beforeLosses, "(63)＋(64)＋(65)－(66)－(67)"),
      box("(69)", "繰越欠損金額等の当期控除額", f.lossUsed),
      box(
        "(70)",
        "法人税の所得金額（法人税の明細書（別表4）の(52)）",
        f.income,
      ),
      ...(f.tokyoBack > 0
        ? [
            box(
              circled(72),
              "還付請求・中間納付額",
              f.tokyoBack,
              "⑯、⑳、㊻及び(60)のうち△の額の計",
            ),
          ]
        : []),
    ],
  };
}

export function companyReturn(
  inputs: CompanyYearInputs,
  carry: CompanyCarry,
): CompanyReturn {
  const rules = rulesOf(inputs);
  if (rules === undefined || inputs.capital > rules.capitalLimit) {
    const reason = rules === undefined ? "rules_missing" : "form_not_supported";
    return {
      corporate: stopped(inputs, "corporate_tax", reason),
      local: stopped(inputs, "local_tax", reason),
      taxes: null,
      carry,
    };
  }
  const [dueYear, dueMonth] = inputs.lastMonth.split("-").map(Number) as [
    number,
    number,
  ];
  const dueDate = new Date(Date.UTC(dueYear, dueMonth + rules.dueMonths, 0))
    .toISOString()
    .slice(0, 10);
  const f = companyFigures(inputs, carry, rules);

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
      ...(rules.smallRateSpecial && f.lowBand > 0
        ? [
            box(
              "第42条の3の2第1項第1号",
              "中小企業者等の法人税率の特例・適用額",
              f.lowBand,
              "別表一「74」",
              {
                ruleKey: f.largeIncome
                  ? "corporate.rate.small_company_special_large_income"
                  : "corporate.rate.small_company_special",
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
    sheetOne(inputs, rules, f),
    sheetFour(inputs, f),
    sheetFiveOne(inputs, carry, f),
    sheetFiveTwo(inputs, carry, f),
    ...(carry.losses.length > 0 || f.newLoss > 0 ? [sheetSeven(rules, f)] : []),
    ...(inputs.entertainment > 0 ? [sheetFifteen(inputs, rules, f)] : []),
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
        amount: f.corporateAfter.pay - f.creditLeft - f.corporateAfter.back,
      },
      {
        code: "local_corporate",
        nameJa: "地方法人税",
        nameEn: "Local corporate tax",
        amount: f.localAfter.net,
      },
      {
        code: "defence",
        nameJa: "防衛特別法人税",
        nameEn: "Defence special corporate tax",
        amount: f.defenceAfter.net,
      },
    ],
    dueDate,
  };
  const local: BooksReturnView = {
    year: inputs.year,
    kind: "local_tax",
    state: "ready",
    reason: null,
    forms: [tokyoSix(inputs, rules, f)],
    totals: [
      {
        code: "inhabitant",
        nameJa: "法人都民税",
        nameEn: "Tokyo inhabitant tax",
        amount: f.inhabitantNet,
      },
      {
        code: "enterprise",
        nameJa: "法人事業税・特別法人事業税",
        nameEn: "Business tax and special business tax",
        amount: f.businessNet + f.specialNet,
      },
    ],
    dueDate,
  };
  return {
    corporate,
    local,
    taxes: {
      income: f.income,
      corporate: f.corporateAfter.pay,
      localCorporate: f.localAfter.pay,
      defence: f.defenceAfter.pay,
      inhabitant: f.inhabitantPay,
      enterprise: f.enterprisePay,
    },
    carry: {
      losses: f.lossesAfter,
      unpaid: {
        corporate: f.left.corporate + f.nationalPay,
        inhabitant: f.left.inhabitant + f.inhabitantPay,
        enterprise: f.left.enterprise + f.enterprisePay,
      },
      refunds: {
        national: f.nationalBack,
        inhabitant: f.inhabitantBack,
        incomeTax: f.creditLeft,
      },
    },
  };
}
