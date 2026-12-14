// The fixed assets of a business year as the return sheets show them (Plan
// 113): each asset with the write-off limit of the year and what the books
// posted. The corporate return and the return of a sole proprietor read the
// same rows. It writes nothing.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import type {
  LedgerBooks,
  LedgerBusinessYear,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_DEFERRED_CLASSES,
  booksAssetUseYear,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import type { SoleAssetRow } from "@kiji-kinetics/area-books-contract/ui/sole-return";
import { JP_ASSET_CLASSES } from "@kiji-kinetics/area-books-contract/ui/tax-depreciation-jp";

import { failure, type BooksResult } from "./ledger-scope";

function classNameJa(classCode: string | null): string {
  return (
    JP_ASSET_CLASSES.find((each) => each.code === classCode)?.nameJa ??
    BOOKS_DEFERRED_CLASSES.find((each) => each.code === classCode)?.nameJa ??
    ""
  );
}

/**
 * The asset rows of a year, and the write-off that the books posted above
 * the limits. A row also carries the accounts, the retirement, the rate of
 * the life and the months of use, which the blue return statements read.
 */
export async function readYearAssets(
  ledger: LedgerClient,
  booksId: string,
  books: LedgerBooks,
  business: LedgerBusinessYear,
): Promise<BooksResult<Readonly<{ rows: SoleAssetRow[]; overLimit: number }>>> {
  const [writeOff, assets] = await Promise.all([
    ledger.readDepreciation(booksId, business.year),
    ledger.listFixedAssets(booksId),
  ]);
  if (!writeOff.ok) return { ok: false, error: failure(writeOff) };
  if (!assets.ok) return { ok: false, error: failure(assets) };
  const rows = writeOff.value.rows.flatMap((row): SoleAssetRow[] => {
    const asset = assets.value.fixedAssets.find(
      (each) => each.assetId === row.assetId,
    );
    if (asset === undefined) return [];
    const { terms } = asset;
    return [
      {
        name: asset.name,
        classNameJa: classNameJa(asset.classCode),
        rule: asset.ruleCode,
        method: terms.method,
        acquiredOn: asset.acquiredOn,
        inUseOn: terms.inUseOn,
        lifeYears: asset.lifeYears,
        cost: terms.cost,
        openingBookValue: row.openingBookValue,
        limit: row.limit,
        posted: row.posted ?? 0,
        ratePerMille:
          row.rateNumerator === null || row.rateDenominator === null
            ? null
            : Math.round((row.rateNumerator * 1000) / row.rateDenominator),
        adjustedAmount: row.adjustedAmount,
        guaranteeAmount: row.guaranteeAmount,
        guaranteePer100k: terms.guaranteePer100k,
        revisedBase: row.revisedBase,
        revisedRatePerMille: terms.revisedRatePerMille,
        useYear: booksAssetUseYear(books, terms.inUseOn),
        accountCode: asset.asset.accountCode,
        creditAccountCode: asset.credit.accountCode,
        retiredOn: asset.retiredOn,
        tableRatePerMille: terms.ratePerMille,
        useMonths: row.useMonths,
      },
    ];
  });
  return {
    ok: true,
    value: {
      rows,
      overLimit: writeOff.value.rows.reduce(
        (sum, row) => sum + Math.max(0, (row.posted ?? 0) - row.limit),
        0,
      ),
    },
  };
}
