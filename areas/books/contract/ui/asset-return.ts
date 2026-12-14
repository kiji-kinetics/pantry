// The yearly return of depreciable assets (償却資産申告書) of Plan 113 phase
// 6: the assets that a shop in the 23 wards of Tokyo holds on 1 January, by
// kind, with the value and the fixed asset tax that the city calculates
// from them. A company and a sole proprietor both file it, with the Tokyo
// tax office of the ward where the assets are. It is a calculation on read.
//
// Sources, read on 14 December 2026:
// - 地方税法 at e-Gov (https://laws.e-gov.go.jp/law/325AC0000000226):
//   第341条第4号 (what a depreciable asset is: no car that pays the car tax,
//   no intangible asset), 第383条 (the return of the assets on 1 January, by
//   31 January), 第359条 (1 January is the day of the tax), 第350条 (1.4%),
//   第351条 (the exempt base; 1,800,000 yen from the tax of 令和9年度 by
//   令和8年法律第2号 附則第14条第2項), 第343条第10項 (the fit-out that a
//   tenant installed is the tenant's asset) and 第20条の4の2 (the base drops
//   the yen under 1,000, the tax the yen under 100).
// - 地方税法施行令 第49条 at e-Gov (https://laws.e-gov.go.jp/law/
//   325CO0000000245): an asset that the shop expensed under 法人税法施行令
//   第133条 or 所得税法施行令 第138条 (under 100,000 yen), or wrote off in
//   three equal years under 第133条の2 or 第139条 (under 200,000 yen), is not
//   in the return.
// - The guide of the Tokyo tax office for 令和9年度 (https://www.tax.metro.
//   tokyo.lg.jp/documents/d/tax/R9_shinkokutebiki_mihiraki): page 3, the
//   kinds of assets, and the fit-out of a tenant (内装・内部造作) under 構築物;
//   page 7, an asset of the small-company rule (租税特別措置法 第28条の2,
//   第67条の5) IS in the return, and a deferred asset and an intangible
//   asset are not; page 10, the value of each asset (the 減価残存率 table
//   below), at least 5% of its cost; page 11, the tax; page 14, the columns
//   of 種類別明細書 and the life of the order on useful lives, also for an
//   asset of the small-company rule; page 18, the computer method
//   (電算処理方式): each asset that the shop holds, with its value.
// - The forms 第二十六号様式 and 第二十六号様式別表一 of the Tokyo tax
//   office (https://www.tax.metro.tokyo.lg.jp/application/kakusyuyoshiki/
//   shomei/z10).
//
// The return of this view is the one of the computer method: each asset
// held on 1 January with its value, every year, so it needs no record of an
// earlier return. A shop that files by the general method (一般方式) hands
// in the rows of the assets of the last year and leaves (ホ) to (ト) empty.
//
// An asset whose life has no rate in the table of the guide (no life, or a
// life over 52 years) stays in the return with its cost; the person enters
// its value by hand (the Tokyo office calculates it in the general method),
// and the totals of the values say that they leave it out.
import type {
  LedgerBooksForm,
  LedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";

import { JP_ASSET_CLASSES } from "./tax-depreciation-jp.ts";
import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";
import {
  booksEraOf,
  dayOfNextYear,
  eraMonth,
  eraYear,
  percentOf,
  returnBox as box,
  returnTextBox as textBox,
  roundDown,
  sumOf,
  type BooksReturnBox,
  type BooksReturnForm,
  type BooksReturnView,
} from "./tax-return.ts";

/** What the return reads of a fixed asset of the books. */
export type AssetReturnAsset = Readonly<
  Pick<
    LedgerFixedAsset,
    | "seq"
    | "name"
    | "classCode"
    | "ruleCode"
    | "acquiredOn"
    | "lifeYears"
    | "retiredOn"
  > & {
    terms: Pick<LedgerFixedAsset["terms"], "cost">;
    asset: Pick<LedgerFixedAsset["asset"], "accountCode">;
  }
>;

/**
 * The kinds of the form, with the asset account of the `jp` chart that each
 * one takes. 建物附属設備 is the fit-out that the shop installed as a tenant
 * (構築物 in the guide). A vehicle on 車両運搬具 pays the car tax, so it is
 * not in the return; a large special vehicle is the rare exception.
 */
const KINDS = [
  { number: 1, nameJa: "構築物", accountCode: "facilities" },
  { number: 2, nameJa: "機械及び装置", accountCode: "machinery" },
  { number: 3, nameJa: "船舶", accountCode: null },
  { number: 4, nameJa: "航空機", accountCode: null },
  { number: 5, nameJa: "車両及び運搬具", accountCode: null },
  { number: 6, nameJa: "工具器具及び備品", accountCode: "tools_and_fixtures" },
] as const;
type Kind = (typeof KINDS)[number];

/** The write-off rules whose assets are not in the return (地方税法施行令 第49条). */
const NOT_IN_RETURN = new Set(["expense", "three_year", "deferred"]);

/**
 * The 減価残存率 table of the guide (page 10, from 別表第15 of
 * 固定資産評価基準): for each useful life, the rate r, then A = 1 − r/2 for
 * an asset of the last year (a half year, whatever its month) and B = 1 − r
 * for each year after, each in thousandths as the guide prints them.
 */
const RESIDUAL_ROWS: readonly (readonly [number, number, number, number])[] = [
  [2, 684, 658, 316],
  [3, 536, 732, 464],
  [4, 438, 781, 562],
  [5, 369, 815, 631],
  [6, 319, 840, 681],
  [7, 280, 860, 720],
  [8, 250, 875, 750],
  [9, 226, 887, 774],
  [10, 206, 897, 794],
  [11, 189, 905, 811],
  [12, 175, 912, 825],
  [13, 162, 919, 838],
  [14, 152, 924, 848],
  [15, 142, 929, 858],
  [16, 134, 933, 866],
  [17, 127, 936, 873],
  [18, 120, 940, 880],
  [19, 114, 943, 886],
  [20, 109, 945, 891],
  [21, 104, 948, 896],
  [22, 99, 950, 901],
  [23, 95, 952, 905],
  [24, 92, 954, 908],
  [25, 88, 956, 912],
  [26, 85, 957, 915],
  [27, 82, 959, 918],
  [28, 79, 960, 921],
  [29, 76, 962, 924],
  [30, 74, 963, 926],
  [31, 72, 964, 928],
  [32, 69, 965, 931],
  [33, 67, 966, 933],
  [34, 66, 967, 934],
  [35, 64, 968, 936],
  [36, 62, 969, 938],
  [37, 60, 970, 940],
  [38, 59, 970, 941],
  [39, 57, 971, 943],
  [40, 56, 972, 944],
  [41, 55, 972, 945],
  [42, 53, 973, 947],
  [43, 52, 974, 948],
  [44, 51, 974, 949],
  [45, 50, 975, 950],
  [46, 49, 975, 951],
  [47, 48, 976, 952],
  [48, 47, 976, 953],
  [49, 46, 977, 954],
  [50, 45, 977, 955],
  [51, 44, 978, 956],
  [52, 43, 978, 957],
];

/** The rows of one page of 種類別明細書. */
const ROWS_PER_PAGE = 20;
/** The longest name that the form takes (the guide, page 14). */
const NAME_LENGTH = 20;

const FORM_CODES: Readonly<Record<LedgerBooksForm, string>> = {
  company: "local_depreciable_assets",
  sole_proprietor: "sole_depreciable_assets",
};
const DETAIL_CODE = "depreciable_assets_detail";
const TAX_CODE = "fixed_asset_tax";

type AssetReturnInputs = Readonly<{
  /** The business year: its first month on the calendar of the business year. */
  year: string;
  form: LedgerBooksForm;
  assets: readonly AssetReturnAsset[];
}>;

/** The value of an asset on 1 January, with the figures behind it. */
type Value = Readonly<{
  amount: number;
  /** The 減価残存率 of the last step, in thousandths. */
  rate: number;
  /** 前年度評価額: the value of the 1 January before, after the floor. */
  previous: number | null;
  floored: boolean;
  formula: string;
}>;

/** One asset of the return. */
type Row = Readonly<{
  asset: AssetReturnAsset;
  kind: Kind;
  /** The life of the asset or of its class; null when neither names one. */
  life: number | null;
  /** The day of the purchase as the guide counts it: a purchase on 1 January counts on 31 December before. */
  boughtOn: string;
  /** The value, or null when the table has no rate for the life: the person enters it by hand. */
  value: Value | null;
}>;

/** What a cell of the return shows when the person enters it by hand. */
const HAND = "（手で記入）";

type Rules = Readonly<{
  dueDay: number;
  exemptLimit: number;
  rate: number;
  floorPercent: number;
  baseUnit: number;
  taxUnit: number;
}>;

/**
 * The calendar year of the return of a business year: the first 1 January
 * after the first day of the year. It is inside the year, or the day after
 * the end of a year from January, so each year has one return and the first
 * year of a new shop has its first one.
 */
function calendarYearOf(year: string): number {
  return Number(year.slice(0, 4)) + 1;
}

function rulesOn(form: LedgerBooksForm, date: string): Rules | undefined {
  const on = (key: string) => {
    const row = taxRuleOn(JP_TAX_RULES_2026, key, date);
    return row !== undefined && row.forms.includes(form)
      ? row.value
      : undefined;
  };
  const values = {
    dueDay: on("local.depreciable_assets.return_due_day"),
    exemptLimit: on("local.depreciable_assets.exempt_base_limit"),
    rate: on("local.depreciable_assets.rate"),
    floorPercent: on("local.depreciable_assets.value_floor_percent"),
    baseUnit: on("local_tax.base_rounding_unit"),
    taxUnit: on("local_tax.amount_rounding_unit"),
  };
  return Object.values(values).some((value) => value === undefined)
    ? undefined
    : (values as Rules);
}

/** The kind of an asset in the return, or undefined when it is not in the return. */
function kindOf(asset: AssetReturnAsset): Kind | undefined {
  if (asset.ruleCode !== null && NOT_IN_RETURN.has(asset.ruleCode))
    return undefined;
  return KINDS.find((kind) => kind.accountCode === asset.asset.accountCode);
}

/** Whether the shop held an asset on 1 January of a year. */
function heldOn(asset: AssetReturnAsset, year: number): boolean {
  const day = `${year}-01-01`;
  return (
    asset.acquiredOn <= day &&
    (asset.retiredOn === null || asset.retiredOn > day)
  );
}

/**
 * The value of an asset on 1 January of `year`: the cost × A for the first
 * 1 January, then the value of the year before × B for each next one, each
 * time to the yen under it (the worked example of the guide, page 11), and
 * each time at least the floor part of the cost (page 10), so 前年度評価額
 * is the value after the floor. The value is null when the life has no row.
 */
function rowOf(
  asset: AssetReturnAsset,
  kind: Kind,
  year: number,
  floorPercent: number,
): Row {
  const life =
    asset.lifeYears ??
    JP_ASSET_CLASSES.find((each) => each.code === asset.classCode)?.years ??
    null;
  const boughtOn = asset.acquiredOn.endsWith("-01-01")
    ? `${Number(asset.acquiredOn.slice(0, 4)) - 1}-12-31`
    : asset.acquiredOn;
  const rates = RESIDUAL_ROWS.find(([years]) => years === life);
  if (rates === undefined) return { asset, kind, life, boughtOn, value: null };
  const [, , half, whole] = rates;
  const years = year - Number(boughtOn.slice(0, 4));
  const cost = asset.terms.cost;
  const floor = Math.floor((cost * floorPercent) / 100);
  let computed = Math.floor((cost * half) / 1000);
  let amount = Math.max(computed, floor);
  let previous: number | null = null;
  for (let step = 2; step <= years; step += 1) {
    previous = amount;
    computed = Math.floor((previous * whole) / 1000);
    amount = Math.max(computed, floor);
  }
  const floored = computed < floor;
  const rate = years === 1 ? half : whole;
  return {
    asset,
    kind,
    life,
    boughtOn,
    value: {
      amount,
      rate,
      previous,
      floored,
      formula: floored
        ? `取得価額×${floorPercent}%（評価額の最低限度）`
        : years === 1
          ? `取得価額×${thousandths(rate)}（前年中の取得、半年分）`
          : `前年度評価額×${thousandths(rate)}（${years}年目）、1円未満切捨て`,
    },
  };
}

/** The value of a row in a total: 0 for a row whose value the person enters. */
function valueOf(row: Row): number {
  return row.value?.amount ?? 0;
}

/** The formula of a total of values, with the note when it leaves out a row. */
function valueTotal(rows: readonly Row[], formula: string): string {
  if (!rows.some((row) => row.value === null)) return formula;
  const note = "評価額を手で記入する資産を含まない";
  return formula === "" ? note : `${formula}。${note}`;
}

function costInputs(assets: readonly AssetReturnAsset[]) {
  return assets
    .slice(0, 12)
    .map((asset) => ({ label: asset.name, amount: asset.terms.cost }));
}

function emptyView(
  year: string,
  state: BooksReturnView["state"],
): BooksReturnView {
  return {
    year,
    kind: "local_tax",
    state,
    reason: state === "out_of_scope" ? "rules_missing" : null,
    forms: [],
    totals: [],
    dueDate: null,
  };
}

/** The decimal form of a rate in thousandths: 929 is 0.929. */
function thousandths(rate: number): string {
  return (rate / 1000).toFixed(3);
}

function detailRowBoxes(row: Row, line: string): BooksReturnBox[] {
  const { asset, value } = row;
  return [
    textBox(`種類-${line}`, "資産の種類", `${row.kind.number}`),
    textBox(`名称-${line}`, "資産の名称等", asset.name.slice(0, NAME_LENGTH)),
    textBox(`数量-${line}`, "数量", "1"),
    textBox(
      `取得年月-${line}`,
      "取得年月",
      booksEraOf(row.boughtOn) === undefined ? HAND : eraMonth(row.boughtOn),
    ),
    box(`イ-${line}`, "取得価額", asset.terms.cost),
    textBox(
      `耐用年数-${line}`,
      "耐用年数",
      row.life === null ? HAND : `${row.life}`,
    ),
    ...(value === null
      ? [
          textBox(`減価残存率-${line}`, "減価残存率", HAND),
          textBox(`ロ-${line}`, "価額", HAND),
          textBox(`課税標準額-${line}`, "課税標準額", HAND),
        ]
      : [
          textBox(`減価残存率-${line}`, "減価残存率", thousandths(value.rate)),
          box(`ロ-${line}`, "価額", value.amount, value.formula, {
            inputs: [
              { label: "取得価額", amount: asset.terms.cost },
              ...(value.previous === null
                ? []
                : [{ label: "前年度評価額", amount: value.previous }]),
            ],
            ruleKey: value.floored
              ? "local.depreciable_assets.value_floor_percent"
              : null,
          }),
          box(`課税標準額-${line}`, "課税標準額", value.amount, "価額（ロ）"),
        ]),
  ];
}

/** 種類別明細書（増加資産・全資産用）: one form for each page of 20 rows. */
function detailForms(rows: readonly Row[], era: string): BooksReturnForm[] {
  const pages = Math.ceil(rows.length / ROWS_PER_PAGE);
  return Array.from({ length: pages }, (_, index) => {
    const page = rows.slice(index * ROWS_PER_PAGE, (index + 1) * ROWS_PER_PAGE);
    return {
      code: DETAIL_CODE,
      numberJa: "第二十六号様式別表一",
      nameJa: "種類別明細書（増加資産・全資産用）",
      boxes: [
        textBox("年度", "年度", era),
        textBox("枚目", "枚のうち枚目", `${pages}枚のうち${index + 1}枚目`),
        ...page.flatMap((row, line) =>
          detailRowBoxes(row, String(line + 1).padStart(2, "0")),
        ),
        box(
          "イ-小計",
          "取得価額 小計",
          sumOf(page, (row) => row.asset.terms.cost),
        ),
        box("ロ-小計", "価額 小計", sumOf(page, valueOf), valueTotal(page, "")),
        box(
          "課税標準額-小計",
          "課税標準額 小計",
          sumOf(page, valueOf),
          valueTotal(page, ""),
        ),
      ],
    };
  });
}

type KindColumns = Readonly<{
  number: number;
  nameJa: string;
  before: readonly AssetReturnAsset[];
  retired: readonly AssetReturnAsset[];
  bought: readonly AssetReturnAsset[];
  rows: readonly Row[];
}>;

/**
 * The row of one kind on 第二十六号様式, or of 7 合計. `base` is the tax
 * base of 7 合計, which drops the yen under the unit; a kind has the sum of
 * its rows.
 */
function kindBoxes(
  columns: KindColumns,
  base: Readonly<{ amount: number; unit: number }> | null,
): BooksReturnBox[] {
  const { number, nameJa, rows } = columns;
  const id = (column: string) => `${number}${column}`;
  const name = (column: string) => `${nameJa} ${column}`;
  const cost = (assets: readonly AssetReturnAsset[]) =>
    sumOf(assets, (asset) => asset.terms.cost);
  const before = cost(columns.before);
  const retired = cost(columns.retired);
  const bought = cost(columns.bought);
  const value = sumOf(rows, valueOf);
  return [
    box(
      id("イ"),
      name("取得価額 前年前に取得したもの（イ）"),
      before,
      "前年の1月1日に持っていた資産の取得価額",
      { inputs: costInputs(columns.before) },
    ),
    box(
      id("ロ"),
      name("取得価額 前年中に減少したもの（ロ）"),
      retired,
      "（イ）のうち前年中に除却した資産の取得価額",
      { inputs: costInputs(columns.retired) },
    ),
    box(
      id("ハ"),
      name("取得価額 前年中に取得したもの（ハ）"),
      bought,
      "前年中に取得し、1月1日に持っている資産の取得価額",
      { inputs: costInputs(columns.bought) },
    ),
    box(
      id("ニ"),
      name("取得価額 計（ニ）"),
      before - retired + bought,
      "（イ）−（ロ）＋（ハ）",
      {
        inputs: [
          { label: "（イ）", amount: before },
          { label: "（ロ）", amount: retired },
          { label: "（ハ）", amount: bought },
        ],
      },
    ),
    box(
      id("ホ"),
      name("評価額（ホ）"),
      value,
      valueTotal(rows, "種類別明細書の価額（ロ）の計"),
    ),
    box(id("ヘ"), name("決定価格（ヘ）"), value, "評価額（ホ）"),
    base === null
      ? box(
          id("ト"),
          name("課税標準額（ト）"),
          value,
          valueTotal(rows, "種類別明細書の課税標準額の計"),
        )
      : box(
          id("ト"),
          name("課税標準額（ト）"),
          base.amount,
          valueTotal(
            rows,
            `1〜6の課税標準額の計、${base.unit.toLocaleString("en-US")}円未満切捨て`,
          ),
          {
            inputs: [{ label: "1〜6の課税標準額の計", amount: value }],
            ruleKey: "local_tax.base_rounding_unit",
          },
        ),
    textBox(id("件数"), name("件数"), `${rows.length}`),
  ];
}

/**
 * The return of depreciable assets of the calendar year that a business
 * year gives: the assets held on 1 January, with the totals by kind, the
 * value of each asset and the fixed asset tax that the city calculates. A
 * shop with no asset of the return needs none.
 */
export function assetReturn(inputs: AssetReturnInputs): BooksReturnView {
  const calendarYear = calendarYearOf(inputs.year);
  const rules = rulesOn(inputs.form, `${calendarYear}-01-01`);
  if (rules === undefined) return emptyView(inputs.year, "out_of_scope");
  const inReturn = inputs.assets.flatMap((asset) => {
    const kind = kindOf(asset);
    return kind === undefined ? [] : [{ asset, kind }];
  });
  const before = inReturn.filter(({ asset }) =>
    heldOn(asset, calendarYear - 1),
  );
  const held = inReturn
    .filter(({ asset }) => heldOn(asset, calendarYear))
    .sort(
      (left, right) =>
        left.kind.number - right.kind.number ||
        left.asset.acquiredOn.localeCompare(right.asset.acquiredOn) ||
        left.asset.seq - right.asset.seq,
    );
  if (before.length === 0 && held.length === 0)
    return emptyView(inputs.year, "not_needed");
  const rows = held.map(({ asset, kind }) =>
    rowOf(asset, kind, calendarYear, rules.floorPercent),
  );
  const hand = rows.filter((row) => row.value === null);
  const startOfLastYear = `${calendarYear - 1}-01-01`;
  const columnsOf = (
    number: number,
    nameJa: string,
    accepts: (kind: Kind) => boolean,
  ): KindColumns => ({
    number,
    nameJa,
    before: before
      .filter(({ kind }) => accepts(kind))
      .map(({ asset }) => asset),
    retired: before
      .filter(
        ({ asset, kind }) => accepts(kind) && !heldOn(asset, calendarYear),
      )
      .map(({ asset }) => asset),
    bought: held
      .filter(
        ({ asset, kind }) =>
          accepts(kind) && asset.acquiredOn > startOfLastYear,
      )
      .map(({ asset }) => asset),
    rows: rows.filter((row) => accepts(row.kind)),
  });
  const base = roundDown(sumOf(rows, valueOf), rules.baseUnit);
  const tax =
    base < rules.exemptLimit
      ? 0
      : roundDown(percentOf(base, rules.rate), rules.taxUnit);
  const era = `${eraYear(`${calendarYear}-01-01`)}度`;
  const methods = (
    [
      ["declining_balance", "定率法"],
      ["straight_line", "定額法"],
    ] as const
  )
    .filter(([rule]) => rows.some((row) => row.asset.ruleCode === rule))
    .map(([, name]) => name);
  const main: BooksReturnForm = {
    code: FORM_CODES[inputs.form],
    numberJa: "第二十六号様式",
    nameJa: "償却資産申告書（償却資産課税台帳）",
    boxes: [
      textBox("年度", "年度", era),
      ...KINDS.flatMap((kind) =>
        kindBoxes(
          columnsOf(kind.number, kind.nameJa, (each) => each === kind),
          null,
        ),
      ),
      ...kindBoxes(
        columnsOf(7, "合計", () => true),
        { amount: base, unit: rules.baseUnit },
      ),
      ...(methods.length === 0
        ? []
        : [textBox("13", "税務会計上の償却方法", methods.join("・"))]),
      box(
        "税額",
        "税額（見込額）",
        tax,
        valueTotal(
          rows,
          `課税標準額（7ト）×${rules.rate}%、${rules.taxUnit}円未満切捨て。${rules.exemptLimit / 10_000}万円未満は課税されない（免税点）`,
        ),
        {
          inputs: [{ label: "課税標準額（7ト）", amount: base }],
          ruleKey: "local.depreciable_assets.rate",
        },
      ),
      ...hand.map((row, index) =>
        textBox(
          `手入力-${index + 1}`,
          "評価額を手で記入する資産",
          `${row.asset.name}：${row.life === null ? "耐用年数がない" : `耐用年数${row.life}年は減価残存率表にない`}`,
        ),
      ),
    ],
  };
  return {
    year: inputs.year,
    kind: "local_tax",
    state: "ready",
    reason: null,
    forms: [main, ...detailForms(rows, era)],
    totals: [
      {
        code: TAX_CODE,
        nameJa: "固定資産税（償却資産）の見込額",
        nameEn: "Fixed asset tax on the depreciable assets, estimated",
        amount: tax,
      },
    ],
    dueDate: dayOfNextYear(`${calendarYear - 1}-12`, rules.dueDay),
  };
}
