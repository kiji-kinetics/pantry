// The yearly return of depreciable assets (Plan 113 phase 6). The
// calculation is in the contract (`asset-return.ts`); this module reads the
// fixed assets of the books, which hold each asset with its dates and its
// retirement, so the return of a year needs no entry. A company and a sole
// proprietor both file it. It is a calculation on read and stores nothing.
import { assetReturn } from "@kiji-kinetics/area-books-contract/ui/asset-return";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { failure, type BooksResult, type BooksScope } from "./ledger-scope";
import { bindBooksYear } from "./year-books";

/** The return of the assets held on the 1 January that a business year gives. */
export async function readAssetReturn(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksReturnView>> {
  // A year that the books do not have is refused, as for each return.
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  const { ledger, booksId, state } = bound.value;
  const assets = await ledger.listFixedAssets(booksId);
  if (!assets.ok) return { ok: false, error: failure(assets) };
  return {
    ok: true,
    value: assetReturn({
      year,
      form: state.books.form,
      assets: assets.value.fixedAssets,
    }),
  };
}
