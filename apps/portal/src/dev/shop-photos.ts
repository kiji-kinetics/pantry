import type { ProductPhotoIndex } from "@kiji-kinetics/ui/product-photos";

import { shopPhoto } from "../demo/shop-photo";

const SHOP_PRODUCTS: readonly (readonly [string, string])[] = [
  ["Espresso", "drink_espresso"],
  ["Caffe latte", "drink_caffe_latte"],
  ["Pour-over", "drink_pour_over"],
  ["Black sesame latte", "drink_black_sesame_latte"],
  ["Ginger latte", "drink_ginger_latte"],
  ["Hazelnut financier", "financier_hazelnut"],
  ["Pear pastry", "pastry_pear"],
  ["Taiwanese braised beef pie", "pie_taiwanese_beef"],
];

export const SHOP_PHOTO_INDEX: ProductPhotoIndex = {
  byProduct: new Map(),
  byInventoryItem: new Map(),
  byName: new Map(
    SHOP_PRODUCTS.map(([name, file]) => [name.toLowerCase(), shopPhoto(file)]),
  ),
};
