// The words of the files that Books adds to the pack of a month (Plan 110):
// the waste list and the stock list share the units and the cost bases.
import type {
  LedgerBooks,
  LedgerPackLanguage,
} from "@kiji-kinetics/ledger-contracts";

/** Where a cost comes from: a lot's invoice, the standing price, a recipe. */
export type BooksCostBasis = "lot" | "standing" | "recipe";

export const PACK_LABELS: Readonly<
  Record<
    LedgerPackLanguage,
    Readonly<{
      unit: Readonly<Record<string, string>>;
      basis: Readonly<Record<BooksCostBasis, string>>;
    }>
  >
> = {
  ja: {
    unit: {
      gram: "g",
      kilogram: "kg",
      milliliter: "ml",
      liter: "L",
      each: "個",
    },
    basis: {
      lot: "仕入ロットの請求額",
      standing: "標準の仕入単価",
      recipe: "レシピ原価",
    },
  },
  en: {
    unit: {
      gram: "g",
      kilogram: "kg",
      milliliter: "ml",
      liter: "L",
      each: "each",
    },
    basis: {
      lot: "Lot invoice",
      standing: "Standing price",
      recipe: "Recipe cost",
    },
  },
};

/** The language of the engine's files of a pack: Japanese for `jp`. */
export function packLanguage(pack: LedgerBooks["pack"]): LedgerPackLanguage {
  return pack === "jp" ? "ja" : "en";
}
