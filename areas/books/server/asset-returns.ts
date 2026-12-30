import { assetReturn } from "@kiji-kinetics/area-books-contract/ui/asset-return";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { failure, type BooksResult, type BooksScope } from "./ledger-scope";
import { bindBooksYear } from "./year-books";

export async function readAssetReturn(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksReturnView>> {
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
