import { Type, type Static } from "typebox";

import {
  PositiveInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerDepreciationRows,
  ledgerDepreciationTermsOf,
  ledgerMonthSchema,
  ledgerBusinessStart,
  ledgerBusinessYear,
  type AddLedgerFixedAsset,
  type LedgerBooks,
  type LedgerBooksForm,
  type LedgerBusinessYear,
} from "@kiji-kinetics/ledger-contracts";

import {
  JP_ASSET_CLASSES,
  JP_DEPRECIATION_RATES,
} from "./tax-depreciation-jp.ts";
import { JP_TAX_RULES_2026 } from "./tax-rules-jp-2026.ts";
import { taxRuleOn } from "./tax-rules.ts";

export const BOOKS_ASSET_RULES = [
  "expense",
  "small_company",
  "three_year",
  "declining_balance",
  "straight_line",
  "deferred",
] as const;
export type BooksAssetRule = (typeof BOOKS_ASSET_RULES)[number];

export const BOOKS_DEFERRED_CLASSES = [
  {
    code: "deferred_founding",
    nameJa: "創立費",
    nameEn: "Founding costs",
    accountCode: "founding_costs",
    forms: ["company"],
  },
  {
    code: "deferred_opening",
    nameJa: "開業費",
    nameEn: "Opening costs",
    accountCode: "opening_costs",
    forms: ["company", "sole_proprietor"],
  },
] as const satisfies readonly Readonly<{
  code: string;
  nameJa: string;
  nameEn: string;
  accountCode: string;
  forms: readonly LedgerBooksForm[];
}>[];

export const BOOKS_DEPRECIATION_ACCOUNT = "depreciation";
const BOOKS_ACCUMULATED_ACCOUNT = "accumulated_depreciation";
const BOOKS_THREE_YEAR_ACCOUNT = "lump_sum_assets";
export const BOOKS_RETIREMENT_LOSS_ACCOUNT = "asset_retirement_loss";

function booksAssetAccount(classCode: string): string | undefined {
  const deferred = BOOKS_DEFERRED_CLASSES.find(
    (each) => each.code === classCode,
  );
  if (deferred !== undefined) return deferred.accountCode;
  if (!JP_ASSET_CLASSES.some((each) => each.code === classCode))
    return undefined;
  return classCode.startsWith("machinery_")
    ? "machinery"
    : classCode.startsWith("fixture_")
      ? "facilities"
      : "tools_and_fixtures";
}

export const BOOKS_ASSET_ACCOUNTS = [
  "facilities",
  "machinery",
  "vehicles",
  "tools_and_fixtures",
  BOOKS_THREE_YEAR_ACCOUNT,
  "software",
  "founding_costs",
  "opening_costs",
] as const;

export type BooksAssetOption = Readonly<{
  rule: BooksAssetRule;
  firstYear: number;
  lifeYears: number | null;
  assetAccountCode: string | null;
  creditAccountCode: string | null;
  terms: AddLedgerFixedAsset["terms"] | null;
}>;

type AssetFacts = Readonly<{
  form: LedgerBooksForm;
  classCode: string;
  cost: number;
  acquiredOn: string;
  inUseOn: string;
  year: LedgerBusinessYear;
  smallAssetTotal: number;
}>;

function ruleValue(key: string, facts: AssetFacts): number | undefined {
  const dateOf = JP_TAX_RULES_2026.find((each) => each.key === key)?.dateOf;
  const row = taxRuleOn(
    JP_TAX_RULES_2026,
    key,
    dateOf === "event"
      ? facts.acquiredOn
      : `${ledgerBusinessStart(facts.year)}-01`,
  );
  return row !== undefined && row.forms.includes(facts.form)
    ? row.value
    : undefined;
}

export function booksAssetUseYear(
  books: Pick<LedgerBooks, "businessYearStartMonth" | "firstMonth">,
  inUseOn: string,
): LedgerBusinessYear {
  const month = inUseOn.slice(0, 7);
  return ledgerBusinessYear(
    books,
    month < books.firstMonth ? books.firstMonth : month,
  );
}

export function booksSmallAssetLimit(
  form: LedgerBooksForm,
  year: LedgerBusinessYear,
): number | undefined {
  const row = taxRuleOn(
    JP_TAX_RULES_2026,
    "assets.small_company.yearly_total_limit",
    `${ledgerBusinessStart(year)}-01`,
  );
  return row !== undefined && row.forms.includes(form)
    ? Math.floor((row.value * year.months) / 12)
    : undefined;
}

export function booksAssetOptions(facts: AssetFacts): BooksAssetOption[] {
  const assetAccountCode = booksAssetAccount(facts.classCode);
  if (assetAccountCode === undefined) return [];
  const { cost, inUseOn, year } = facts;
  const option = (
    rule: BooksAssetRule,
    lifeYears: number | null,
    accounts: Readonly<{ asset: string; credit: string }>,
    terms: AddLedgerFixedAsset["terms"],
  ): BooksAssetOption => ({
    rule,
    firstYear:
      ledgerDepreciationRows(ledgerDepreciationTermsOf(terms), [
        { ...year, posted: null },
      ])[0]?.limit ?? 0,
    lifeYears,
    assetAccountCode: accounts.asset,
    creditAccountCode: accounts.credit,
    terms,
  });
  const direct = { asset: assetAccountCode, credit: assetAccountCode };
  if (BOOKS_DEFERRED_CLASSES.some((each) => each.code === facts.classCode))
    return ruleValue("assets.deferred.free_write_off", facts) === undefined
      ? []
      : [
          option("deferred", null, direct, {
            method: "immediate",
            cost,
            inUseOn,
          }),
        ];
  const options: BooksAssetOption[] = [];
  const expenseLimit = ruleValue("assets.expense.cost_limit", facts);
  if (expenseLimit !== undefined && cost < expenseLimit)
    options.push({
      rule: "expense",
      firstYear: cost,
      lifeYears: null,
      assetAccountCode: null,
      creditAccountCode: null,
      terms: null,
    });
  const smallLimit = ruleValue("assets.small_company.cost_limit", facts);
  const smallTotal = booksSmallAssetLimit(facts.form, year);
  if (
    smallLimit !== undefined &&
    smallTotal !== undefined &&
    cost < smallLimit &&
    facts.smallAssetTotal + cost <= smallTotal
  )
    options.push(
      option("small_company", null, direct, {
        method: "immediate",
        cost,
        inUseOn,
      }),
    );
  const threeYearLimit = ruleValue("assets.three_year.cost_limit", facts);
  const threeYears = ruleValue("assets.three_year.years", facts);
  if (
    threeYearLimit !== undefined &&
    threeYears !== undefined &&
    cost < threeYearLimit
  )
    options.push(
      option(
        "three_year",
        threeYears,
        { asset: BOOKS_THREE_YEAR_ACCOUNT, credit: BOOKS_THREE_YEAR_ACCOUNT },
        { method: "equal_months", cost, inUseOn, months: threeYears * 12 },
      ),
    );
  const assetClass = JP_ASSET_CLASSES.find(
    (each) => each.code === facts.classCode,
  );
  const rates = JP_DEPRECIATION_RATES.find(
    (each) => each.years === assetClass?.years,
  );
  const residual = ruleValue("assets.depreciation.last_book_value", facts);
  const decimals = ruleValue("assets.short_year.rate_decimals", facts);
  if (
    assetClass !== undefined &&
    rates !== undefined &&
    residual !== undefined
  ) {
    const shared = {
      cost,
      inUseOn,
      residual,
      ...(decimals === undefined ? {} : { shortYearRateDecimals: decimals }),
    };
    const accounts = {
      asset: assetAccountCode,
      credit: BOOKS_ACCUMULATED_ACCOUNT,
    };
    for (const method of assetClass.methods) {
      if (method === "declining_balance" && facts.form !== "company") continue;
      if (method === "straight_line")
        options.push(
          option("straight_line", assetClass.years, accounts, {
            ...shared,
            method,
            ratePerMille: Math.round(rates.straightLine * 1000),
          }),
        );
      else
        options.push(
          option("declining_balance", assetClass.years, accounts, {
            ...shared,
            method,
            ratePerMille: Math.round(rates.decliningBalance * 1000),
            revisedRatePerMille: Math.round(
              (rates.revisedRate ?? rates.decliningBalance) * 1000,
            ),
            guaranteePer100k: Math.round((rates.guaranteeRate ?? 0) * 100_000),
          }),
        );
    }
  }
  return options
    .map((each, index) => ({ each, index }))
    .sort(
      (left, right) =>
        right.each.firstYear - left.each.firstYear || left.index - right.index,
    )
    .map(({ each }) => each);
}

const booksAssetRequestSchema = StrictObject({
  name: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  classCode: ledgerCodeSchema,
  rule: literalUnion(BOOKS_ASSET_RULES),
  cost: PositiveInteger,
  acquiredOn: ledgerDateSchema,
  inUseOn: ledgerDateSchema,
  sourceEntryId: Type.Optional(
    textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  ),
  fromAccountCode: Type.Optional(ledgerCodeSchema),
});
export type BooksAssetRequest = Static<typeof booksAssetRequestSchema>;
export const parseBooksAssetRequest = recordParser(
  booksAssetRequestSchema,
  "books.asset_request",
);

const booksWriteOffResultSchema = StrictObject({
  year: ledgerMonthSchema,
  posted: Type.Integer({ minimum: 0 }),
  inBooks: Type.Integer({ minimum: 0 }),
});
export type BooksWriteOffResult = Static<typeof booksWriteOffResultSchema>;
export const parseBooksWriteOffResult = recordParser(
  booksWriteOffResultSchema,
  "books.write_off_result",
);

const booksAssetRowSchema = StrictObject({
  assetId: Type.String(),
  name: Type.String(),
  classCode: Type.Union([Type.String(), Type.Null()]),
  rule: Type.Union([literalUnion(BOOKS_ASSET_RULES), Type.Null()]),
  acquiredOn: ledgerDateSchema,
  inUseOn: ledgerDateSchema,
  cost: PositiveInteger,
  lifeYears: Type.Union([Type.Integer(), Type.Null()]),
  state: literalUnion(["in_use", "retired"] as const),
  retiredOn: Type.Union([ledgerDateSchema, Type.Null()]),
  writeOff: Type.Union([
    StrictObject({
      openingBookValue: Type.Integer(),
      limit: Type.Integer({ minimum: 0 }),
      posted: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
      entryId: Type.Union([Type.String(), Type.Null()]),
      closingBookValue: Type.Integer(),
    }),
    Type.Null(),
  ]),
});
export type BooksAssetRow = Static<typeof booksAssetRowSchema>;

const booksAssetsViewSchema = StrictObject({
  form: literalUnion(["company", "sole_proprietor"] as const),
  year: StrictObject({
    year: ledgerMonthSchema,
    firstMonth: ledgerMonthSchema,
    lastMonth: ledgerMonthSchema,
    months: Type.Integer({ minimum: 1, maximum: 12 }),
    state: literalUnion(["open", "closed"] as const),
    ended: Type.Boolean(),
  }),
  assets: Type.Array(booksAssetRowSchema),
  purchases: Type.Array(
    StrictObject({
      entryId: Type.String(),
      bookDate: ledgerDateSchema,
      memo: Type.String(),
      counterparty: Type.String(),
      accountCode: Type.String(),
      amount: PositiveInteger,
    }),
  ),
  smallAssetTotal: Type.Integer({ minimum: 0 }),
  smallAssetLimit: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
});
export type BooksAssetsView = Static<typeof booksAssetsViewSchema>;
export const parseBooksAssetsView = recordParser(
  booksAssetsViewSchema,
  "books.assets_view",
);
