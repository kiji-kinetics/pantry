// The fixed assets of the books (Plan 113 phase 2; migration step 10). A
// fixed asset is a thing that the shop uses for more than a year: an oven, a
// mixer, the fit-out. The books keep its cost and the terms of its
// write-off, and the post of a business year posts one entry for each
// asset, with the source `fixed_asset` and `<asset id>.<year>`, so a second
// post of the year writes nothing. The engine knows no tax rule: the method
// and each rate are data of the asset. The limit of a year is one function
// of the terms and of the amounts that the earlier years posted, so the
// engine and an app calculate the same number.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

import type { LedgerLineInput } from "./requests.ts";
import {
  LEDGER_DEPRECIATION_METHODS,
  ledgerActorSchema,
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerEntrySchema,
  ledgerFixedAssetSchema,
  ledgerMonthSchema,
  type LedgerDepreciationTerms,
} from "./records.ts";
import { ledgerMonthCount, type LedgerBusinessYear } from "./years.ts";

/** The source kind of the write-off entry of an asset in a business year. */
export const LEDGER_FIXED_ASSET_SOURCE = "fixed_asset";
/** The source kind of the entry that takes an asset out of the books. */
export const LEDGER_FIXED_ASSET_RETIRE_SOURCE = "fixed_asset_retire";
/** The source kind of the entry that moves the cost of a new asset onto it. */
export const LEDGER_FIXED_ASSET_TRANSFER_SOURCE = "fixed_asset_transfer";

export type LedgerFixedAsset = Static<typeof ledgerFixedAssetSchema>;
export const parseLedgerFixedAsset = recordParser(
  ledgerFixedAssetSchema,
  "ledger.fixed_asset",
);

const ledgerFixedAssetListSchema = StrictObject({
  fixedAssets: Type.Array(ledgerFixedAssetSchema),
});
export const parseLedgerFixedAssetList = recordParser(
  ledgerFixedAssetListSchema,
  "ledger.fixed_assets",
);

const requestKeySchema = textLimit(
  Type.String({
    minLength: 8,
    maxLength: 128,
    pattern: "^[A-Za-z0-9_.:-]+$",
  }),
);
const accountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Optional(ledgerCodeSchema),
});
const perMilleSchema = Type.Integer({ minimum: 1, maximum: 1000 });

/**
 * A new fixed asset. The key makes a repeat answer the first asset; a
 * different request under the key is refused. A term that the method does
 * not use is absent.
 */
const addLedgerFixedAssetSchema = StrictObject({
  requestKey: requestKeySchema,
  name: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  classCode: Type.Optional(ledgerCodeSchema),
  ruleCode: Type.Optional(ledgerCodeSchema),
  acquiredOn: ledgerDateSchema,
  lifeYears: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  terms: StrictObject({
    method: literalUnion(LEDGER_DEPRECIATION_METHODS),
    cost: PositiveInteger,
    inUseOn: ledgerDateSchema,
    ratePerMille: Type.Optional(perMilleSchema),
    revisedRatePerMille: Type.Optional(perMilleSchema),
    guaranteePer100k: Type.Optional(
      Type.Integer({ minimum: 0, maximum: 100_000 }),
    ),
    months: Type.Optional(Type.Integer({ minimum: 1, maximum: 600 })),
    residual: Type.Optional(NonNegativeInteger),
    shortYearRateDecimals: Type.Optional(
      Type.Integer({ minimum: 3, maximum: 6 }),
    ),
    openingAccumulated: Type.Optional(NonNegativeInteger),
    openingRevisedBase: Type.Optional(PositiveInteger),
  }),
  asset: accountSchema,
  expense: accountSchema,
  credit: accountSchema,
  sourceEntryId: Type.Optional(
    textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  ),
  documentIds: Type.Optional(
    Type.Array(textLimit(Type.String({ minLength: 1, maxLength: 64 })), {
      maxItems: 5,
    }),
  ),
  /**
   * The account that holds the cost now, such as the expense account of a
   * purchase: in the same transaction as the add, one entry on the day of
   * the purchase moves the cost from it to the asset account.
   */
  transfer: Type.Optional(
    StrictObject({
      from: accountSchema,
      taxCategory: Type.Optional(ledgerCodeSchema),
    }),
  ),
  actor: ledgerActorSchema,
});
export type AddLedgerFixedAsset = Static<typeof addLedgerFixedAssetSchema>;
export const parseAddLedgerFixedAsset = recordParser(
  addLedgerFixedAssetSchema,
  "ledger.add_fixed_asset",
);

/** The terms of a request with each absent term as null or zero. */
export function ledgerDepreciationTermsOf(
  terms: AddLedgerFixedAsset["terms"],
): LedgerDepreciationTerms {
  return {
    method: terms.method,
    cost: terms.cost,
    inUseOn: terms.inUseOn,
    ratePerMille: terms.ratePerMille ?? null,
    revisedRatePerMille: terms.revisedRatePerMille ?? null,
    guaranteePer100k: terms.guaranteePer100k ?? null,
    months: terms.months ?? null,
    residual: terms.residual ?? 0,
    shortYearRateDecimals: terms.shortYearRateDecimals ?? null,
    openingAccumulated: terms.openingAccumulated ?? 0,
    ...(terms.openingRevisedBase === undefined
      ? {}
      : { openingRevisedBase: terms.openingRevisedBase }),
  };
}

/** The fault of the terms of a write-off, or undefined. */
export function ledgerDepreciationTermsFault(
  terms: LedgerDepreciationTerms,
): string | undefined {
  if (terms.residual >= terms.cost)
    return "The value that stays is not under the cost";
  if (terms.openingAccumulated > terms.cost - terms.residual)
    return "The write-off before the books is more than the cost allows";
  if (
    terms.openingRevisedBase !== undefined &&
    (terms.method !== "declining_balance" ||
      terms.openingRevisedBase > terms.cost ||
      terms.openingRevisedBase < terms.cost - terms.openingAccumulated)
  )
    return "A revised base before the books needs a declining balance, and it is between the book value and the cost";
  switch (terms.method) {
    case "straight_line":
      return terms.ratePerMille === null
        ? "A straight line needs its rate"
        : undefined;
    case "declining_balance":
      return terms.ratePerMille === null ||
        terms.revisedRatePerMille === null ||
        terms.guaranteePer100k === null
        ? "A declining balance needs its rate, its revised rate and its guarantee rate"
        : undefined;
    case "equal_months":
      return terms.months === null
        ? "Equal months need the count of the months"
        : undefined;
    case "immediate":
      return undefined;
  }
}

/**
 * The end of the use of an asset: the entry of `date` moves the rest of its
 * book value to the loss account, and the asset takes no write-off from the
 * business year of that date on.
 */
const retireLedgerFixedAssetSchema = StrictObject({
  date: ledgerDateSchema,
  loss: accountSchema,
  memo: Type.Optional(textLimit(Type.String({ minLength: 1, maxLength: 200 }))),
  actor: ledgerActorSchema,
});
export type RetireLedgerFixedAsset = Static<
  typeof retireLedgerFixedAssetSchema
>;
export const parseRetireLedgerFixedAsset = recordParser(
  retireLedgerFixedAssetSchema,
  "ledger.retire_fixed_asset",
);

/**
 * The post of the write-off of a business year. With no amount, an asset
 * takes its limit. An amount under the limit posts less; an amount of 0
 * posts nothing for that asset; an amount above the limit is refused.
 */
const postLedgerDepreciationSchema = StrictObject({
  actor: ledgerActorSchema,
  amounts: Type.Optional(
    Type.Array(
      StrictObject({ assetId: Type.String(), amount: NonNegativeInteger }),
      { maxItems: 500 },
    ),
  ),
});
export type PostLedgerDepreciation = Static<
  typeof postLedgerDepreciationSchema
>;
export const parsePostLedgerDepreciation = recordParser(
  postLedgerDepreciationSchema,
  "ledger.post_depreciation",
);

/** The write-off entries of a year, new or posted before, and the count of the new ones. */
const ledgerDepreciationPostSchema = StrictObject({
  year: ledgerMonthSchema,
  entries: Type.Array(
    StrictObject({ assetId: Type.String(), entry: ledgerEntrySchema }),
  ),
  posted: NonNegativeInteger,
});
export type LedgerDepreciationPost = Static<
  typeof ledgerDepreciationPostSchema
>;
export const parseLedgerDepreciationPost = recordParser(
  ledgerDepreciationPostSchema,
  "ledger.depreciation_post",
);

/**
 * The write-off of one asset in one business year, with each figure of its
 * calculation. `rateNumerator` over `rateDenominator` is the rate of the
 * year, after the rule of a short year. `adjustedAmount` and
 * `guaranteeAmount` are the two sides of the test of a declining balance;
 * `revisedBase` is the book value that each revised year starts from.
 * `posted` is the sum of the live write-off entries of the year, or null.
 */
const ledgerDepreciationRowSchema = StrictObject({
  year: ledgerMonthSchema,
  yearMonths: Type.Integer({ minimum: 1, maximum: 12 }),
  useMonths: Type.Integer({ minimum: 1, maximum: 12 }),
  openingBookValue: NonNegativeInteger,
  rateNumerator: Type.Union([NonNegativeInteger, Type.Null()]),
  rateDenominator: Type.Union([PositiveInteger, Type.Null()]),
  adjustedAmount: Type.Union([NonNegativeInteger, Type.Null()]),
  guaranteeAmount: Type.Union([NonNegativeInteger, Type.Null()]),
  revisedBase: Type.Union([NonNegativeInteger, Type.Null()]),
  limit: NonNegativeInteger,
  posted: Type.Union([NonNegativeInteger, Type.Null()]),
  closingBookValue: Type.Integer(),
});
export type LedgerDepreciationRow = Static<typeof ledgerDepreciationRowSchema>;

/** The write-off of each asset in one business year; it writes nothing. */
const ledgerDepreciationReadSchema = StrictObject({
  year: ledgerMonthSchema,
  rows: Type.Array(
    StrictObject({
      assetId: Type.String(),
      /** The live write-off entry of the year, or null. */
      entryId: Type.Union([Type.String(), Type.Null()]),
      ...ledgerDepreciationRowSchema.properties,
    }),
  ),
});
export type LedgerDepreciationRead = Static<
  typeof ledgerDepreciationReadSchema
>;
export const parseLedgerDepreciationRead = recordParser(
  ledgerDepreciationReadSchema,
  "ledger.depreciation",
);

/**
 * The source of the write-off of an asset in a business year. The first post
 * of the year is `<asset>.<year>`; after a person reversed it, a post with
 * its amount is `<asset>.<year>.<turn>` (2, 3 …), because a source keeps one
 * first entry. The year is the 7 characters after the asset id.
 */
export function ledgerDepreciationSource(
  assetId: string,
  year: string,
  turn = 1,
) {
  return {
    kind: LEDGER_FIXED_ASSET_SOURCE,
    id: turn === 1 ? `${assetId}.${year}` : `${assetId}.${year}.${turn}`,
  };
}

/** The lines of a write-off: the expense against the credit account. */
export function ledgerDepreciationLines(
  asset: Pick<LedgerFixedAsset, "expense" | "credit">,
  amount: number,
): LedgerLineInput[] {
  const sub = (code: string | null) =>
    code === null ? {} : { subAccountCode: code };
  return [
    {
      accountCode: asset.expense.accountCode,
      ...sub(asset.expense.subAccountCode),
      side: "debit",
      amount,
    },
    {
      accountCode: asset.credit.accountCode,
      ...sub(asset.credit.subAccountCode),
      side: "credit",
      amount,
    },
  ];
}

/** The rate of a year as a fraction: a short year takes its months over 12. */
function yearRate(
  perMille: number,
  months: number,
  decimals: number | null,
): [number, number] {
  if (months >= 12) return [perMille, 1000];
  if (decimals === null) return [perMille * months, 12_000];
  const scale = 10 ** decimals;
  // Rounded up at the last decimal, in whole numbers.
  return [Math.floor((perMille * months * (scale / 1000) + 11) / 12), scale];
}

function prorated(amount: number, useMonths: number, yearMonths: number) {
  return useMonths >= yearMonths
    ? amount
    : Math.floor((amount * useMonths) / yearMonths);
}

/**
 * The write-off of an asset in each business year of `years` from its year
 * of use on: the limit of the year and the figures behind it. `years` are
 * the business years of the books in order, each with the amount that it
 * posted (null: none). The book value of a year is the cost less the
 * amounts that the earlier years posted, so a year that posted less leaves
 * more for the later years. The month of the first use counts as a whole
 * month. A yen fraction is dropped. A retired asset has a limit of 0 from
 * the year of its retirement on.
 */
export function ledgerDepreciationRows(
  terms: LedgerDepreciationTerms,
  years: readonly (LedgerBusinessYear & Readonly<{ posted: number | null }>)[],
  retiredOn: string | null = null,
): LedgerDepreciationRow[] {
  const inUseMonth = terms.inUseOn.slice(0, 7);
  const retiredMonth = retiredOn === null ? null : retiredOn.slice(0, 7);
  const equalMonths = terms.months ?? 1;
  let bookValue = terms.cost - terms.openingAccumulated;
  // An asset from before the books that takes the revised rate already
  // keeps the base of its first revised year (改定取得価額).
  let revisedBase: number | null = terms.openingRevisedBase ?? null;
  // The months of `equal_months` that an asset from before the books used.
  let elapsed =
    terms.method === "equal_months"
      ? Math.floor((terms.openingAccumulated * equalMonths) / terms.cost)
      : 0;
  const rows: LedgerDepreciationRow[] = [];
  for (const year of years) {
    if (year.lastMonth < inUseMonth) continue;
    // The months of use in the year: from the month of the first use, at
    // most the months of the business in the year.
    const useMonths = Math.min(
      year.months,
      ledgerMonthCount(inUseMonth, year.lastMonth),
    );
    // A person can post more than the book value (a correction); the
    // figures of the year then start from 0.
    const value = Math.max(0, bookValue);
    const room = Math.max(0, value - terms.residual);
    let rate: [number, number] | null = null;
    let adjustedAmount: number | null = null;
    let guaranteeAmount: number | null = null;
    let amount = 0;
    switch (terms.method) {
      case "immediate":
        amount = room;
        break;
      case "equal_months":
        elapsed += year.months;
        amount =
          elapsed >= equalMonths
            ? room
            : Math.floor((terms.cost * year.months) / equalMonths);
        break;
      case "straight_line":
        rate = yearRate(
          terms.ratePerMille ?? 0,
          year.months,
          terms.shortYearRateDecimals,
        );
        amount = prorated(
          Math.floor((terms.cost * rate[0]) / rate[1]),
          useMonths,
          year.months,
        );
        break;
      case "declining_balance": {
        // The test uses the rate of a whole year, also in a short year.
        adjustedAmount = Math.floor((value * (terms.ratePerMille ?? 0)) / 1000);
        guaranteeAmount = Math.floor(
          (terms.cost * (terms.guaranteePer100k ?? 0)) / 100_000,
        );
        if (revisedBase === null && adjustedAmount < guaranteeAmount)
          revisedBase = value;
        rate = yearRate(
          (revisedBase === null
            ? terms.ratePerMille
            : terms.revisedRatePerMille) ?? 0,
          year.months,
          terms.shortYearRateDecimals,
        );
        amount = prorated(
          Math.floor(((revisedBase ?? value) * rate[0]) / rate[1]),
          useMonths,
          year.months,
        );
        break;
      }
    }
    const retired = retiredMonth !== null && retiredMonth <= year.lastMonth;
    rows.push({
      year: year.year,
      yearMonths: year.months,
      useMonths,
      openingBookValue: value,
      rateNumerator: rate === null ? null : rate[0],
      rateDenominator: rate === null ? null : rate[1],
      adjustedAmount,
      guaranteeAmount,
      revisedBase,
      limit: retired ? 0 : Math.min(room, amount),
      posted: year.posted,
      closingBookValue: bookValue - (year.posted ?? 0),
    });
    bookValue -= year.posted ?? 0;
  }
  return rows;
}
