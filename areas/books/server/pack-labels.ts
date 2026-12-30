import type {
  LedgerBooks,
  LedgerPackLanguage,
} from "@kiji-kinetics/ledger-contracts";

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

export function packLanguage(pack: LedgerBooks["pack"]): LedgerPackLanguage {
  return pack === "jp" ? "ja" : "en";
}
