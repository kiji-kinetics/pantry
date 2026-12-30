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

export const LEDGER_FIXED_ASSET_SOURCE = "fixed_asset";
export const LEDGER_FIXED_ASSET_RETIRE_SOURCE = "fixed_asset_retire";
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

const ledgerDepreciationReadSchema = StrictObject({
  year: ledgerMonthSchema,
  rows: Type.Array(
    StrictObject({
      assetId: Type.String(),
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

function yearRate(
  perMille: number,
  months: number,
  decimals: number | null,
): [number, number] {
  if (months >= 12) return [perMille, 1000];
  if (decimals === null) return [perMille * months, 12_000];
  const scale = 10 ** decimals;
  return [Math.floor((perMille * months * (scale / 1000) + 11) / 12), scale];
}

function prorated(amount: number, useMonths: number, yearMonths: number) {
  return useMonths >= yearMonths
    ? amount
    : Math.floor((amount * useMonths) / yearMonths);
}

export function ledgerDepreciationRows(
  terms: LedgerDepreciationTerms,
  years: readonly (LedgerBusinessYear & Readonly<{ posted: number | null }>)[],
  retiredOn: string | null = null,
): LedgerDepreciationRow[] {
  const inUseMonth = terms.inUseOn.slice(0, 7);
  const retiredMonth = retiredOn === null ? null : retiredOn.slice(0, 7);
  const equalMonths = terms.months ?? 1;
  let bookValue = terms.cost - terms.openingAccumulated;
  let revisedBase: number | null = terms.openingRevisedBase ?? null;
  let elapsed =
    terms.method === "equal_months"
      ? Math.floor((terms.openingAccumulated * equalMonths) / terms.cost)
      : 0;
  const rows: LedgerDepreciationRow[] = [];
  for (const year of years) {
    if (year.lastMonth < inUseMonth) continue;
    const useMonths = Math.min(
      year.months,
      ledgerMonthCount(inUseMonth, year.lastMonth),
    );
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
