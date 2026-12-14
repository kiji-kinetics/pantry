// The consumption tax return of Japan (Plan 113 phase 4): the calculation of
// 付表1-3 and 付表2-3 (the general method), 付表4-3 and 付表5-3 (the
// simplified method), 第二表 and 第一表, from the totals of the books. It
// follows the guides of the tax agency, 「法人用 消費税及び地方消費税の申告書
// （一般用）の書き方」 and 「（簡易課税用）の書き方」 of November 2026, read on
// 13 December 2026: each box takes its number and its formula from there,
// and a yen fraction is dropped at each step. Each rate, each limit and each
// rounding unit is a row of the rule table.
//
// The special rule of a small invoice issuer (2割特例 and 3割特例, 平成28年
// 改正法 附則第51条の2 and 第51条の3) is 付表6 with 第二表 and 第一表, from
// the questions and answers of the tax office (問114 to 問115-2) and the
// guide 「2割特例用 確定申告の手引き」, read on 14 December 2026. The shop
// chooses it on the return, so Pantry calculates it beside the method of
// the books and takes the lower tax when the person confirms the condition.
//
// The tax of the sales is calculated from the totals with tax (割戻し計算).
// The sum of the tax of each invoice (積上げ計算, 消費税法 第45条第5項) is
// not built.
//
// When the taxable sales are under 95% of all sales, or over ¥500,000,000 a
// year, only a part of the input tax counts (消費税法 第30条第2項). A period
// with no sales at all is such a period: its ratio is 0% (the questions and
// answers of the tax agency, 消費税 17/16, read on 14 December 2026), and a
// purchase for the taxable sales counts whole even when no sale came in that
// period (消費税法基本通達 11-2-10). Each purchase then has a use (11-2-18):
// for the taxable sales only, for both kinds of sales, or for the
// non-taxable sales only. The use of a purchase is the use of its account
// (`defaultPurchaseUse`, or the facts of the year). Pantry calculates both
// methods of 付表2-3, 個別対応方式 (㉑) and 一括比例配分方式 (㉒), and
// takes the larger credit; 一括比例配分方式 binds the shop for two years
// (第30条第5項), so a tie keeps 個別対応方式. The adjustments of a fixed
// asset in a later year (㉓ to ㉕, 第33条 to 第35条) are not built.
import {
  ledgerLastDay,
  type LedgerAccount,
  type LedgerBooksForm,
} from "@kiji-kinetics/ledger-contracts";

import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  circled,
  dayOfNextYear,
  roundDown as down,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
  type BooksPurchaseUse,
  type BooksPurchaseUseRow,
  type BooksReturnWay,
  type BooksYearFacts,
} from "./tax-return.ts";

/** A sum with tax and the returns that take away from it. */
type SalesTotals = Readonly<{ sales: number; returns: number }>;

/** Purchases at one rate in a tax period, each with tax. */
export type ConsumptionPurchasePart = Readonly<{
  /** Purchases with the whole credit: a qualified invoice, or the small-amount rule. */
  purchases: number;
  purchaseReturns: number;
  /** Purchases with no qualified invoice, by the part that the transition rule credits. */
  transitional: readonly Readonly<{
    creditPercent: number;
    purchases: number;
    returns: number;
  }>[];
}>;

/** The totals of one rate in a tax period, each with tax. */
export type ConsumptionRateTotals = ConsumptionPurchasePart &
  Readonly<{
    sales: number;
    salesReturns: number;
    badDebts: number;
    /** Bad debts of an earlier period that came back in this one; none when absent. */
    badDebtRecoveries?: number;
    /**
     * The parts of the purchases above for both kinds of sales and for the
     * non-taxable sales only; the rest is for the taxable sales only. None
     * when absent.
     */
    common?: ConsumptionPurchasePart;
    nonTaxable?: ConsumptionPurchasePart;
  }>;

const NO_PURCHASES: ConsumptionPurchasePart = {
  purchases: 0,
  purchaseReturns: 0,
  transitional: [],
};

/**
 * The accounts of the `jp` chart whose purchases are for the taxable sales
 * only (消費税法基本通達 11-2-10): the goods and materials that the shop
 * makes and sells, their packing, advertising and fees, the consumables,
 * repairs, power and rent of the shop.
 */
const TAXABLE_USE_ACCOUNTS: ReadonlySet<string> = new Set([
  "purchases",
  "packing",
  "advertising",
  "fees",
  "supplies",
  "repairs",
  "utilities",
  "rent",
]);

/**
 * The use that Pantry gives the purchases of an account: an account above,
 * and each asset that the shop makes or sells with (an oven, the fit-out),
 * is for the taxable sales only; the other costs of running the business
 * are for both kinds of sales. A person changes the use of an account in
 * the facts of the year.
 */
export function defaultPurchaseUse(
  accountCode: string,
  kind: LedgerAccount["kind"],
): BooksPurchaseUse {
  return kind === "asset" || TAXABLE_USE_ACCOUNTS.has(accountCode)
    ? "taxable"
    : "common";
}

/** The answer of the facts of the year to the question of the special rule. */
type SmallIssuerAnswer = BooksYearFacts["consumption"]["smallIssuer"];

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
  /** The form of the books: the 3割 rule is for a sole proprietor. A company when absent. */
  form?: LedgerBooksForm;
  /** The facts of the year about the special rule and the base period; not answered when absent. */
  smallIssuer?: SmallIssuerAnswer;
  baseSales?: number | null;
  /** The purchases of each account and their use, which the return shows when it splits the input tax. */
  purchaseUses?: readonly BooksPurchaseUseRow[];
  /**
   * The law keeps 一括比例配分方式 in this period: an earlier period of the
   * books that started less than two years before it took that method
   * (消費税法 第30条第5項). False when absent.
   */
  lumpSumLocked?: boolean;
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

function pair(A: number, B: number): Row {
  return { A, B, C: A + B };
}

function row(each: (rate: Rate) => number, rates: readonly [Rate, Rate]): Row {
  return pair(each(rates[0]), each(rates[1]));
}

/** The A and B of a row from the A and B of other rows; C is their sum. */
function columns(each: (column: Column) => number): Row {
  return pair(each("A"), each("B"));
}

const ZERO: Row = { A: 0, B: 0, C: 0 };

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
  /** The tax of the bad debts that came back: it is added (消費税法 第39条第3項). */
  const recoveryTax = row(
    (rate) => taxIn(of(rate).badDebtRecoveries ?? 0, rate),
    rules.rates,
  );
  /** The sales with no tax less the returns with no tax. */
  const netSales = row(
    (rate) => net(of(rate).sales, rate) - net(of(rate).salesReturns, rate),
    rules.rates,
  );
  /** The amounts with tax that a box of a column comes from. */
  const withTax =
    (label: string, amount: (totals: ConsumptionRateTotals) => number) =>
    (column: Column) => [
      {
        label,
        amount: amount(column === "A" ? inputs.reduced : inputs.standard),
      },
    ];
  return {
    of,
    consideration,
    base,
    tax,
    returnsTax,
    badDebtTax,
    recoveryTax,
    netSales,
    withTax,
  };
}

/** The formula of the tax that an amount with tax holds, at each rate. */
const TAX_IN = "×6.24/108 又は 7.8/110";

/** The boxes of the bad debts that came back, on 付表2-3 ㉘, 付表4-3 ③ and 付表6 ④. */
function recoveryBoxes(
  id: string,
  sales: ReturnType<typeof salesRows>,
): BooksReturnBox[] {
  return rowBoxes(
    id,
    "貸倒回収に係る消費税額",
    sales.recoveryTax,
    `回収した貸倒れの金額（税込み）${TAX_IN}`,
    sales.withTax(
      "回収した貸倒れの金額（税込み）",
      (totals) => totals.badDebtRecoveries ?? 0,
    ),
  );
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

/**
 * The schedule that 第二表 and 第一表 take their boxes from: 付表1-3 of the
 * general method, 付表4-3 of the simplified method, or 付表6 of the special
 * rule of a small invoice issuer.
 */
type SheetKind = "standard" | "simplified" | "small_issuer";

/** Where each box of 第二表 and 第一表 comes from, in the words of the forms. */
function sheetSources(kind: SheetKind) {
  if (kind === "small_issuer") {
    const from = (name: string) => `付表6 ${name}`;
    return {
      consideration: (column: Column | "C") => from(`①${column}`),
      base: from("②C"),
      tax: (column: Column | "C") => from(`③${column}`),
      returns: from("⑤C"),
      salesReturns: from("⑤C"),
      localBase: "第一表 ⑨（プラスの場合）又は⑧（マイナスの場合）",
      adjustment: from("④C"),
      credit: from("⑦C"),
      badDebt: from("⑧C"),
      refundBase: "⑧",
      dueBase: "⑨",
      localRefund: "⑰×22/78",
      localDue: "⑱×22/78（百円未満切捨て）",
    };
  }
  const from = (name: string) =>
    `${kind === "simplified" ? "付表4-3" : "付表1-3"} ${name}`;
  return {
    consideration: (column: Column | "C") => from(`①-1${column}`),
    base: from("①C"),
    tax: (column: Column | "C") => from(`②${column}`),
    returns: from("⑤C"),
    salesReturns: from(kind === "simplified" ? "⑤C" : "⑤-1C"),
    localBase: from("⑪（プラスの場合）又は⑩（マイナスの場合）"),
    adjustment: from("③C"),
    credit: from("④C"),
    badDebt: from("⑥C"),
    refundBase: from("⑩"),
    dueBase: from("⑪"),
    localRefund: from("⑫"),
    localDue: from("⑬"),
  };
}

/** 第二表 and 第一表 from the columns of 付表1-3, 付表4-3 or 付表6. */
function returnSheets(
  inputs: ConsumptionInputs,
  sheet: Readonly<{
    kind: SheetKind;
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
    /** The boxes ⑮ and ⑯ of 第一表, when the return fills them. */
    reference: readonly BooksReturnBox[];
    /** The boxes of 参考事項 of 第一表 that the return fills. */
    notes: readonly BooksReturnBox[];
  }>,
): Readonly<{ forms: BooksReturnForm[]; totals: BooksReturnView["totals"] }> {
  const source = sheetSources(sheet.kind);
  // The shop files 第一表 of the method of its books, also with 付表6.
  const simplified = inputs.method === "simplified";
  const second: BooksReturnForm = {
    code: "consumption_2",
    numberJa: "第二表",
    nameJa: "課税標準額等の内訳書",
    boxes: [
      box(circled(1), "課税標準額", sheet.base.C, source.base),
      box(
        circled(5),
        "課税資産の譲渡等の対価の額・6.24％適用分",
        sheet.consideration.A,
        source.consideration("A"),
      ),
      box(
        circled(6),
        "課税資産の譲渡等の対価の額・7.8％適用分",
        sheet.consideration.B,
        source.consideration("B"),
      ),
      box(
        circled(7),
        "課税資産の譲渡等の対価の額の合計額",
        sheet.consideration.C,
        source.consideration("C"),
      ),
      box(circled(11), "消費税額", sheet.tax.C, source.tax("C")),
      box(circled(15), "⑪の内訳・6.24％適用分", sheet.tax.A, source.tax("A")),
      box(circled(16), "⑪の内訳・7.8％適用分", sheet.tax.B, source.tax("B")),
      box(
        circled(17),
        "返還等対価に係る税額",
        sheet.returnsTax.C,
        source.returns,
      ),
      box(
        circled(18),
        "売上げの返還等対価に係る税額",
        sheet.returnsTax.C,
        source.salesReturns,
      ),
      box(
        circled(20),
        "地方消費税の課税標準となる消費税額",
        sheet.due > 0 ? sheet.due : -sheet.refund,
        source.localBase,
      ),
      box(
        circled(23),
        "地方消費税の課税標準となる消費税額・6.24％及び7.8％適用分",
        sheet.due > 0 ? sheet.due : -sheet.refund,
        source.localBase,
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
    nameJa: simplified
      ? "消費税及び地方消費税の申告書（簡易課税用）"
      : "消費税及び地方消費税の申告書（一般用）",
    boxes: [
      box(circled(1), "課税標準額", sheet.base.C, "第二表 ①"),
      box(circled(2), "消費税額", sheet.tax.C, "第二表 ⑪"),
      box(
        circled(3),
        simplified ? "貸倒回収に係る消費税額" : "控除過大調整税額",
        sheet.adjustment,
        source.adjustment,
      ),
      box(circled(4), "控除対象仕入税額", sheet.credit, source.credit),
      box(circled(5), "返還等対価に係る税額", sheet.returnsTax.C, "第二表 ⑰"),
      box(circled(6), "貸倒れに係る税額", sheet.badDebtTax, source.badDebt),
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
        source.refundBase,
      ),
      box(
        circled(18),
        "地方消費税の課税標準となる消費税額・差引税額",
        sheet.due,
        source.dueBase,
      ),
      box(
        circled(19),
        "譲渡割額・還付額",
        sheet.localRefund,
        source.localRefund,
      ),
      box(circled(20), "譲渡割額・納税額", sheet.localDue, source.localDue),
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
      ...sheet.notes,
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

/**
 * 基準期間の課税売上高 of 第一表, when the facts of the year hold it: ⑯ of
 * the simplified print in yen, and G27 of 参考事項 of the general print,
 * which prints thousands of yen, so the amount drops the yen under ¥1,000.
 */
function baseSalesBox(
  inputs: ConsumptionInputs,
  print: "standard" | "simplified",
): BooksReturnBox[] {
  const sales = inputs.baseSales ?? null;
  const formula = "基準期間（前々事業年度又は前々年）の課税売上高（税抜き）";
  if (print === "simplified")
    return [box(circled(16), "基準期間の課税売上高", sales, formula)];
  return sales === null
    ? []
    : [
        box(
          "G27",
          "基準期間の課税売上高",
          down(sales, 1000),
          `${formula}（千円未満切捨て）`,
        ),
      ];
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
 * `adjustment` is the tax that box ③ adds: the input tax that the returns
 * of purchases took below zero, and the tax of the bad debts that came back.
 */
function settle(
  rules: Rules,
  sales: ReturnType<typeof salesRows>,
  credit: Row,
  adjustment: Row,
) {
  const subtotal = columns(
    (column) =>
      credit[column] + sales.returnsTax[column] + sales.badDebtTax[column],
  );
  const result = resultBoxes(rules, sales.tax.C, adjustment.C, subtotal.C);
  return {
    subtotal,
    result,
    sheet: {
      consideration: sales.consideration,
      base: sales.base,
      tax: sales.tax,
      adjustment: adjustment.C,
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

/** The boxes of the tax of the sales returns, with the returns with tax. */
function returnsBoxes(
  id: string,
  nameJa: string,
  sales: ReturnType<typeof salesRows>,
): BooksReturnBox[] {
  const label = "売上対価の返還等の金額（税込み）";
  return rowBoxes(
    id,
    nameJa,
    sales.returnsTax,
    `${label}${TAX_IN}`,
    sales.withTax(label, (each) => each.salesReturns),
  );
}

/** The boxes of the tax of the bad debts of the period. */
function badDebtBoxes(
  id: string,
  sales: ReturnType<typeof salesRows>,
): BooksReturnBox[] {
  const label = "貸倒処理した金額（税込み）";
  return rowBoxes(
    id,
    "貸倒れに係る税額",
    sales.badDebtTax,
    `${label}${TAX_IN}`,
    sales.withTax(label, (each) => each.badDebts),
  );
}

/** A return with its forms: 第一表 and 第二表 first, then the schedules. */
function ready(
  inputs: ConsumptionInputs,
  sheets: ReturnType<typeof returnSheets>,
  schedules: readonly BooksReturnForm[],
): BooksReturnView {
  return {
    year: inputs.year,
    kind: "consumption_tax",
    state: "ready",
    reason: null,
    forms: [...sheets.forms, ...schedules],
    totals: sheets.totals,
    dueDate: inputs.dueDate,
  };
}

/**
 * ⑩, ⑫ and ⑰ of a part of the purchases: the input tax of the purchases
 * with the whole credit, the part that the transition rule credits, and
 * their sum.
 */
function purchaseTax(
  part: (rate: Rate) => ConsumptionPurchasePart,
  rules: Rules,
) {
  const inputTax = row(
    (rate) =>
      taxIn(part(rate).purchases, rate) -
      taxIn(part(rate).purchaseReturns, rate),
    rules.rates,
  );
  const transitionTax = row(
    (rate) =>
      part(rate).transitional.reduce(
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
  return {
    inputTax,
    transitionTax,
    total: columns((column) => inputTax[column] + transitionTax[column]),
  };
}

/** How the input tax of a period counts: whole (⑱), or by one of the two methods of a part. */
type CreditMethod = "whole" | "individual" | "lump_sum";

function generalReturn(
  inputs: ConsumptionInputs,
  rules: Rules,
): BooksReturnView {
  const sales = salesRows(inputs, rules);
  const { of } = sales;
  const taxableSales = sales.netSales.C + inputs.exportSales;
  const allSales = taxableSales + inputs.nonTaxableSales;
  const paid = row(
    (rate) => of(rate).purchases - of(rate).purchaseReturns,
    rules.rates,
  );
  const { inputTax, transitionTax, total: inputTotal } = purchaseTax(of, rules);
  const transitionPaid = row(
    (rate) =>
      of(rate).transitional.reduce(
        (sum, each) => sum + each.purchases - each.returns,
        0,
      ),
    rules.rates,
  );
  // The whole input tax (⑰) counts when the taxable sales are 95% or more
  // of all sales and ¥500,000,000 a year or less (第30条第1項). A period
  // with no sales has the ratio 0% (17/16).
  const whole =
    allSales > 0 &&
    taxableSales * 100 >= rules.fullCreditRatio * allSales &&
    Math.floor((taxableSales * 12) / inputs.months) <=
      rules.fullCreditSalesLimit;
  // ⑲ and ⑳: the parts of ⑰ for the taxable sales only and for both kinds
  // of sales. The rest of ⑰ is for the non-taxable sales only.
  const commonTax = purchaseTax(
    (rate) => of(rate).common ?? NO_PURCHASES,
    rules,
  ).total;
  const nonTaxableTax = purchaseTax(
    (rate) => of(rate).nonTaxable ?? NO_PURCHASES,
    rules,
  ).total;
  const taxableTax = columns(
    (column) => inputTotal[column] - commonTax[column] - nonTaxableTax[column],
  );
  /** An amount × ④/⑦, the yen fraction dropped toward zero. */
  const share = (amount: number) =>
    allSales <= 0
      ? 0
      : Math.sign(amount) *
        Math.floor((Math.abs(amount) * taxableSales) / allSales);
  /** ㉑: 個別対応方式. ㉒: 一括比例配分方式. */
  const individual = columns(
    (column) => taxableTax[column] + share(commonTax[column]),
  );
  const lumpSum = columns((column) => share(inputTotal[column]));
  const locked = !whole && inputs.lumpSumLocked === true;
  const method: CreditMethod = whole
    ? "whole"
    : locked || lumpSum.C > individual.C
      ? "lump_sum"
      : "individual";
  const counted =
    method === "whole"
      ? inputTotal
      : method === "individual"
        ? individual
        : lumpSum;
  // The returns of purchases can take the input tax of a rate below zero
  // (消費税法 第32条第2項): that rate credits nothing (㉖), and the part below
  // zero is added to the tax (㉗, the guide of 付表2-3 ■14).
  const credit = columns((column) => Math.max(0, counted[column]));
  const excess = columns((column) => Math.max(0, -counted[column]));
  // 付表1-3 ③: ㉗ and the tax of the bad debts that came back (㉘).
  const adjustment = columns(
    (column) => excess[column] + sales.recoveryTax[column],
  );
  const { subtotal, result, sheet } = settle(rules, sales, credit, adjustment);
  const withTax = sales.withTax("課税売上高（税込み）", (each) => each.sales);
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
      ...rowBoxes("③", "控除過大調整税額", adjustment, "付表2-3 ㉗＋㉘"),
      ...rowBoxes("④", "控除対象仕入税額", credit, "付表2-3 ㉖"),
      ...rowBoxes("⑤", "返還等対価に係る税額", sales.returnsTax, "⑤-1"),
      ...returnsBoxes("⑤-1", "売上げの返還等対価に係る税額", sales),
      ...badDebtBoxes("⑥", sales),
      ...rowBoxes("⑦", "控除税額小計", subtotal, "④＋⑤＋⑥"),
      ...result.boxes,
    ],
  };
  const ratioPercent =
    allSales <= 0 ? 0 : Math.floor((taxableSales * 100) / allSales);
  const countedBox = { whole: "⑱", individual: "㉑", lump_sum: "㉒" }[method];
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
      ...rowBoxes(
        "⑰",
        "課税仕入れ等の税額の合計額",
        inputTotal,
        "⑩＋⑫＋⑭＋⑮±⑯",
      ),
      ...creditBoxes(method, locked, {
        inputTotal,
        taxableTax,
        commonTax,
        individual,
        lumpSum,
      }),
      ...rowBoxes(
        "㉖",
        "差引・控除対象仕入税額",
        credit,
        `${countedBox}（プラスの時）`,
      ),
      ...rowBoxes(
        "㉗",
        "差引・控除過大調整税額",
        excess,
        `${countedBox}（マイナスの時、符号を除く）`,
      ),
      ...recoveryBoxes("㉘", sales),
    ],
  };
  const sheets = returnSheets(inputs, {
    kind: "standard",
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
    notes: baseSalesBox(inputs, "standard"),
  });
  const view = ready(inputs, sheets, [scheduleOne, scheduleTwo]);
  return method === "whole"
    ? view
    : {
        ...view,
        creditMethod: method,
        purchaseUses: [...(inputs.purchaseUses ?? [])],
      };
}

/**
 * The boxes of 付表2-3 that give the input tax that counts: ⑱ when it
 * counts whole; else ⑲ to ㉑ of 個別対応方式 or ㉒ of 一括比例配分方式, as
 * the guide fills the one method of the return, and a box that names the
 * method with the credit of each. `locked`: the law keeps 一括比例配分方式.
 */
function creditBoxes(
  method: CreditMethod,
  locked: boolean,
  rows: Readonly<{
    inputTotal: Row;
    taxableTax: Row;
    commonTax: Row;
    individual: Row;
    lumpSum: Row;
  }>,
): BooksReturnBox[] {
  if (method === "whole")
    return rowBoxes(
      "⑱",
      "課税売上高が５億円以下、かつ、課税売上割合が95％以上の場合",
      rows.inputTotal,
      "⑰",
      () => [],
      "consumption.credit.full_credit_sales_limit",
    );
  const named = box(
    "方式",
    "仕入控除税額の計算方式",
    null,
    locked
      ? "前の課税期間に選択した一括比例配分方式（２年間継続適用、消費税法第30条第５項）"
      : "控除税額の多い方式（一括比例配分方式は２年間継続適用、消費税法第30条第５項）",
    [
      { label: "個別対応方式（㉑）", amount: rows.individual.C },
      { label: "一括比例配分方式（㉒）", amount: rows.lumpSum.C },
    ],
    {
      text: method === "individual" ? "個別対応方式" : "一括比例配分方式",
      ruleKey: "consumption.credit.full_credit_ratio_percent",
    },
  );
  if (method === "lump_sum")
    return [
      named,
      ...rowBoxes(
        "㉒",
        "一括比例配分方式により控除する課税仕入れ等の税額",
        rows.lumpSum,
        "⑰×④／⑦",
      ),
    ];
  return [
    named,
    ...rowBoxes(
      "⑲",
      "⑰のうち、課税売上げにのみ要するもの",
      rows.taxableTax,
      "課税売上げにのみ要する課税仕入れ等の税額",
    ),
    ...rowBoxes(
      "⑳",
      "⑰のうち、課税売上げと非課税売上げに共通して要するもの",
      rows.commonTax,
      "共通して要する課税仕入れ等の税額",
    ),
    ...rowBoxes(
      "㉑",
      "個別対応方式により控除する課税仕入れ等の税額",
      rows.individual,
      "⑲＋（⑳×④／⑦）",
    ),
  ];
}

function simplifiedReturn(
  inputs: ConsumptionInputs,
  rules: Rules,
): BooksReturnView {
  const sales = salesRows(inputs, rules);
  const [rateA, rateB] = rules.rates;
  // 付表5-3 ④: the tax that the deemed purchase rate applies to, with the
  // tax of the bad debts that came back (①＋②－③).
  const basis = columns(
    (column) =>
      sales.tax[column] + sales.recoveryTax[column] - sales.returnsTax[column],
  );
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
  // The law takes a part of what is left of the output tax after the returns
  // (消費税法 第37条第1項): when nothing is left, nothing is credited, and
  // the tax of the returns gives the refund.
  const candidate = (
    id: number,
    nameJa: string,
    each: (column: Column) => number,
  ) => ({ id, nameJa, amounts: basis.C > 0 ? columns(each) : ZERO });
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
    // One class with the main share: its rate for the whole basis. With no
    // sales in all, no class has a share (消費税法施行令 第57条第3項).
    const main =
      classSales.C > 0
        ? used.find(
            (each) => each.sales.C * 100 >= rules.mainClassShare * classSales.C,
          )
        : undefined;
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
    let pairId = 21;
    for (let first = 1; first <= 6; first += 1)
      for (let second = first + 1; second <= 6; second += 1) {
        pairId += 1;
        const x = classes[first - 1]!;
        const y = classes[second - 1]!;
        if (
          classSales.C <= 0 ||
          x.sales.C === 0 ||
          y.sales.C === 0 ||
          (x.sales.C + y.sales.C) * 100 < rules.mainClassShare * classSales.C
        )
          continue;
        candidates.push(
          candidate(
            pairId,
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
  const { subtotal, result, sheet } = settle(
    rules,
    sales,
    credit,
    sales.recoveryTax,
  );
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
        sales.withTax("課税売上高（税込み）", (each) => each.sales),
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
      ...recoveryBoxes("③", sales),
      ...rowBoxes(
        "④",
        "控除対象仕入税額",
        credit,
        single ? "付表5-3 ⑤" : "付表5-3 ㊲",
      ),
      ...returnsBoxes("⑤", "返還等対価に係る税額", sales),
      ...badDebtBoxes("⑥", sales),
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
      ...rowBoxes(
        "②",
        "貸倒回収に係る消費税額",
        sales.recoveryTax,
        "付表4-3 ③",
      ),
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
    kind: "simplified",
    ...sheet,
    reference: [
      box(
        circled(15),
        "この課税期間の課税売上高",
        taxableSales,
        "課税売上高（税抜き）－返還等（税抜き）＋免税売上高",
      ),
      ...baseSalesBox(inputs, "simplified"),
    ],
    notes: [],
  });
  return ready(inputs, sheets, [scheduleFour, scheduleFive]);
}

/**
 * The print of 付表6 and the words of 第一表 of each special rule of a small
 * invoice issuer, by its tax as a percent of the output tax. A row of the
 * rule table with another percent has no print here, so no return uses it.
 */
const SMALL_ISSUER_PRINTS: ReadonlyMap<
  number,
  Readonly<{ scheduleFor: string; rule: string; person: string }>
> = new Map([
  [
    20,
    {
      scheduleFor:
        "小規模事業者に係る税額控除に関する経過措置を適用する課税期間用",
      rule: "2割特例",
      person: "",
    },
  ],
  [
    30,
    {
      scheduleFor:
        "小規模個人事業者に係る税額控除に関する経過措置を適用する課税期間用",
      rule: "3割特例",
      person: "（個人の方）",
    },
  ],
]);

/** A special rule of a small invoice issuer and its print. */
export type SmallIssuerRule = Readonly<{
  /** The tax as a percent of the output tax: 20 or 30. */
  percent: number;
  scheduleFor: string;
  rule: string;
  person: string;
  /**
   * The taxable sales of the base period above which a shop is taxable with
   * no registration, so the rule is not open (問115 ②); null when the rule
   * table has no row.
   */
  baseLimit: number | null;
}>;

/**
 * The special rule of a small invoice issuer that a tax period may use: the
 * row of the rule table on the first day of the period, for the form of the
 * books. Undefined outside the periods of the rule: the 2割特例 for a period
 * that holds a day up to 30 September 2026, the 3割特例 for 2027 and 2028
 * of a sole proprietor.
 */
export function smallIssuerRuleOn(
  periodStart: string,
  form: LedgerBooksForm,
): SmallIssuerRule | undefined {
  const row = taxRuleOn(
    JP_TAX_RULES_2026,
    "consumption.small_issuer.tax_percent_of_sales",
    periodStart,
  );
  if (row === undefined || row.status !== "law" || !row.forms.includes(form))
    return undefined;
  const print = SMALL_ISSUER_PRINTS.get(row.value);
  if (print === undefined) return undefined;
  const limit = taxRuleOn(
    JP_TAX_RULES_2026,
    "consumption.exempt.base_period_sales_limit",
    periodStart,
  );
  return { percent: row.value, ...print, baseLimit: limit?.value ?? null };
}

/**
 * The return by the special rule of a small invoice issuer (付表6 with 第二表
 * and 第一表): the input tax is a fixed part of the output tax with the tax
 * of the bad debts that came back, less the tax of the sales returns. The
 * tax of the bad debts of the period still counts in full (付表6 ⑧).
 */
function smallIssuerReturn(
  inputs: ConsumptionInputs,
  rules: Rules,
  rule: SmallIssuerRule,
): BooksReturnView {
  const sales = salesRows(inputs, rules);
  // ⑥: ③＋④－⑤.
  const basis = columns(
    (column) =>
      sales.tax[column] + sales.recoveryTax[column] - sales.returnsTax[column],
  );
  const part = 100 - rule.percent;
  // ⑦: a part of what is left; when nothing is left, nothing is credited.
  const special =
    basis.C > 0
      ? columns((column) => Math.floor((basis[column] * part) / 100))
      : ZERO;
  const { sheet } = settle(rules, sales, special, sales.recoveryTax);
  const schedule: BooksReturnForm = {
    code: "consumption_schedule_6",
    numberJa: "付表6",
    nameJa: `税率別消費税額計算表〔${rule.scheduleFor}〕`,
    boxes: [
      ...rowBoxes(
        "①",
        "課税資産の譲渡等の対価の額",
        sales.consideration,
        "課税売上高（税込み）×100/108 又は 100/110",
        sales.withTax("課税売上高（税込み）", (each) => each.sales),
      ),
      ...rowBoxes(
        "②",
        "課税標準額",
        sales.base,
        "①（千円未満切捨て）",
        () => [],
        "national_tax.base_rounding_unit",
      ),
      ...rowBoxes(
        "③",
        "課税標準額に対する消費税額",
        sales.tax,
        "②×6.24/100 又は 7.8/100",
        () => [],
        "consumption.rate.standard.national",
      ),
      ...recoveryBoxes("④", sales),
      ...returnsBoxes("⑤", "売上対価の返還等に係る消費税額", sales),
      ...rowBoxes(
        "⑥",
        "控除対象仕入税額の計算の基礎となる消費税額",
        basis,
        "③＋④－⑤",
      ),
      ...rowBoxes(
        "⑦",
        "特別控除税額",
        special,
        `⑥×${part}％`,
        () => [],
        "consumption.small_issuer.tax_percent_of_sales",
      ),
      ...badDebtBoxes("⑧", sales),
    ],
  };
  // The shop files 第一表 of the method of its books and marks the rule.
  // With the rule, the tax office asks for no ⑮ and ⑯ of the general print
  // and no ⑮ of the simplified print (「2割特例用 確定申告の手引き」).
  const mark = `${rule.person}税額控除に係る経過措置の適用`;
  const simplified = inputs.method === "simplified";
  const sheets = returnSheets(inputs, {
    kind: "small_issuer",
    ...sheet,
    reference: simplified ? baseSalesBox(inputs, "simplified") : [],
    notes: simplified
      ? [
          box("G40", `${mark}（${rule.rule}）`, null, "", [], {
            text: "1：適用あり",
          }),
        ]
      : [
          box("G34", mark, null, "", [], { text: `8：${rule.rule}` }),
          ...baseSalesBox(inputs, "standard"),
        ],
  });
  return ready(inputs, sheets, [schedule]);
}

/** The tax of a return to pay, or below zero to get back. */
function returnTotal(view: BooksReturnView): number {
  return (
    view.totals.find((each) => each.code === "consumption_total")?.amount ?? 0
  );
}

/**
 * The consumption tax return of a tax period from the totals of the books.
 * An exempt shop has no return. A period that the rule table does not cover
 * has none either: the rates of another period are not used.
 *
 * In a period of the special rule of a small invoice issuer, the return
 * also calculates the rule and lists both ways (`ways`). It takes the rule
 * when the person confirmed its condition and its tax is lower: the owner's
 * rule of the lowest lawful tax. A tie keeps the method of the books.
 */
export function consumptionReturn(inputs: ConsumptionInputs): BooksReturnView {
  const { method } = inputs;
  if (method === "exempt") return stopped(inputs, "not_needed", "exempt");
  const start = `${inputs.firstMonth}-01`;
  const rules = rulesOn(start);
  if (rules === undefined)
    return stopped(inputs, "out_of_scope", "rules_missing");
  const own =
    method === "simplified"
      ? simplifiedReturn(inputs, rules)
      : generalReturn(inputs, rules);
  const rule = smallIssuerRuleOn(start, inputs.form ?? "company");
  const answer = inputs.smallIssuer ?? "unknown";
  const baseSales = inputs.baseSales ?? null;
  if (rule === undefined || answer === "no") return own;
  // Taxable sales above the limit in the base period make the shop taxable
  // with no registration, so the rule is not open (問115 ②).
  if (
    baseSales !== null &&
    (rule.baseLimit === null || baseSales > rule.baseLimit)
  )
    return own;
  const special = smallIssuerReturn(inputs, rules, rule);
  const ownTotal = own.state === "ready" ? returnTotal(own) : null;
  const specialTotal = returnTotal(special);
  const takeSpecial =
    answer === "yes" && (ownTotal === null || specialTotal < ownTotal);
  const ways: BooksReturnWay[] = [
    {
      code: method,
      percent: null,
      total: ownTotal,
      state: takeSpecial ? "open" : "chosen",
    },
    {
      code: "small_issuer",
      percent: rule.percent,
      total: specialTotal,
      state: takeSpecial ? "chosen" : answer === "yes" ? "open" : "unconfirmed",
    },
  ];
  return { ...(takeSpecial ? special : own), ways };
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
