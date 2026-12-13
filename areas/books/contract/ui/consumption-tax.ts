// The consumption tax return of Japan (Plan 113 phase 4): the calculation of
// 付表1-3 and 付表2-3 (the general method), 付表4-3 and 付表5-3 (the
// simplified method), 第二表 and 第一表, from the totals of the books. It
// follows the guides of the tax agency, 「法人用 消費税及び地方消費税の申告書
// （一般用）の書き方」 and 「（簡易課税用）の書き方」 of November 2026, read on
// 13 December 2026: each box takes its number and its formula from there,
// and a yen fraction is dropped at each step. Each rate, each limit and each
// rounding unit is a row of the rule table.
//
// The tax of the sales is calculated from the totals with tax (割戻し計算).
// The sum of the tax of each invoice (積上げ計算, 消費税法 第45条第5項) is
// not built. A shop whose taxable sales are under 95% of its sales, or over
// ¥500,000,000 a year, is outside the scope: the general method then needs a
// split of the purchases that the books do not hold.
import { ledgerLastDay } from "@kiji-kinetics/ledger-contracts";

import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  circled,
  dayOfNextYear,
  roundDown as down,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
} from "./tax-return.ts";

/** A sum with tax and the returns that take away from it. */
type SalesTotals = Readonly<{ sales: number; returns: number }>;

/** The totals of one rate in a tax period, each with tax. */
export type ConsumptionRateTotals = Readonly<{
  sales: number;
  salesReturns: number;
  /** Purchases with the whole credit: a qualified invoice, or the small-amount rule. */
  purchases: number;
  purchaseReturns: number;
  /** Purchases with no qualified invoice, by the part that the transition rule credits. */
  transitional: readonly Readonly<{
    creditPercent: number;
    purchases: number;
    returns: number;
  }>[];
  badDebts: number;
}>;

/** The sales of one business class of the simplified method, by rate. */
export type ConsumptionClassSales = Readonly<{
  businessClass: number;
  reduced: SalesTotals;
  standard: SalesTotals;
}>;

export type ConsumptionInputs = Readonly<{
  year: string;
  method: "standard" | "simplified" | "exempt";
  /** The first month of the tax period and the count of its months. */
  firstMonth: string;
  months: number;
  reduced: ConsumptionRateTotals;
  standard: ConsumptionRateTotals;
  exportSales: number;
  nonTaxableSales: number;
  interimNational: number;
  interimLocal: number;
  classes: readonly ConsumptionClassSales[];
  dueDate: string | null;
}>;

type Column = "A" | "B";
type Rate = Readonly<{
  column: Column;
  nameJa: string;
  /** The national rate and the whole rate, in hundredths of a percent. */
  national: number;
  whole: number;
}>;

type Rules = Readonly<{
  rates: readonly [Rate, Rate];
  localNumerator: number;
  localDenominator: number;
  baseUnit: number;
  taxUnit: number;
  fullCreditSalesLimit: number;
  fullCreditRatio: number;
  deemedRates: ReadonlyMap<number, number>;
  mainClassShare: number;
}>;

export function rulesOn(date: string): Rules | undefined {
  const value = (key: string) => taxRuleOn(JP_TAX_RULES_2026, key, date)?.value;
  const standard = value("consumption.rate.standard.national");
  const reduced = value("consumption.rate.reduced.national");
  const numerator = value("consumption.rate.local.numerator");
  const denominator = value("consumption.rate.local.denominator");
  const baseUnit = value("national_tax.base_rounding_unit");
  const taxUnit = value("national_tax.amount_rounding_unit");
  const salesLimit = value("consumption.credit.full_credit_sales_limit");
  const ratio = value("consumption.credit.full_credit_ratio_percent");
  const share = value("consumption.simplified.main_class_share");
  const deemed = [1, 2, 3, 4, 5, 6].map(
    (kind) =>
      [
        kind,
        value(`consumption.simplified.deemed_purchase_rate.class_${kind}`),
      ] as const,
  );
  if (
    standard === undefined ||
    reduced === undefined ||
    numerator === undefined ||
    denominator === undefined ||
    baseUnit === undefined ||
    taxUnit === undefined ||
    salesLimit === undefined ||
    ratio === undefined ||
    share === undefined ||
    deemed.some(([, percent]) => percent === undefined)
  )
    return undefined;
  const rate = (column: Column, percent: number): Rate => {
    const national = Math.round(percent * 100);
    return {
      column,
      nameJa: `税率${percent}％適用分`,
      national,
      // The local tax is 22/78 of the national tax: 7.8% gives 10%.
      whole: Math.round((national * (numerator + denominator)) / denominator),
    };
  };
  return {
    rates: [rate("A", reduced), rate("B", standard)],
    localNumerator: numerator,
    localDenominator: denominator,
    baseUnit,
    taxUnit,
    fullCreditSalesLimit: salesLimit,
    fullCreditRatio: ratio,
    deemedRates: new Map(deemed.map(([kind, percent]) => [kind, percent ?? 0])),
    mainClassShare: share,
  };
}

/** The amount with no tax in an amount with tax, at a rate. */
function net(amount: number, rate: Rate): number {
  return Math.floor((amount * 10_000) / (10_000 + rate.whole));
}

/** The national tax in an amount with tax, at a rate. */
function taxIn(amount: number, rate: Rate): number {
  return Math.floor((amount * rate.national) / (10_000 + rate.whole));
}

function box(
  id: string,
  nameJa: string,
  amount: number | null,
  formula = "",
  inputs: BooksReturnBox["inputs"] = [],
  more: Partial<Pick<BooksReturnBox, "text" | "ruleKey">> = {},
): BooksReturnBox {
  return {
    box: id,
    nameJa,
    amount,
    text: null,
    formula,
    inputs: [...inputs],
    ruleKey: null,
    ...more,
  };
}

/** A row of a sheet with the columns A, B and C: each rate and their sum. */
type Row = Readonly<{ A: number; B: number; C: number }>;

function row(each: (rate: Rate) => number, rates: readonly [Rate, Rate]): Row {
  const A = each(rates[0]);
  const B = each(rates[1]);
  return { A, B, C: A + B };
}

function rowBoxes(
  id: string,
  nameJa: string,
  amounts: Row,
  formula: string,
  inputs: (column: Column) => BooksReturnBox["inputs"] = () => [],
  ruleKey: string | null = null,
): BooksReturnBox[] {
  return [
    box(`${id}A`, nameJa, amounts.A, formula, inputs("A"), { ruleKey }),
    box(`${id}B`, nameJa, amounts.B, formula, inputs("B"), { ruleKey }),
    box(`${id}C`, nameJa, amounts.C, "A＋B"),
  ];
}

/** The boxes that the two methods share: the base, the tax and the returns. */
function salesRows(inputs: ConsumptionInputs, rules: Rules) {
  const of = (rate: Rate) =>
    rate.column === "A" ? inputs.reduced : inputs.standard;
  const consideration = row((rate) => net(of(rate).sales, rate), rules.rates);
  const base: Row = {
    A: down(consideration.A, rules.baseUnit),
    B: down(consideration.B, rules.baseUnit),
    C:
      down(consideration.A, rules.baseUnit) +
      down(consideration.B, rules.baseUnit),
  };
  const tax = row(
    (rate) =>
      Math.floor(
        ((rate.column === "A" ? base.A : base.B) * rate.national) / 10_000,
      ),
    rules.rates,
  );
  const returnsTax = row(
    (rate) => taxIn(of(rate).salesReturns, rate),
    rules.rates,
  );
  const badDebtTax = row((rate) => taxIn(of(rate).badDebts, rate), rules.rates);
  /** The sales with no tax less the returns with no tax. */
  const netSales = row(
    (rate) => net(of(rate).sales, rate) - net(of(rate).salesReturns, rate),
    rules.rates,
  );
  return { of, consideration, base, tax, returnsTax, badDebtTax, netSales };
}

/** The end of the sheet 付表1-3 or 付表4-3: the tax to pay and the local tax. */
function resultBoxes(
  rules: Rules,
  tax: number,
  adjustment: number,
  credit: number,
) {
  const difference = tax + adjustment - credit;
  const refund = difference < 0 ? -difference : 0;
  const due = difference > 0 ? down(difference, rules.taxUnit) : 0;
  const localRefund = Math.floor(
    (refund * rules.localNumerator) / rules.localDenominator,
  );
  const localDue = down(
    Math.floor((due * rules.localNumerator) / rules.localDenominator),
    rules.taxUnit,
  );
  const local = `×${rules.localNumerator}/${rules.localDenominator}`;
  return {
    refund,
    due,
    localRefund,
    localDue,
    boxes: [
      box(`${circled(8)}C`, "控除不足還付税額", refund, "⑦－②－③"),
      box(`${circled(9)}C`, "差引税額", due, "②＋③－⑦（百円未満切捨て）", [], {
        ruleKey: "national_tax.amount_rounding_unit",
      }),
      box(
        `${circled(10)}C`,
        "地方消費税の課税標準となる消費税額・控除不足還付税額",
        refund,
        "⑧",
      ),
      box(
        `${circled(11)}C`,
        "地方消費税の課税標準となる消費税額・差引税額",
        due,
        "⑨",
      ),
      box(`${circled(12)}C`, "譲渡割額・還付額", localRefund, `⑩${local}`, [], {
        ruleKey: "consumption.rate.local.numerator",
      }),
      box(
        `${circled(13)}C`,
        "譲渡割額・納税額",
        localDue,
        `⑪${local}（百円未満切捨て）`,
        [],
        { ruleKey: "consumption.rate.local.numerator" },
      ),
    ],
  };
}

/** 第二表 and 第一表 from the columns of 付表1-3 or 付表4-3. */
function returnSheets(
  inputs: ConsumptionInputs,
  sheet: Readonly<{
    simplified: boolean;
    consideration: Row;
    base: Row;
    tax: Row;
    adjustment: number;
    credit: number;
    returnsTax: Row;
    badDebtTax: number;
    creditSubtotal: number;
    refund: number;
    due: number;
    localRefund: number;
    localDue: number;
    /** The two boxes ⑮ and ⑯ of 第一表. */
    reference: readonly [BooksReturnBox, BooksReturnBox];
  }>,
): Readonly<{ forms: BooksReturnForm[]; totals: BooksReturnView["totals"] }> {
  const schedule = sheet.simplified ? "付表4-3" : "付表1-3";
  const from = (name: string) => `${schedule} ${name}`;
  const second: BooksReturnForm = {
    code: "consumption_2",
    numberJa: "第二表",
    nameJa: "課税標準額等の内訳書",
    boxes: [
      box(circled(1), "課税標準額", sheet.base.C, from("①C")),
      box(
        circled(5),
        "課税資産の譲渡等の対価の額・6.24％適用分",
        sheet.consideration.A,
        from("①-1A"),
      ),
      box(
        circled(6),
        "課税資産の譲渡等の対価の額・7.8％適用分",
        sheet.consideration.B,
        from("①-1B"),
      ),
      box(
        circled(7),
        "課税資産の譲渡等の対価の額の合計額",
        sheet.consideration.C,
        from("①-1C"),
      ),
      box(circled(11), "消費税額", sheet.tax.C, from("②C")),
      box(circled(15), "⑪の内訳・6.24％適用分", sheet.tax.A, from("②A")),
      box(circled(16), "⑪の内訳・7.8％適用分", sheet.tax.B, from("②B")),
      box(circled(17), "返還等対価に係る税額", sheet.returnsTax.C, from("⑤C")),
      box(
        circled(18),
        "売上げの返還等対価に係る税額",
        sheet.returnsTax.C,
        from(sheet.simplified ? "⑤C" : "⑤-1C"),
      ),
      box(
        circled(20),
        "地方消費税の課税標準となる消費税額",
        sheet.due > 0 ? sheet.due : -sheet.refund,
        from("⑪（プラスの場合）又は⑩（マイナスの場合）"),
      ),
      box(
        circled(23),
        "地方消費税の課税標準となる消費税額・6.24％及び7.8％適用分",
        sheet.due > 0 ? sheet.due : -sheet.refund,
        from("⑪（プラスの場合）又は⑩（マイナスの場合）"),
      ),
    ],
  };
  const pay = Math.max(0, sheet.due - inputs.interimNational);
  const interimRefund = Math.max(0, inputs.interimNational - sheet.due);
  const localPay = Math.max(0, sheet.localDue - inputs.interimLocal);
  const localInterimRefund = Math.max(0, inputs.interimLocal - sheet.localDue);
  const total =
    pay +
    localPay -
    (sheet.refund + interimRefund + sheet.localRefund + localInterimRefund);
  const first: BooksReturnForm = {
    code: "consumption_1",
    numberJa: "第一表",
    nameJa: sheet.simplified
      ? "消費税及び地方消費税の申告書（簡易課税用）"
      : "消費税及び地方消費税の申告書（一般用）",
    boxes: [
      box(circled(1), "課税標準額", sheet.base.C, "第二表 ①"),
      box(circled(2), "消費税額", sheet.tax.C, "第二表 ⑪"),
      box(
        circled(3),
        sheet.simplified ? "貸倒回収に係る消費税額" : "控除過大調整税額",
        sheet.adjustment,
        from("③C"),
      ),
      box(circled(4), "控除対象仕入税額", sheet.credit, from("④C")),
      box(circled(5), "返還等対価に係る税額", sheet.returnsTax.C, "第二表 ⑰"),
      box(circled(6), "貸倒れに係る税額", sheet.badDebtTax, from("⑥C")),
      box(circled(7), "控除税額小計", sheet.creditSubtotal, "④＋⑤＋⑥"),
      box(circled(8), "控除不足還付税額", sheet.refund, "⑦－②－③"),
      box(circled(9), "差引税額", sheet.due, "②＋③－⑦"),
      box(
        circled(10),
        "中間納付税額",
        inputs.interimNational,
        "中間申告した税額",
      ),
      box(circled(11), "納付税額", pay, "⑨－⑩"),
      box(circled(12), "中間納付還付税額", interimRefund, "⑩－⑨"),
      ...sheet.reference,
      box(
        circled(17),
        "地方消費税の課税標準となる消費税額・控除不足還付税額",
        sheet.refund,
        from("⑩"),
      ),
      box(
        circled(18),
        "地方消費税の課税標準となる消費税額・差引税額",
        sheet.due,
        from("⑪"),
      ),
      box(circled(19), "譲渡割額・還付額", sheet.localRefund, from("⑫")),
      box(circled(20), "譲渡割額・納税額", sheet.localDue, from("⑬")),
      box(
        circled(21),
        "中間納付譲渡割額",
        inputs.interimLocal,
        "中間申告した譲渡割額",
      ),
      box(circled(22), "納付譲渡割額", localPay, "⑳－㉑"),
      box(circled(23), "中間納付還付譲渡割額", localInterimRefund, "㉑－⑳"),
      box(
        circled(26),
        "消費税及び地方消費税の合計（納付又は還付）税額",
        total,
        "（⑪＋㉒）－（⑧＋⑫＋⑲＋㉓）",
      ),
    ],
  };
  return {
    forms: [first, second],
    totals: [
      {
        code: "consumption_national",
        nameJa: "消費税",
        nameEn: "Consumption tax (national)",
        amount: pay - sheet.refund - interimRefund,
      },
      {
        code: "consumption_local",
        nameJa: "地方消費税",
        nameEn: "Local consumption tax",
        amount: localPay - sheet.localRefund - localInterimRefund,
      },
      {
        code: "consumption_total",
        nameJa: "消費税及び地方消費税の合計",
        nameEn: "Consumption tax, total",
        amount: total,
      },
    ],
  };
}

function stopped(
  inputs: ConsumptionInputs,
  state: "not_needed" | "out_of_scope",
  reason: NonNullable<BooksReturnView["reason"]>,
): BooksReturnView {
  return {
    year: inputs.year,
    kind: "consumption_tax",
    state,
    reason,
    forms: [],
    totals: [],
    dueDate: null,
  };
}

/**
 * The credit with the tax of the returns and of the bad debts, the tax that
 * is left, and the columns that 第二表 and 第一表 take from the sheet.
 */
function settle(
  rules: Rules,
  sales: ReturnType<typeof salesRows>,
  credit: Row,
) {
  const subtotal: Row = {
    A: credit.A + sales.returnsTax.A + sales.badDebtTax.A,
    B: credit.B + sales.returnsTax.B + sales.badDebtTax.B,
    C: credit.C + sales.returnsTax.C + sales.badDebtTax.C,
  };
  const result = resultBoxes(rules, sales.tax.C, 0, subtotal.C);
  return {
    subtotal,
    result,
    sheet: {
      consideration: sales.consideration,
      base: sales.base,
      tax: sales.tax,
      adjustment: 0,
      credit: credit.C,
      returnsTax: sales.returnsTax,
      badDebtTax: sales.badDebtTax.C,
      creditSubtotal: subtotal.C,
      refund: result.refund,
      due: result.due,
      localRefund: result.localRefund,
      localDue: result.localDue,
    },
  };
}

function generalReturn(
  inputs: ConsumptionInputs,
  rules: Rules,
): BooksReturnView {
  const sales = salesRows(inputs, rules);
  const { of } = sales;
  const taxableSales = sales.netSales.C + inputs.exportSales;
  const allSales = taxableSales + inputs.nonTaxableSales;
  // The ratio and the yearly sales decide whether the whole input tax counts.
  if (allSales <= 0 || taxableSales * 100 < rules.fullCreditRatio * allSales)
    return stopped(inputs, "out_of_scope", "taxable_sales_ratio_under_limit");
  if (
    Math.floor((taxableSales * 12) / inputs.months) > rules.fullCreditSalesLimit
  )
    return stopped(inputs, "out_of_scope", "taxable_sales_over_limit");
  const paid = row(
    (rate) => of(rate).purchases - of(rate).purchaseReturns,
    rules.rates,
  );
  const inputTax = row(
    (rate) =>
      taxIn(of(rate).purchases, rate) - taxIn(of(rate).purchaseReturns, rate),
    rules.rates,
  );
  const transitionPaid = row(
    (rate) =>
      of(rate).transitional.reduce(
        (sum, each) => sum + each.purchases - each.returns,
        0,
      ),
    rules.rates,
  );
  const transitionTax = row(
    (rate) =>
      of(rate).transitional.reduce(
        (sum, each) =>
          sum +
          Math.floor(
            ((taxIn(each.purchases, rate) - taxIn(each.returns, rate)) *
              each.creditPercent) /
              100,
          ),
        0,
      ),
    rules.rates,
  );
  const credit: Row = {
    A: inputTax.A + transitionTax.A,
    B: inputTax.B + transitionTax.B,
    C: inputTax.C + transitionTax.C,
  };
  const { subtotal, result, sheet } = settle(rules, sales, credit);
  const withTax = (column: Column) => [
    {
      label: "課税売上高（税込み）",
      amount: column === "A" ? inputs.reduced.sales : inputs.standard.sales,
    },
  ];
  const zero: Row = { A: 0, B: 0, C: 0 };
  const scheduleOne: BooksReturnForm = {
    code: "consumption_schedule_1_3",
    numberJa: "付表1-3",
    nameJa: "税率別消費税額計算表 兼 地方消費税の課税標準となる消費税額計算表",
    boxes: [
      ...rowBoxes(
        "①-1",
        "課税資産の譲渡等の対価の額",
        sales.consideration,
        "課税売上高（税込み）×100/108 又は 100/110",
        withTax,
      ),
      ...rowBoxes(
        "①",
        "課税標準額",
        sales.base,
        "①-1（千円未満切捨て）",
        () => [],
        "national_tax.base_rounding_unit",
      ),
      ...rowBoxes(
        "②",
        "消費税額",
        sales.tax,
        "①×6.24％ 又は 7.8％",
        () => [],
        "consumption.rate.standard.national",
      ),
      ...rowBoxes("③", "控除過大調整税額", zero, "付表2-3 ㉗＋㉘"),
      ...rowBoxes("④", "控除対象仕入税額", credit, "付表2-3 ㉖"),
      ...rowBoxes("⑤", "返還等対価に係る税額", sales.returnsTax, "⑤-1"),
      ...rowBoxes(
        "⑤-1",
        "売上げの返還等対価に係る税額",
        sales.returnsTax,
        "売上対価の返還等の金額（税込み）×6.24/108 又は 7.8/110",
        (column) => [
          {
            label: "売上対価の返還等の金額（税込み）",
            amount:
              column === "A"
                ? inputs.reduced.salesReturns
                : inputs.standard.salesReturns,
          },
        ],
      ),
      ...rowBoxes(
        "⑥",
        "貸倒れに係る税額",
        sales.badDebtTax,
        "貸倒処理した金額（税込み）×6.24/108 又は 7.8/110",
      ),
      ...rowBoxes("⑦", "控除税額小計", subtotal, "④＋⑤＋⑥"),
      ...result.boxes,
    ],
  };
  const ratioPercent = Math.floor((taxableSales * 100) / allSales);
  const scheduleTwo: BooksReturnForm = {
    code: "consumption_schedule_2_3",
    numberJa: "付表2-3",
    nameJa: "課税売上割合・控除対象仕入税額等の計算表",
    boxes: [
      ...rowBoxes(
        "①",
        "課税売上額（税抜き）",
        sales.netSales,
        "課税売上高×100/108 又は 100/110 － 返還等×100/108 又は 100/110",
        withTax,
      ),
      box(`${circled(2)}C`, "免税売上額", inputs.exportSales, "免税売上高"),
      box(
        `${circled(3)}C`,
        "非課税資産の輸出等の金額、海外支店等へ移送した資産の価額",
        0,
      ),
      box(
        `${circled(4)}C`,
        "課税資産の譲渡等の対価の額",
        taxableSales,
        "①＋②＋③",
      ),
      box(`${circled(5)}C`, "課税資産の譲渡等の対価の額", taxableSales, "④"),
      box(
        `${circled(6)}C`,
        "非課税売上額",
        inputs.nonTaxableSales,
        "非課税売上高",
      ),
      box(`${circled(7)}C`, "資産の譲渡等の対価の額", allSales, "⑤＋⑥"),
      box(`${circled(8)}C`, "課税売上割合", null, "④／⑦（端数切捨て）", [], {
        text: `${ratioPercent}%`,
        ruleKey: "consumption.credit.full_credit_ratio_percent",
      }),
      ...rowBoxes(
        "⑨",
        "課税仕入れに係る支払対価の額（税込み）",
        paid,
        "課税仕入れの金額－仕入対価の返還等の金額",
        (column) => [
          {
            label: "課税仕入れの金額（税込み）",
            amount:
              column === "A"
                ? inputs.reduced.purchases
                : inputs.standard.purchases,
          },
          {
            label: "仕入対価の返還等の金額（税込み）",
            amount:
              column === "A"
                ? inputs.reduced.purchaseReturns
                : inputs.standard.purchaseReturns,
          },
        ],
      ),
      ...rowBoxes(
        "⑩",
        "課税仕入れに係る消費税額",
        inputTax,
        "課税仕入れ×6.24/108 又は 7.8/110 － 返還等×6.24/108 又は 7.8/110",
      ),
      ...rowBoxes(
        "⑪",
        "適格請求書発行事業者以外の者から行った課税仕入れに係る経過措置の適用を受ける課税仕入れに係る支払対価の額（税込み）",
        transitionPaid,
        "経過措置の適用を受ける課税仕入れ－その返還等",
      ),
      ...rowBoxes(
        "⑫",
        "適格請求書発行事業者以外の者から行った課税仕入れに係る経過措置により課税仕入れに係る消費税額とみなされる額",
        transitionTax,
        "（課税仕入れ×6.24/108 又は 7.8/110 － 返還等×同）×80/100、70/100 等",
        () => [],
        "consumption.invoice.transition.credit_percent",
      ),
      ...rowBoxes("⑰", "課税仕入れ等の税額の合計額", credit, "⑩＋⑫＋⑭＋⑮±⑯"),
      ...rowBoxes(
        "⑱",
        "課税売上高が５億円以下、かつ、課税売上割合が95％以上の場合",
        credit,
        "⑰",
        () => [],
        "consumption.credit.full_credit_sales_limit",
      ),
      ...rowBoxes("㉖", "差引・控除対象仕入税額", credit, "⑱"),
    ],
  };
  const sheets = returnSheets(inputs, {
    simplified: false,
    ...sheet,
    reference: [
      box(
        circled(15),
        "課税売上割合・課税資産の譲渡等の対価の額",
        taxableSales,
        "付表2-3 ④",
      ),
      box(
        circled(16),
        "課税売上割合・資産の譲渡等の対価の額",
        allSales,
        "付表2-3 ⑦",
      ),
    ],
  });
  return {
    year: inputs.year,
    kind: "consumption_tax",
    state: "ready",
    reason: null,
    forms: [...sheets.forms, scheduleOne, scheduleTwo],
    totals: sheets.totals,
    dueDate: inputs.dueDate,
  };
}

function simplifiedReturn(
  inputs: ConsumptionInputs,
  rules: Rules,
): BooksReturnView {
  const sales = salesRows(inputs, rules);
  const [rateA, rateB] = rules.rates;
  // 付表5-3 ④: the tax that the deemed purchase rate applies to.
  const basis: Row = {
    A: sales.tax.A - sales.returnsTax.A,
    B: sales.tax.B - sales.returnsTax.B,
    C: sales.tax.C - sales.returnsTax.C,
  };
  const classes = [1, 2, 3, 4, 5, 6].map((businessClass) => {
    const found = inputs.classes.find(
      (each) => each.businessClass === businessClass,
    );
    const reduced = found?.reduced ?? { sales: 0, returns: 0 };
    const standard = found?.standard ?? { sales: 0, returns: 0 };
    const A = net(reduced.sales, rateA) - net(reduced.returns, rateA);
    const B = net(standard.sales, rateB) - net(standard.returns, rateB);
    const taxA = taxIn(reduced.sales, rateA) - taxIn(reduced.returns, rateA);
    const taxB = taxIn(standard.sales, rateB) - taxIn(standard.returns, rateB);
    return {
      businessClass,
      percent: rules.deemedRates.get(businessClass) ?? 0,
      sales: { A, B, C: A + B },
      tax: { A: taxA, B: taxB, C: taxA + taxB },
    };
  });
  const used = classes.filter((each) => each.sales.C !== 0 || each.tax.C !== 0);
  const classSales: Row = {
    A: classes.reduce((sum, each) => sum + each.sales.A, 0),
    B: classes.reduce((sum, each) => sum + each.sales.B, 0),
    C: classes.reduce((sum, each) => sum + each.sales.C, 0),
  };
  const classTax: Row = {
    A: classes.reduce((sum, each) => sum + each.tax.A, 0),
    B: classes.reduce((sum, each) => sum + each.tax.B, 0),
    C: classes.reduce((sum, each) => sum + each.tax.C, 0),
  };
  /** The basis of a rate times a weighted sum of class taxes over their total. */
  const weighted = (
    column: Column,
    parts: readonly Readonly<{ tax: number; percent: number }>[],
  ): number => {
    const total = column === "A" ? classTax.A : classTax.B;
    if (total === 0) return 0;
    const numerator = parts.reduce(
      (sum, each) => sum + Math.floor((each.tax * each.percent) / 100),
      0,
    );
    return Math.floor(
      ((column === "A" ? basis.A : basis.B) * numerator) / total,
    );
  };
  const candidate = (
    id: number,
    nameJa: string,
    each: (column: Column) => number,
  ) => {
    const A = each("A");
    const B = each("B");
    return { id, nameJa, amounts: { A, B, C: A + B } };
  };
  const candidates = [];
  const single = used.length <= 1;
  if (single) {
    const percent = used[0]?.percent ?? 0;
    candidates.push(
      candidate(5, "１種類の事業の専業者の場合の控除対象仕入税額", (column) =>
        Math.floor(((column === "A" ? basis.A : basis.B) * percent) / 100),
      ),
    );
  } else {
    candidates.push(
      candidate(20, "原則計算を適用する場合", (column) =>
        weighted(
          column,
          classes.map((each) => ({
            tax: column === "A" ? each.tax.A : each.tax.B,
            percent: each.percent,
          })),
        ),
      ),
    );
    // One class with the main share: its rate for the whole basis.
    const main = used.find(
      (each) => each.sales.C * 100 >= rules.mainClassShare * classSales.C,
    );
    if (main !== undefined)
      candidates.push(
        candidate(21, "特例計算・１種類の事業で75％以上", (column) =>
          Math.floor(
            ((column === "A" ? basis.A : basis.B) * main.percent) / 100,
          ),
        ),
      );
    // Two classes with the main share: the rate of the first for its own
    // tax, and the rate of the second for the rest.
    let pair = 21;
    for (let first = 1; first <= 6; first += 1)
      for (let second = first + 1; second <= 6; second += 1) {
        pair += 1;
        const x = classes[first - 1]!;
        const y = classes[second - 1]!;
        if (
          x.sales.C === 0 ||
          y.sales.C === 0 ||
          (x.sales.C + y.sales.C) * 100 < rules.mainClassShare * classSales.C
        )
          continue;
        candidates.push(
          candidate(
            pair,
            `特例計算・２種類の事業で75％以上（第${first}種事業及び第${second}種事業）`,
            (column) => {
              const own = column === "A" ? x.tax.A : x.tax.B;
              const total = column === "A" ? classTax.A : classTax.B;
              return weighted(column, [
                { tax: own, percent: x.percent },
                { tax: total - own, percent: y.percent },
              ]);
            },
          ),
        );
      }
  }
  // The largest credit is the lowest tax; the first one wins a tie.
  const chosen = candidates.reduce((best, each) =>
    each.amounts.C > best.amounts.C ? each : best,
  );
  const credit = chosen.amounts;
  const { subtotal, result, sheet } = settle(rules, sales, credit);
  const zero: Row = { A: 0, B: 0, C: 0 };
  const scheduleFour: BooksReturnForm = {
    code: "consumption_schedule_4_3",
    numberJa: "付表4-3",
    nameJa:
      "税率別消費税額計算表 兼 地方消費税の課税標準となる消費税額計算表（簡易課税用）",
    boxes: [
      ...rowBoxes(
        "①-1",
        "課税資産の譲渡等の対価の額",
        sales.consideration,
        "課税売上高（税込み）×100/108 又は 100/110",
      ),
      ...rowBoxes(
        "①",
        "課税標準額",
        sales.base,
        "①-1（千円未満切捨て）",
        () => [],
        "national_tax.base_rounding_unit",
      ),
      ...rowBoxes(
        "②",
        "消費税額",
        sales.tax,
        "①×6.24％ 又は 7.8％",
        () => [],
        "consumption.rate.standard.national",
      ),
      ...rowBoxes("③", "貸倒回収に係る消費税額", zero, ""),
      ...rowBoxes(
        "④",
        "控除対象仕入税額",
        credit,
        single ? "付表5-3 ⑤" : "付表5-3 ㊲",
      ),
      ...rowBoxes(
        "⑤",
        "返還等対価に係る税額",
        sales.returnsTax,
        "売上対価の返還等の金額（税込み）×6.24/108 又は 7.8/110",
      ),
      ...rowBoxes(
        "⑥",
        "貸倒れに係る税額",
        sales.badDebtTax,
        "貸倒処理した金額（税込み）×6.24/108 又は 7.8/110",
      ),
      ...rowBoxes("⑦", "控除税額小計", subtotal, "④＋⑤＋⑥"),
      ...result.boxes,
    ],
  };
  const scheduleFive: BooksReturnForm = {
    code: "consumption_schedule_5_3",
    numberJa: "付表5-3",
    nameJa: "控除対象仕入税額等の計算表（簡易課税用）",
    boxes: [
      ...rowBoxes("①", "課税標準額に対する消費税額", sales.tax, "付表4-3 ②"),
      ...rowBoxes("②", "貸倒回収に係る消費税額", zero, "付表4-3 ③"),
      ...rowBoxes(
        "③",
        "売上対価の返還等に係る消費税額",
        sales.returnsTax,
        "付表4-3 ⑤",
      ),
      ...rowBoxes(
        "④",
        "控除対象仕入税額の計算の基礎となる消費税額",
        basis,
        "①＋②－③",
      ),
      ...(single
        ? []
        : [
            ...rowBoxes(
              circled(6),
              "事業区分別の課税売上高（税抜き）の合計額",
              classSales,
              "⑦～⑫の合計",
            ),
            ...classes.flatMap((each) =>
              rowBoxes(
                circled(6 + each.businessClass),
                `第${each.businessClass}種事業の課税売上高（税抜き）`,
                each.sales,
                "課税売上高×100/108 又は 100/110 － 返還等×同",
              ),
            ),
            ...rowBoxes(
              circled(13),
              "事業区分別の課税売上高に係る消費税額の合計額",
              classTax,
              "⑭～⑲の合計",
            ),
            ...classes.flatMap((each) =>
              rowBoxes(
                circled(13 + each.businessClass),
                `第${each.businessClass}種事業の課税売上高に係る消費税額`,
                each.tax,
                "課税売上高×6.24/108 又は 7.8/110 － 返還等×同",
                () => [],
                `consumption.simplified.deemed_purchase_rate.class_${each.businessClass}`,
              ),
            ),
          ]),
      ...candidates.flatMap((each) =>
        rowBoxes(
          circled(each.id),
          each.nameJa,
          each.amounts,
          each.id === 20
            ? "④×（⑭×90％＋⑮×80％＋⑯×70％＋⑰×60％＋⑱×50％＋⑲×40％）／⑬"
            : each.id <= 21
              ? "④×みなし仕入率"
              : "④×（一方の税額×みなし仕入率＋（⑬－一方の税額）×みなし仕入率）／⑬",
          () => [],
          "consumption.simplified.main_class_share",
        ),
      ),
      ...(single
        ? []
        : rowBoxes(
            circled(37),
            "選択した控除対象仕入税額",
            credit,
            `${circled(chosen.id)}（最も大きい金額）`,
          )),
    ],
  };
  const taxableSales = sales.netSales.C + inputs.exportSales;
  const sheets = returnSheets(inputs, {
    simplified: true,
    ...sheet,
    reference: [
      box(
        circled(15),
        "この課税期間の課税売上高",
        taxableSales,
        "課税売上高（税抜き）－返還等（税抜き）＋免税売上高",
      ),
      box(
        circled(16),
        "基準期間の課税売上高",
        null,
        "前々事業年度の課税売上高",
      ),
    ],
  });
  return {
    year: inputs.year,
    kind: "consumption_tax",
    state: "ready",
    reason: null,
    forms: [...sheets.forms, scheduleFour, scheduleFive],
    totals: sheets.totals,
    dueDate: inputs.dueDate,
  };
}

/**
 * The consumption tax return of a tax period from the totals of the books.
 * An exempt shop has no return. A period that the rule table does not cover
 * has none either: the rates of another period are not used.
 */
export function consumptionReturn(inputs: ConsumptionInputs): BooksReturnView {
  if (inputs.method === "exempt")
    return stopped(inputs, "not_needed", "exempt");
  const rules = rulesOn(`${inputs.firstMonth}-01`);
  if (rules === undefined)
    return stopped(inputs, "out_of_scope", "rules_missing");
  return inputs.method === "simplified"
    ? simplifiedReturn(inputs, rules)
    : generalReturn(inputs, rules);
}

/**
 * The due date of the return of a period that ends with `lastMonth`: the
 * count of months of the rule table for a company, the day of the next year
 * for a sole proprietor.
 */
export function consumptionReturnDue(
  lastMonth: string,
  form: "company" | "sole_proprietor" = "company",
): string | null {
  const end = ledgerLastDay(lastMonth);
  const [year, month] = lastMonth.split("-").map(Number) as [number, number];
  if (form === "sole_proprietor") {
    const day = taxRuleOn(
      JP_TAX_RULES_2026,
      "consumption.return.sole_due_day",
      end,
    )?.value;
    return day === undefined ? null : dayOfNextYear(lastMonth, day);
  }
  const months = taxRuleOn(
    JP_TAX_RULES_2026,
    "consumption.return.due_months",
    end,
  )?.value;
  if (months === undefined) return null;
  const due = new Date(Date.UTC(year, month - 1 + months + 1, 0));
  return due.toISOString().slice(0, 10);
}
