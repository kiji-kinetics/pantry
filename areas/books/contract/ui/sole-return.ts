// The return of a sole proprietor with a blue return (Plan 113 phase 9): the
// blue return statements (所得税青色申告決算書（一般用）, 令和5年分以降用) and
// the business part of the income tax return. The income tax itself needs
// the personal deductions of the owner, which the books do not hold: the
// person enters the values of this view on the free return page of the tax
// office (確定申告書等作成コーナー), and that page calculates the tax. The
// view also gives the business tax of the owner, which Tokyo calculates
// from the income return; it needs no return of its own.
//
// Sources, read on 14 December 2026:
// - The form and its guide: https://www.nta.go.jp/taxes/shiraberu/shinkoku/
//   yoshiki/01/shinkokusho/pdf/r07/10.pdf and https://www.nta.go.jp/taxes/
//   shiraberu/shinkoku/tebiki/2025/pdf/037.pdf (令和7年分 青色申告決算書
//   （一般用）の書き方).
// - The blue deduction: the rows `income.blue_deduction.*` of the rule table.
// - The business tax: 地方税法 第72条の49の14 (the owner deduction) and
//   第72条の49の17 (5 % for a shop, a maker or a café); the tax base is the
//   income before the blue deduction.
import { ledgerLastDay } from "@kiji-kinetics/ledger-contracts";

import type { ReturnAssetRow } from "./company-return.ts";
import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  circled,
  dayOfNextYear,
  eraDate,
  percentOf,
  returnBox as box,
  returnTextBox as textBox,
  roundDown,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
} from "./tax-return.ts";

/** How the income return goes in: it fixes the blue deduction. */
export type SoleFilingRoute = "e_filing" | "e_filing_digital_books" | "paper";

type SoleAccount = Readonly<{
  code: string;
  nameJa: string;
  kind: "asset" | "liability" | "equity" | "revenue" | "expense";
}>;

/** The books of one year of a sole proprietor; each amount is debit positive. */
export type SoleYearInputs = Readonly<{
  year: string;
  firstMonth: string;
  lastMonth: string;
  months: number;
  accounts: readonly SoleAccount[];
  /** Each balance-sheet account at the start of the year, with the opening entry of the books. */
  opening: Readonly<Record<string, number>>;
  /** Each balance-sheet account at the end of the year. */
  closing: Readonly<Record<string, number>>;
  /** The change of each income-statement account in the year. */
  flows: Readonly<Record<string, number>>;
  /** The change of 元入金 in the year after the opening entry. */
  capitalChange: number;
  /** Sales and purchases of each month (1 to 12), with tax, and their parts at the reduced rate. */
  monthly: readonly Readonly<{
    month: number;
    sales: number;
    purchases: number;
  }>[];
  salesReduced: number;
  purchasesReduced: number;
  assets: readonly ReturnAssetRow[];
  route: SoleFilingRoute;
}>;

/** The account codes of the chart that the form prints on a line of its own. */
const EXPENSE_LINES: readonly Readonly<[number, string, string | null]>[] = [
  [8, "租税公課", "taxes_and_dues"],
  [9, "荷造運賃", "packing"],
  [10, "水道光熱費", "utilities"],
  [11, "旅費交通費", "travel"],
  [12, "通信費", "communication"],
  [13, "広告宣伝費", "advertising"],
  [14, "接待交際費", "entertainment"],
  [15, "損害保険料", "insurance"],
  [16, "修繕費", "repairs"],
  [17, "消耗品費", "supplies"],
  [18, "減価償却費", "depreciation"],
  [19, "福利厚生費", "welfare"],
  [20, "給料賃金", "salaries"],
  [21, "外注工賃", null],
  [22, "利子割引料", "interest_expense"],
  [23, "地代家賃", "rent"],
  [24, "貸倒金", null],
];
/** The six free lines of the expenses, ㉕ to ㉚, then 雑費 ㉛. */
const FREE_EXPENSE_LINES = [25, 26, 27, 28, 29, 30];
const MISCELLANEOUS_LINE = 31;
const COST_OF_SALES = new Set([
  "purchases",
  "opening_inventory",
  "closing_inventory",
]);
/** Revenue that is not business income: bank interest is 利子所得, taxed at the bank. */
const NOT_BUSINESS_REVENUE = new Set(["interest_income"]);

const ASSET_LINES: readonly Readonly<[string, readonly string[]]>[] = [
  ["現金", ["cash", "cash_over_short"]],
  ["当座預金", ["checking_deposits"]],
  ["定期預金", ["time_deposits"]],
  ["その他の預金", ["ordinary_deposits"]],
  ["受取手形", ["notes_receivable"]],
  ["売掛金", ["accounts_receivable"]],
  ["有価証券", ["securities"]],
  ["棚卸資産", ["raw_materials", "finished_goods", "stored_supplies"]],
  ["前払金", ["advance_payments"]],
  ["貸付金", ["loans_receivable"]],
  ["建物", ["buildings"]],
  ["建物附属設備", ["facilities"]],
  ["機械装置", ["machinery"]],
  ["車両運搬具", ["vehicles"]],
  ["工具器具備品", ["tools_and_fixtures"]],
  ["土地", ["land"]],
];
const LIABILITY_LINES: readonly Readonly<[string, readonly string[]]>[] = [
  ["支払手形", ["notes_payable"]],
  ["買掛金", ["accounts_payable"]],
  ["借入金", ["loans_payable"]],
  ["未払金", ["other_payables"]],
  ["前受金", ["advances_received"]],
  ["預り金", ["deposits_received"]],
];
/** The free lines of the balance sheet: 7 for assets; 7 + 7 for debts, around 貸倒引当金. */
const FREE_ASSET_LINES = 7;
const FREE_DEBT_LINES = 14;
const OWNER_CAPITAL = "owner_capital";
const OWNER_DRAWINGS = "owner_drawings";

type Rules = Readonly<{
  deduction: number;
  deductionKey: string;
  businessRate: number;
  ownerDeduction: number;
  baseUnit: number;
  taxUnit: number;
  dueDay: number;
}>;

/** The rule rows of the blue deduction of each route, the first that exists first. */
const DEDUCTION_KEYS: Readonly<Record<SoleFilingRoute, readonly string[]>> = {
  // 75万円 needs the approved digital books from 2027; before that, the
  // same books give the 65万円 of e-Tax.
  e_filing_digital_books: [
    "income.blue_deduction.e_filing_digital_books",
    "income.blue_deduction.e_filing",
  ],
  e_filing: ["income.blue_deduction.e_filing"],
  paper: ["income.blue_deduction.paper"],
};

/** The blue deduction of a route for the year that ends with `lastMonth`, with its rule row. */
export function soleBlueDeduction(
  route: SoleFilingRoute,
  lastMonth: string,
): Readonly<{ key: string; amount: number }> | undefined {
  const end = ledgerLastDay(lastMonth);
  for (const key of DEDUCTION_KEYS[route]) {
    const amount = taxRuleOn(JP_TAX_RULES_2026, key, end)?.value;
    if (amount !== undefined) return { key, amount };
  }
  return undefined;
}

function rulesOf(inputs: SoleYearInputs): Rules | undefined {
  const end = ledgerLastDay(inputs.lastMonth);
  const on = (key: string) => taxRuleOn(JP_TAX_RULES_2026, key, end)?.value;
  const deduction = soleBlueDeduction(inputs.route, inputs.lastMonth);
  const values = {
    businessRate: on("local.sole_business_tax.rate"),
    ownerDeduction: on("local.sole_business_tax.owner_deduction"),
    baseUnit: on("local_tax.base_rounding_unit"),
    taxUnit: on("local_tax.amount_rounding_unit"),
    dueDay: on("income.return.due_day"),
  };
  if (
    deduction === undefined ||
    Object.values(values).some((value) => value === undefined)
  )
    return undefined;
  const v = values as Record<keyof typeof values, number>;
  return { ...v, deduction: deduction.amount, deductionKey: deduction.key };
}

/** The total of the accounts of some codes, as a positive amount on their side. */
function sum(
  amounts: Readonly<Record<string, number>>,
  codes: readonly string[],
  sign = 1,
): number {
  return codes.reduce((total, code) => total + sign * (amounts[code] ?? 0), 0);
}

function profitAndLoss(inputs: SoleYearInputs) {
  const { flows, accounts } = inputs;
  const revenue = accounts.filter((each) => each.kind === "revenue");
  const sales = -(flows["sales"] ?? 0);
  const other = revenue.filter(
    (each) => each.code !== "sales" && !NOT_BUSINESS_REVENUE.has(each.code),
  );
  const otherRevenue = -sum(
    flows,
    other.map((each) => each.code),
  );
  const notBusiness = -sum(flows, [...NOT_BUSINESS_REVENUE]);
  const opening = flows["opening_inventory"] ?? 0;
  const purchases = flows["purchases"] ?? 0;
  const closing = -(flows["closing_inventory"] ?? 0);
  const fixed = new Set(
    EXPENSE_LINES.flatMap(([, , code]) => (code === null ? [] : [code])),
  );
  const others = accounts
    .filter(
      (each) =>
        each.kind === "expense" &&
        !COST_OF_SALES.has(each.code) &&
        !fixed.has(each.code) &&
        each.code !== "miscellaneous" &&
        (flows[each.code] ?? 0) !== 0,
    )
    .sort(
      (left, right) =>
        Math.abs(flows[right.code] ?? 0) - Math.abs(flows[left.code] ?? 0),
    );
  return {
    sales,
    otherRevenue,
    notBusiness,
    opening,
    purchases,
    closing,
    free: others.slice(0, FREE_EXPENSE_LINES.length),
    overflow: others.slice(FREE_EXPENSE_LINES.length),
  };
}

function statementBoxes(inputs: SoleYearInputs, rules: Rules) {
  const { flows } = inputs;
  const pl = profitAndLoss(inputs);
  const boxes: BooksReturnBox[] = [];
  const revenue = pl.sales + pl.otherRevenue;
  boxes.push(
    box(circled(1), "売上（収入）金額（雑収入を含む）", revenue, "", {
      inputs: [
        { label: "売上高", amount: pl.sales },
        { label: "雑収入", amount: pl.otherRevenue },
        ...(pl.notBusiness === 0
          ? []
          : [
              {
                label: "受取利息（利子所得: 事業所得に含めない）",
                amount: pl.notBusiness,
              },
            ]),
      ],
    }),
  );
  const subtotal = pl.opening + pl.purchases;
  const cost = subtotal - pl.closing;
  const gross = revenue - cost;
  boxes.push(
    box(circled(2), "期首商品（製品）棚卸高", pl.opening),
    box(circled(3), "仕入金額（製品製造原価）", pl.purchases),
    box(circled(4), "小計", subtotal, "②＋③"),
    box(circled(5), "期末商品（製品）棚卸高", pl.closing),
    box(circled(6), "差引原価", cost, "④－⑤"),
    box(circled(7), "差引金額", gross, "①－⑥"),
  );
  let expenses = 0;
  for (const [line, name, code] of EXPENSE_LINES) {
    const amount = code === null ? 0 : (flows[code] ?? 0);
    expenses += amount;
    boxes.push(box(circled(line), name, amount));
  }
  FREE_EXPENSE_LINES.forEach((line, index) => {
    const account = pl.free[index];
    const amount = account === undefined ? 0 : (flows[account.code] ?? 0);
    expenses += amount;
    boxes.push(
      textBox(`${circled(line)}科目`, "科目", account?.nameJa ?? ""),
      box(circled(line), account?.nameJa ?? "（空欄）", amount),
    );
  });
  const miscellaneous =
    (flows["miscellaneous"] ?? 0) +
    sum(
      flows,
      pl.overflow.map((each) => each.code),
    );
  expenses += miscellaneous;
  boxes.push(
    box(circled(MISCELLANEOUS_LINE), "雑費", miscellaneous, "", {
      inputs: [
        { label: "雑費", amount: flows["miscellaneous"] ?? 0 },
        ...pl.overflow.map((each) => ({
          label: each.nameJa,
          amount: flows[each.code] ?? 0,
        })),
      ],
    }),
    box(circled(32), "計", expenses, "⑧～㉛の計"),
  );
  const net = gross - expenses;
  boxes.push(box(circled(33), "差引金額", net, "⑦－㉜"));
  // No allowance and no family employee: the books hold none.
  for (const line of [34, 35, 36])
    boxes.push(box(circled(line), "繰戻額等", 0));
  boxes.push(box(circled(37), "繰戻額等の計", 0, "㉞～㊱の計"));
  boxes.push(box(circled(38), "専従者給与", 0));
  for (const line of [39, 40, 41])
    boxes.push(box(circled(line), "繰入額等", 0));
  boxes.push(box(circled(42), "繰入額等の計", 0, "㊴～㊶の計"));
  const beforeDeduction = net;
  const deduction = Math.max(0, Math.min(rules.deduction, beforeDeduction));
  boxes.push(
    box(
      circled(43),
      "青色申告特別控除前の所得金額",
      beforeDeduction,
      "㉝＋㊲－㊷",
    ),
    box(
      circled(44),
      "青色申告特別控除額",
      deduction,
      "2ページ「青色申告特別控除額の計算」⑨",
      {
        ruleKey: rules.deductionKey,
      },
    ),
    box(circled(45), "所得金額", beforeDeduction - deduction, "㊸－㊹"),
  );
  return {
    boxes,
    revenue,
    beforeDeduction,
    deduction,
    notBusiness: pl.notBusiness,
  };
}

function monthBoxes(
  inputs: SoleYearInputs,
  revenue: number,
  otherRevenue: number,
) {
  const boxes: BooksReturnBox[] = [];
  let purchases = 0;
  for (let month = 1; month <= 12; month += 1) {
    const row = inputs.monthly.find((each) => each.month === month);
    boxes.push(
      box(`売上${month}月`, `${month}月の売上（収入）金額`, row?.sales ?? 0),
    );
  }
  boxes.push(
    box("家事消費等", "家事消費等", 0),
    box("雑収入", "雑収入", otherRevenue),
    box(
      "売上計",
      "売上（収入）金額の計",
      revenue,
      "1月～12月＋家事消費等＋雑収入",
    ),
    box("売上軽減", "うち軽減税率対象", inputs.salesReduced),
  );
  for (let month = 1; month <= 12; month += 1) {
    const row = inputs.monthly.find((each) => each.month === month);
    purchases += row?.purchases ?? 0;
    boxes.push(
      box(`仕入${month}月`, `${month}月の仕入金額`, row?.purchases ?? 0),
    );
  }
  boxes.push(
    box("仕入計", "仕入金額の計", purchases, "1月～12月"),
    box("仕入軽減", "うち軽減税率対象", inputs.purchasesReduced),
  );
  return boxes;
}

function deductionBoxes(
  beforeDeduction: number,
  deduction: number,
  rules: Rules,
) {
  // The form has one set of lines for 65万円 or 55万円 and one for 10万円.
  const small = rules.deduction <= 100_000;
  const suffix = small ? "（10万円）" : "";
  return [
    box("控除⑥", "本年分の不動産所得の金額", 0),
    box(
      "控除⑦",
      "青色申告特別控除前の所得金額",
      Math.max(0, beforeDeduction),
      "1ページ㊸（赤字のときは0）",
    ),
    box(`控除⑧${suffix}`, "不動産所得から差し引かれる青色申告特別控除額", 0),
    box(
      `控除⑨${suffix}`,
      "青色申告特別控除額",
      deduction,
      `「${rules.deduction}円－⑧」と⑦のいずれか少ない方の金額`,
      { ruleKey: rules.deductionKey },
    ),
  ];
}

function methodText(asset: ReturnAssetRow): string {
  if (asset.rule === "small_company") return "措法28の2";
  if (asset.rule === "three_year") return "3年均等";
  if (asset.method === "declining_balance") return "定率法";
  if (asset.method === "equal_months") return "均等償却";
  return "定額法";
}

function monthsOfUse(inputs: SoleYearInputs, asset: ReturnAssetRow): number {
  const first = asset.inUseOn.slice(0, 7);
  if (first <= inputs.firstMonth) return inputs.months;
  const [fromYear, fromMonth] = first.split("-").map(Number) as [
    number,
    number,
  ];
  const [toYear, toMonth] = inputs.lastMonth.split("-").map(Number) as [
    number,
    number,
  ];
  return Math.max(0, (toYear - fromYear) * 12 + toMonth - fromMonth + 1);
}

function assetBoxes(inputs: SoleYearInputs): BooksReturnBox[] {
  const boxes: BooksReturnBox[] = [];
  let ordinary = 0;
  let expense = 0;
  let remaining = 0;
  inputs.assets.forEach((asset, index) => {
    const row = index + 1;
    const closing = asset.openingBookValue - asset.posted;
    ordinary += asset.posted;
    expense += asset.posted;
    remaining += closing;
    const [year, month] = asset.inUseOn.split("-").map(Number) as [
      number,
      number,
    ];
    boxes.push(
      textBox(`名称-${row}`, "減価償却資産の名称等", asset.name),
      textBox(`取得年月-${row}`, "取得年月", `令和${year - 2018}年${month}月`),
      box(`イ-${row}`, "取得価額（償却保証額）", asset.cost),
      box(`ロ-${row}`, "償却の基礎になる金額", asset.cost),
      textBox(`償却方法-${row}`, "償却方法", methodText(asset)),
      textBox(
        `耐用年数-${row}`,
        "耐用年数",
        asset.lifeYears === null ? "" : `${asset.lifeYears}`,
      ),
      textBox(
        `ハ-${row}`,
        "償却率又は改定償却率",
        asset.ratePerMille === null
          ? ""
          : (asset.ratePerMille / 1000).toFixed(3),
      ),
      textBox(`ニ-${row}`, "本年中の償却期間", `${monthsOfUse(inputs, asset)}`),
      box(`ホ-${row}`, "本年分の普通償却費", asset.posted, "ロ×ハ×ニ/12"),
      box(`ト-${row}`, "本年分の償却費合計", asset.posted, "ホ＋ヘ"),
      textBox(`チ-${row}`, "事業専用割合", "100"),
      box(`リ-${row}`, "本年分の必要経費算入額", asset.posted, "ト×チ"),
      box(`ヌ-${row}`, "未償却残高（期末残高）", closing),
    );
  });
  boxes.push(
    box("ホ-計", "本年分の普通償却費の計", ordinary),
    box("リ-計", "本年分の必要経費算入額の計", expense, "1ページ⑱へ"),
    box("ヌ-計", "未償却残高の計", remaining),
  );
  return boxes;
}

function balanceSheetBoxes(
  inputs: SoleYearInputs,
  beforeDeduction: number,
  notBusiness: number,
) {
  const { accounts, opening, closing } = inputs;
  const boxes: BooksReturnBox[] = [];
  const named = new Set(
    [...ASSET_LINES, ...LIABILITY_LINES].flatMap(([, codes]) => codes),
  );
  const at = (
    amounts: Readonly<Record<string, number>>,
    codes: readonly string[],
    sign: number,
  ) => sum(amounts, codes, sign);
  let assetsOpen = 0;
  let assetsClose = 0;
  for (const [name, codes] of ASSET_LINES) {
    const start = at(opening, codes, 1);
    const end = at(closing, codes, 1);
    assetsOpen += start;
    assetsClose += end;
    boxes.push(box(`${name}期首`, name, start), box(`${name}期末`, name, end));
  }
  const freeAssets = accounts.filter(
    (each) =>
      each.kind === "asset" &&
      !named.has(each.code) &&
      ((opening[each.code] ?? 0) !== 0 || (closing[each.code] ?? 0) !== 0),
  );
  for (let line = 1; line <= FREE_ASSET_LINES; line += 1) {
    // The last free line takes each asset that does not fit.
    const these =
      line < FREE_ASSET_LINES
        ? freeAssets.slice(line - 1, line)
        : freeAssets.slice(FREE_ASSET_LINES - 1);
    const codes = these.map((each) => each.code);
    const start = at(opening, codes, 1);
    const end = at(closing, codes, 1);
    assetsOpen += start;
    assetsClose += end;
    boxes.push(
      textBox(
        `資産${line}科目`,
        "科目",
        these.map((each) => each.nameJa).join("・"),
      ),
      box(`資産${line}期首`, these[0]?.nameJa ?? "（空欄）", start),
      box(`資産${line}期末`, these[0]?.nameJa ?? "（空欄）", end),
    );
  }
  const drawings = closing[OWNER_DRAWINGS] ?? 0;
  assetsClose += drawings;
  boxes.push(
    box("事業主貸期末", "事業主貸", drawings),
    box("資産合計期首", "資産の部の合計", assetsOpen),
    box("資産合計期末", "資産の部の合計", assetsClose),
  );
  let debtsOpen = 0;
  let debtsClose = 0;
  for (const [name, codes] of LIABILITY_LINES) {
    const start = at(opening, codes, -1);
    const end = at(closing, codes, -1);
    debtsOpen += start;
    debtsClose += end;
    boxes.push(box(`${name}期首`, name, start), box(`${name}期末`, name, end));
  }
  const freeDebts = accounts.filter(
    (each) =>
      each.kind === "liability" &&
      !named.has(each.code) &&
      ((opening[each.code] ?? 0) !== 0 || (closing[each.code] ?? 0) !== 0),
  );
  for (let line = 1; line <= FREE_DEBT_LINES; line += 1) {
    const these =
      line < FREE_DEBT_LINES
        ? freeDebts.slice(line - 1, line)
        : freeDebts.slice(FREE_DEBT_LINES - 1);
    const codes = these.map((each) => each.code);
    const start = at(opening, codes, -1);
    const end = at(closing, codes, -1);
    debtsOpen += start;
    debtsClose += end;
    boxes.push(
      textBox(
        `負債${line}科目`,
        "科目",
        these.map((each) => each.nameJa).join("・"),
      ),
      box(`負債${line}期首`, these[0]?.nameJa ?? "（空欄）", start),
      box(`負債${line}期末`, these[0]?.nameJa ?? "（空欄）", end),
    );
  }
  boxes.push(
    box("貸倒引当金期首", "貸倒引当金", 0),
    box("貸倒引当金期末", "貸倒引当金", 0),
  );
  // 元入金 is the assets less the debts at the start. The owner's money in
  // the year, a change of 元入金 after the opening entry and the revenue that
  // is not business income are 事業主借.
  const capital = -(opening[OWNER_CAPITAL] ?? 0);
  const otherEquity = accounts.filter(
    (each) =>
      each.kind === "equity" &&
      each.code !== OWNER_CAPITAL &&
      each.code !== OWNER_DRAWINGS,
  );
  const contributions =
    at(
      closing,
      otherEquity.map((each) => each.code),
      -1,
    ) -
    inputs.capitalChange +
    notBusiness;
  boxes.push(
    box("事業主借期末", "事業主借", contributions),
    box("元入金期首", "元入金", capital, "期首の資産の総額－期首の負債の総額"),
    box("元入金期末", "元入金", capital),
    box(
      "控除前所得期末",
      "青色申告特別控除前の所得金額",
      beforeDeduction,
      "1ページ㊸",
    ),
    box("負債合計期首", "負債・資本の部の合計", debtsOpen + capital),
    box(
      "負債合計期末",
      "負債・資本の部の合計",
      debtsClose + contributions + capital + beforeDeduction,
    ),
  );
  return boxes;
}

/** The return of one calendar year of a sole proprietor; it writes nothing. */
export function soleReturn(inputs: SoleYearInputs): BooksReturnView {
  const rules = rulesOf(inputs);
  if (rules === undefined)
    return {
      year: inputs.year,
      kind: "income_tax",
      state: "out_of_scope",
      reason: "rules_missing",
      forms: [],
      totals: [],
      dueDate: null,
    };
  const statement = statementBoxes(inputs, rules);
  const pl = profitAndLoss(inputs);
  const months = monthBoxes(inputs, statement.revenue, pl.otherRevenue);
  const income = statement.beforeDeduction - statement.deduction;
  const ownerDeduction = Math.floor(
    (rules.ownerDeduction * inputs.months) / 12,
  );
  const businessBase = roundDown(
    Math.max(0, statement.beforeDeduction - ownerDeduction),
    rules.baseUnit,
  );
  const businessTax = roundDown(
    percentOf(businessBase, rules.businessRate),
    rules.taxUnit,
  );
  const dueDate = dayOfNextYear(inputs.lastMonth, rules.dueDay);
  const forms: BooksReturnForm[] = [
    {
      code: "sole_blue_statements",
      numberJa: "青色申告決算書",
      nameJa: "所得税青色申告決算書（一般用）",
      boxes: [
        textBox(
          "期間",
          "損益計算書の期間",
          `${eraDate(`${inputs.firstMonth}-01`)}～${eraDate(ledgerLastDay(inputs.lastMonth))}`,
        ),
        ...statement.boxes,
        ...months,
        ...deductionBoxes(
          statement.beforeDeduction,
          statement.deduction,
          rules,
        ),
        ...assetBoxes(inputs),
        ...balanceSheetBoxes(
          inputs,
          statement.beforeDeduction,
          statement.notBusiness,
        ),
      ],
    },
    {
      code: "sole_income_return",
      numberJa: "確定申告書",
      nameJa: "所得税及び復興特別所得税の確定申告書（事業の欄）",
      boxes: [
        box(
          "ア",
          "収入金額等 事業 営業等",
          statement.revenue,
          "青色申告決算書①",
        ),
        box(circled(1), "所得金額等 事業 営業等", income, "青色申告決算書㊺"),
      ],
    },
  ];
  return {
    year: inputs.year,
    kind: "income_tax",
    state: "ready",
    reason: null,
    forms,
    totals: [
      {
        code: "sole_business_tax",
        nameJa: "個人事業税（見込み）",
        nameEn: "Business tax of the owner (estimate)",
        amount: businessTax,
      },
    ],
    dueDate,
  };
}
