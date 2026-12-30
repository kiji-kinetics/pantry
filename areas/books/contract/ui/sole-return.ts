import { ledgerLastDay } from "@kiji-kinetics/ledger-contracts";

import type { ReturnAssetRow } from "./company-return.ts";
import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  booksEraOf,
  circled,
  dayOfNextYear,
  eraDate,
  eraMonth,
  eraPeriod,
  percentOf,
  returnBox as box,
  returnTextBox as textBox,
  roundDown,
  sumOf,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
} from "./tax-return.ts";

export type SoleFilingRoute = "e_filing" | "e_filing_digital_books" | "paper";

export type SoleAssetRow = ReturnAssetRow &
  Readonly<{
    accountCode: string;
    creditAccountCode: string;
    retiredOn: string | null;
    tableRatePerMille: number | null;
    revisedRatePerMille: number | null;
    useMonths: number;
  }>;

type SoleAccount = Readonly<{
  code: string;
  nameJa: string;
  kind: "asset" | "liability" | "equity" | "revenue" | "expense";
}>;

export type SoleYearInputs = Readonly<{
  year: string;
  firstMonth: string;
  lastMonth: string;
  months: number;
  accounts: readonly SoleAccount[];
  opening: Readonly<Record<string, number>>;
  closing: Readonly<Record<string, number>>;
  flows: Readonly<Record<string, number>>;
  householdUse: number;
  monthly: readonly Readonly<{
    month: number;
    sales: number;
    purchases: number;
  }>[];
  salesReduced: number;
  purchasesReduced: number;
  assets: readonly SoleAssetRow[];
  route: SoleFilingRoute;
}>;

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
const FREE_EXPENSE_LINES = [25, 26, 27, 28, 29, 30];
const MISCELLANEOUS_LINE = 31;
const TRANSFERS = "transfers_to_other_accounts";
const COST_OF_SALES = new Set([
  "purchases",
  "opening_inventory",
  "closing_inventory",
  TRANSFERS,
]);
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
const FREE_ASSET_LINES = 7;
const FREE_DEBT_LINES = 14;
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

const DEDUCTION_KEYS: Readonly<Record<SoleFilingRoute, readonly string[]>> = {
  e_filing_digital_books: [
    "income.blue_deduction.e_filing_digital_books",
    "income.blue_deduction.e_filing",
  ],
  e_filing: ["income.blue_deduction.e_filing"],
  paper: ["income.blue_deduction.paper"],
};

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
  const household = inputs.householdUse;
  const transferred = -(flows[TRANSFERS] ?? 0) - household;
  const bought = flows["purchases"] ?? 0;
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
    household,
    otherRevenue,
    notBusiness,
    opening,
    bought,
    transferred,
    purchases: bought - transferred,
    closing,
    free: others.slice(0, FREE_EXPENSE_LINES.length),
    overflow: others.slice(FREE_EXPENSE_LINES.length),
  };
}

function statementBoxes(inputs: SoleYearInputs, rules: Rules) {
  const { flows } = inputs;
  const pl = profitAndLoss(inputs);
  const boxes: BooksReturnBox[] = [];
  const revenue = pl.sales + pl.household + pl.otherRevenue;
  boxes.push(
    box(circled(1), "売上（収入）金額（雑収入を含む）", revenue, "", {
      inputs: [
        { label: "売上高", amount: pl.sales },
        ...(pl.household === 0
          ? []
          : [{ label: "家事消費等（他勘定振替高）", amount: pl.household }]),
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
    box(
      circled(3),
      "仕入金額（製品製造原価）",
      pl.purchases,
      pl.transferred === 0 ? "" : "仕入高－他勘定振替高（家事消費等を除く）",
      pl.transferred === 0
        ? {}
        : {
            inputs: [
              { label: "仕入高", amount: pl.bought },
              { label: "他勘定振替高", amount: -pl.transferred },
            ],
          },
    ),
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
    pl,
  };
}

function monthBoxes(
  inputs: SoleYearInputs,
  revenue: number,
  pl: ReturnType<typeof profitAndLoss>,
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
    box("家事消費等", "家事消費等", pl.household),
    box("雑収入", "雑収入", pl.otherRevenue),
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

const DASH = "－";

function writeOffColumns(asset: SoleAssetRow, retired: boolean) {
  const months = retired ? "0" : `${asset.useMonths}`;
  const life = asset.lifeYears === null ? DASH : `${asset.lifeYears}`;
  const rate = (perMille: number | null) =>
    perMille === null ? DASH : (perMille / 1000).toFixed(3);
  const none = { life: DASH, rate: DASH, months: DASH };
  if (asset.rule === "small_company")
    return { ...none, method: DASH, base: null };
  if (asset.method === "declining_balance")
    return {
      method: "定率法",
      life,
      base: asset.revisedBase ?? asset.openingBookValue,
      rate: rate(
        asset.revisedBase === null
          ? asset.tableRatePerMille
          : asset.revisedRatePerMille,
      ),
      months,
    };
  if (asset.method === "straight_line")
    return {
      method: "定額法",
      life,
      base: asset.cost,
      rate: rate(asset.tableRatePerMille),
      months,
    };
  if (asset.method === "equal_months")
    return {
      ...none,
      method: asset.rule === "three_year" ? DASH : "均等償却",
      base: asset.cost,
      rate: asset.lifeYears === null ? DASH : `1/${asset.lifeYears}`,
    };
  return { ...none, method: "任意償却", base: asset.openingBookValue };
}

function remarkOf(asset: SoleAssetRow, retired: boolean): string {
  if (asset.rule === "small_company") return "措法28の2";
  if (retired && asset.retiredOn !== null)
    return `${eraDate(asset.retiredOn)}除却${asset.posted === 0 ? "（本年分の償却を省略）" : ""}`;
  return asset.revisedBase === null ? "" : "改定償却";
}

const ASSETS_PER_SHEET = 20;

function assetRowBoxes(
  asset: SoleAssetRow,
  row: number,
  retired: boolean,
): BooksReturnBox[] {
  const small = asset.rule === "small_company";
  const closing = retired ? 0 : asset.openingBookValue - asset.posted;
  const columns = writeOffColumns(asset, retired);
  const remark = remarkOf(asset, retired);
  const amountOr = (id: string, name: string, amount: number | null) =>
    amount === null || small ? textBox(id, name, DASH) : box(id, name, amount);
  return [
    textBox(`名称-${row}`, "減価償却資産の名称等", asset.name),
    textBox(
      `取得年月-${row}`,
      "取得年月",
      booksEraOf(asset.acquiredOn) === undefined
        ? "（手で記入）"
        : eraMonth(asset.acquiredOn),
    ),
    box(`イ-${row}`, "取得価額", asset.cost),
    ...(asset.method === "declining_balance" && asset.guaranteeAmount !== null
      ? [box(`イ保証-${row}`, "償却保証額", asset.guaranteeAmount)]
      : []),
    amountOr(`ロ-${row}`, "償却の基礎になる金額", columns.base),
    textBox(`償却方法-${row}`, "償却方法", columns.method),
    textBox(`耐用年数-${row}`, "耐用年数", columns.life),
    textBox(`ハ-${row}`, "償却率又は改定償却率", columns.rate),
    textBox(`ニ-${row}`, "本年中の償却期間（月）", columns.months),
    small
      ? textBox(`ホ-${row}`, "本年分の普通償却費", DASH)
      : box(`ホ-${row}`, "本年分の普通償却費", asset.posted, "ロ×ハ×ニ/12"),
    amountOr(`ト-${row}`, "本年分の償却費合計", asset.posted),
    textBox(`チ-${row}`, "事業専用割合", "100"),
    box(`リ-${row}`, "本年分の必要経費算入額", asset.posted, "ト×チ"),
    amountOr(`ヌ-${row}`, "未償却残高（期末残高）", closing),
    ...(remark === "" ? [] : [textBox(`摘要-${row}`, "摘要", remark)]),
  ];
}

function assetForms(inputs: SoleYearInputs): BooksReturnForm[] {
  const firstDay = `${inputs.firstMonth}-01`;
  const lastDay = ledgerLastDay(inputs.lastMonth);
  const shown = inputs.assets.filter(
    (asset) =>
      (asset.retiredOn === null || asset.retiredOn >= firstDay) &&
      (asset.openingBookValue > 0 || asset.posted > 0),
  );
  const retired = (asset: SoleAssetRow) =>
    asset.retiredOn !== null && asset.retiredOn <= lastDay;
  const ordinary = shown.filter((asset) => asset.rule !== "small_company");
  const totals = [
    box(
      "ホ-計",
      "本年分の普通償却費の計",
      sumOf(ordinary, (a) => a.posted),
    ),
    box(
      "ト-計",
      "本年分の償却費合計の計",
      sumOf(ordinary, (a) => a.posted),
    ),
    box(
      "リ-計",
      "本年分の必要経費算入額の計",
      sumOf(shown, (a) => a.posted),
      "1ページ⑱へ",
    ),
    box(
      "ヌ-計",
      "未償却残高の計",
      sumOf(ordinary, (a) => (retired(a) ? 0 : a.openingBookValue - a.posted)),
    ),
  ];
  const sheets = Math.max(1, Math.ceil(shown.length / ASSETS_PER_SHEET));
  return Array.from({ length: sheets }, (_, sheet) => ({
    code: "sole_blue_statements",
    numberJa:
      sheet === 0
        ? "青色申告決算書 3ページ"
        : `青色申告決算書 3ページ ${sheet + 1}枚目`,
    nameJa: "減価償却費の計算",
    boxes: [
      ...shown
        .slice(sheet * ASSETS_PER_SHEET, (sheet + 1) * ASSETS_PER_SHEET)
        .flatMap((asset, index) =>
          assetRowBoxes(
            asset,
            sheet * ASSETS_PER_SHEET + index + 1,
            retired(asset),
          ),
        ),
      ...(sheet === sheets - 1 ? totals : []),
    ],
  }));
}

function atBookValue(inputs: SoleYearInputs) {
  const start: Record<string, number> = { ...inputs.opening };
  const end: Record<string, number> = { ...inputs.closing };
  const firstDay = `${inputs.firstMonth}-01`;
  const lastDay = ledgerLastDay(inputs.lastMonth);
  const move = (
    amounts: Record<string, number>,
    asset: SoleAssetRow,
    amount: number,
  ) => {
    amounts[asset.accountCode] = (amounts[asset.accountCode] ?? 0) - amount;
    amounts[asset.creditAccountCode] =
      (amounts[asset.creditAccountCode] ?? 0) + amount;
  };
  for (const asset of inputs.assets) {
    if (asset.creditAccountCode === asset.accountCode) continue;
    const before = asset.cost - asset.openingBookValue;
    if (asset.retiredOn === null || asset.retiredOn >= firstDay)
      move(start, asset, before);
    if (asset.retiredOn === null || asset.retiredOn > lastDay)
      move(end, asset, before + asset.posted);
  }
  return { start, end };
}

function sideBoxes(
  inputs: SoleYearInputs,
  side: Readonly<{
    kind: "asset" | "liability";
    prefix: string;
    named: readonly Readonly<[string, readonly string[]]>[];
    free: number;
    start: Readonly<Record<string, number>>;
    end: Readonly<Record<string, number>>;
  }>,
) {
  const sign = side.kind === "asset" ? 1 : -1;
  const boxes: BooksReturnBox[] = [];
  let open = 0;
  let close = 0;
  const line = (codes: readonly string[]) => {
    const start = sum(side.start, codes, sign);
    const end = sum(side.end, codes, sign);
    open += start;
    close += end;
    return { start, end };
  };
  for (const [name, codes] of side.named) {
    const { start, end } = line(codes);
    boxes.push(box(`${name}期首`, name, start), box(`${name}期末`, name, end));
  }
  const named = new Set(side.named.flatMap(([, codes]) => codes));
  const free = inputs.accounts.filter(
    (each) =>
      each.kind === side.kind &&
      !named.has(each.code) &&
      ((side.start[each.code] ?? 0) !== 0 || (side.end[each.code] ?? 0) !== 0),
  );
  for (let number = 1; number <= side.free; number += 1) {
    const these =
      number < side.free
        ? free.slice(number - 1, number)
        : free.slice(side.free - 1);
    const { start, end } = line(these.map((each) => each.code));
    const name = these[0]?.nameJa ?? "（空欄）";
    boxes.push(
      textBox(
        `${side.prefix}${number}科目`,
        "科目",
        these.map((each) => each.nameJa).join("・"),
      ),
      box(`${side.prefix}${number}期首`, name, start),
      box(`${side.prefix}${number}期末`, name, end),
    );
  }
  return { boxes, open, close };
}

function balanceSheetBoxes(
  inputs: SoleYearInputs,
  beforeDeduction: number,
  notBusiness: number,
) {
  const { accounts, opening, closing } = inputs;
  const book = atBookValue(inputs);
  const assets = sideBoxes(inputs, {
    kind: "asset",
    prefix: "資産",
    named: ASSET_LINES,
    free: FREE_ASSET_LINES,
    start: book.start,
    end: book.end,
  });
  const change = (code: string) => (closing[code] ?? 0) - (opening[code] ?? 0);
  const drawings = change(OWNER_DRAWINGS);
  const debts = sideBoxes(inputs, {
    kind: "liability",
    prefix: "負債",
    named: LIABILITY_LINES,
    free: FREE_DEBT_LINES,
    start: opening,
    end: closing,
  });
  const capital = assets.open - debts.open;
  const owner = accounts.filter(
    (each) =>
      each.kind === "equity" &&
      each.code !== OWNER_DRAWINGS &&
      change(each.code) !== 0,
  );
  const contributions =
    owner.reduce((total, each) => total - change(each.code), 0) + notBusiness;
  return [
    ...assets.boxes,
    box("事業主貸期末", "事業主貸", drawings),
    box("資産合計期首", "資産の部の合計", assets.open),
    box("資産合計期末", "資産の部の合計", assets.close + drawings),
    ...debts.boxes,
    box("貸倒引当金期首", "貸倒引当金", 0),
    box("貸倒引当金期末", "貸倒引当金", 0),
    box("事業主借期末", "事業主借", contributions, "", {
      inputs: [
        ...owner.map((each) => ({
          label: each.nameJa,
          amount: -change(each.code),
        })),
        ...(notBusiness === 0
          ? []
          : [{ label: "受取利息（利子所得）", amount: notBusiness }]),
      ],
    }),
    box("元入金期首", "元入金", capital, "期首の資産の総額－期首の負債の総額", {
      inputs: [
        { label: "期首の資産の総額", amount: assets.open },
        { label: "期首の負債の総額", amount: debts.open },
      ],
    }),
    box("元入金期末", "元入金", capital),
    box(
      "控除前所得期末",
      "青色申告特別控除前の所得金額",
      beforeDeduction,
      "1ページ㊸",
    ),
    box("負債合計期首", "負債・資本の部の合計", debts.open + capital),
    box(
      "負債合計期末",
      "負債・資本の部の合計",
      debts.close + contributions + capital + beforeDeduction,
    ),
  ];
}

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
  const months = monthBoxes(inputs, statement.revenue, statement.pl);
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
        textBox("期間", "損益計算書の期間", eraPeriod(inputs)),
        ...statement.boxes,
        ...months,
        ...deductionBoxes(
          statement.beforeDeduction,
          statement.deduction,
          rules,
        ),
        ...balanceSheetBoxes(
          inputs,
          statement.beforeDeduction,
          statement.pl.notBusiness,
        ),
      ],
    },
    ...assetForms(inputs),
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
