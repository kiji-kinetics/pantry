import type { RecipeFlavour } from "@kiji-kinetics/commerce-contracts";

import { itemBy, type DemoItem } from "./catalogue";
import { localText } from "./language";

/*
 * The sets of flavours of the demo shop. The eight financiers are one recipe
 * with eight flavours: the Recipes page shows them as one row, with one
 * column for each flavour. The maple financier is the base, the plainest of
 * them. `recipe-methods.ts` holds the steps of the set.
 */
const FINANCIERS = {
  base: "financier_maple",
  name: localText("Brown butter financier", "焦がしバターのフィナンシェ"),
  flavours: {
    financier_maple: localText("Maple", "メープル"),
    financier_black_sesame: localText("Black sesame", "黒ごま"),
    financier_hazelnut: localText("Hazelnut", "ヘーゼルナッツ"),
    financier_matcha: localText("Matcha", "抹茶"),
    financier_ginger_citrus: localText("Ginger citrus", "ジンジャーシトラス"),
    financier_apple_cinnamon: localText("Apple cinnamon", "アップルシナモン"),
    financier_coffee: localText("Coffee", "コーヒー"),
    financier_houjicha: localText("Houjicha", "ほうじ茶"),
  } as Readonly<Record<string, string>>,
};

/** The set that the recipe of a menu item is a flavour of. */
export function flavourOf(item: DemoItem): RecipeFlavour | undefined {
  const name = FINANCIERS.flavours[item.slug];
  const base = itemBy("slug", FINANCIERS.base);
  if (name === undefined || base === undefined) return undefined;
  return {
    baseRecipeId: base.recipeId,
    name,
    ...(item.slug === FINANCIERS.base ? { setName: FINANCIERS.name } : {}),
  };
}
