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

const KINDS = [
  { number: 1, nameJa: "構築物", accountCode: "facilities" },
  { number: 2, nameJa: "機械及び装置", accountCode: "machinery" },
  { number: 3, nameJa: "船舶", accountCode: null },
  { number: 4, nameJa: "航空機", accountCode: null },
  { number: 5, nameJa: "車両及び運搬具", accountCode: null },
  { number: 6, nameJa: "工具器具及び備品", accountCode: "tools_and_fixtures" },
] as const;
type Kind = (typeof KINDS)[number];

const NOT_IN_RETURN = new Set(["expense", "three_year", "deferred"]);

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

const ROWS_PER_PAGE = 20;
const NAME_LENGTH = 20;

const FORM_CODES: Readonly<Record<LedgerBooksForm, string>> = {
  company: "local_depreciable_assets",
  sole_proprietor: "sole_depreciable_assets",
};
const DETAIL_CODE = "depreciable_assets_detail";
const TAX_CODE = "fixed_asset_tax";

type AssetReturnInputs = Readonly<{
  year: string;
  form: LedgerBooksForm;
  assets: readonly AssetReturnAsset[];
}>;

type Value = Readonly<{
  amount: number;
  rate: number;
  previous: number | null;
  floored: boolean;
  formula: string;
}>;

type Row = Readonly<{
  asset: AssetReturnAsset;
  kind: Kind;
  life: number | null;
  boughtOn: string;
  value: Value | null;
}>;

const HAND = "（手で記入）";

type Rules = Readonly<{
  dueDay: number;
  exemptLimit: number;
  rate: number;
  floorPercent: number;
  baseUnit: number;
  taxUnit: number;
}>;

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

function kindOf(asset: AssetReturnAsset): Kind | undefined {
  if (asset.ruleCode !== null && NOT_IN_RETURN.has(asset.ruleCode))
    return undefined;
  return KINDS.find((kind) => kind.accountCode === asset.asset.accountCode);
}

function heldOn(asset: AssetReturnAsset, year: number): boolean {
  const day = `${year}-01-01`;
  return (
    asset.acquiredOn <= day &&
    (asset.retiredOn === null || asset.retiredOn > day)
  );
}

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

function valueOf(row: Row): number {
  return row.value?.amount ?? 0;
}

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
