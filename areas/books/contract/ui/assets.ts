// The fixed assets of the Books page (Plan 113 phase 2): the ways that the
// law lets the cost of one asset become an expense, each with its yen effect
// in the year of first use, the largest first. The engine keeps an asset
// with the terms of its write-off and knows no tax rule; this file reads
// each limit and each rate from the rule table and gives the engine those
// terms. The server and the page call the same function, so the choice that
// a person sees is the choice that the server accepts.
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

/**
 * The write-off rules, by the codes of the choice `assets.write_off` of the
 * rule table, and `deferred` for founding and opening costs.
 */
export const BOOKS_ASSET_RULES = [
  "expense",
  "small_company",
  "three_year",
  "declining_balance",
  "straight_line",
  "deferred",
] as const;
export type BooksAssetRule = (typeof BOOKS_ASSET_RULES)[number];

/** Founding and opening costs: deferred assets, not a class of the life table. */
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

/** The account of the write-off expense (減価償却費). */
export const BOOKS_DEPRECIATION_ACCOUNT = "depreciation";
/** The account that takes the write-off of an ordinary asset (減価償却累計額). */
const BOOKS_ACCUMULATED_ACCOUNT = "accumulated_depreciation";
/** The account of the assets that go in three equal years (一括償却資産). */
const BOOKS_THREE_YEAR_ACCOUNT = "lump_sum_assets";
/** The account of the loss of an asset that left the shop (固定資産除却損). */
export const BOOKS_RETIREMENT_LOSS_ACCOUNT = "asset_retirement_loss";

/** The asset account of a class in the `jp` chart, or undefined. */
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

/** The asset accounts of the `jp` chart that a purchase can debit. */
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

/**
 * One way to write an asset off. `terms` and the two accounts are what the
 * engine keeps; they are null for `expense`, which adds no asset: the cost
 * stays an expense of the year. `firstYear` is the write-off of the year of
 * first use, the yen effect of the choice.
 */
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
  /** The day that the shop got the asset, and the first day of its use. */
  acquiredOn: string;
  inUseOn: string;
  /** The business year of the first use. */
  year: LedgerBusinessYear;
  /** The cost of the assets of the small-company rule in that year so far. */
  smallAssetTotal: number;
}>;

/**
 * The value of a row of the rule table on the date that the key compares
 * with: the day that the shop got the asset, or the start of the business
 * year of its first use. Undefined when no row holds on that date.
 */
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

/**
 * The business year of the first use of an asset in the books: the year of
 * that day, or the first year of the books for an asset from before them.
 */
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

/**
 * The limit of the small-company rule in a business year: the yearly total
 * for 12 months times the months of the year over 12 (租税特別措置法 第67条の5).
 */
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

/**
 * The ways to write one asset off that the law allows, the largest
 * write-off of the first year first: the default is the first one. A
 * person can choose a later one. An empty list means that the class is not
 * known.
 */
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
      // A sole proprietor writes off by the straight line unless the tax
      // office has a notice of another method (phase 9).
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
            // A life of 2 years has a rate of 1.000 and no 改定償却率 or
            // 保証率 (別表第十): the test of the guarantee never applies, so
            // the revised rate is the rate and the guarantee is 0.
            revisedRatePerMille: Math.round(
              (rates.revisedRate ?? rates.decliningBalance) * 1000,
            ),
            guaranteePer100k: Math.round((rates.guaranteeRate ?? 0) * 100_000),
          }),
        );
    }
  }
  // A stable sort: the order above breaks a tie.
  return options
    .map((each, index) => ({ each, index }))
    .sort(
      (left, right) =>
        right.each.firstYear - left.each.firstYear || left.index - right.index,
    )
    .map(({ each }) => each);
}

/**
 * A new asset from the page or the agent's card. `sourceEntryId` is the
 * entry that bought it; `fromAccountCode` is the account that the entry
 * debited when it is not the asset account of the rule: Books then moves the
 * cost with one entry.
 */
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

/** The end of the use of an asset: the rest of its value is a loss. */
const booksAssetRetireRequestSchema = StrictObject({
  date: ledgerDateSchema,
});
export const parseBooksAssetRetireRequest = recordParser(
  booksAssetRetireRequestSchema,
  "books.asset_retire_request",
);

/**
 * The write-off of a business year. With no amount, each asset takes its
 * limit; an amount under the limit posts less, for a rule that lets the
 * shop choose.
 */
const booksWriteOffRequestSchema = StrictObject({
  amounts: Type.Optional(
    Type.Array(
      StrictObject({
        assetId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
        amount: Type.Integer({ minimum: 0 }),
      }),
      { maxItems: 500 },
    ),
  ),
});
export const parseBooksWriteOffRequest = recordParser(
  booksWriteOffRequestSchema,
  "books.write_off_request",
);

const booksWriteOffResultSchema = StrictObject({
  year: ledgerMonthSchema,
  /** The entries that this post wrote, and those in the books already. */
  posted: Type.Integer({ minimum: 0 }),
  inBooks: Type.Integer({ minimum: 0 }),
});
export type BooksWriteOffResult = Static<typeof booksWriteOffResultSchema>;
export const parseBooksWriteOffResult = recordParser(
  booksWriteOffResultSchema,
  "books.write_off_result",
);

/** One asset of the Assets sheet with its write-off in the year of the sheet. */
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
  /** Null for an asset that is not in use yet in the year of the sheet. */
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

/**
 * The Assets sheet of one business year: the assets, the purchases on an
 * asset account that no asset names yet, and the room of the small-company
 * rule in the year.
 */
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
