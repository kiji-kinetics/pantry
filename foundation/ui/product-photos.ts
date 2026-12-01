import React from "react";

/**
 * The first photo of each product of the shop, for a Portal list that names a
 * product or the stock item that the product sells. Each list shows the photo
 * that the Products page shows.
 */
export type ProductPhotoIndex = Readonly<{
  /** The photo address by product. */
  byProduct: ReadonlyMap<string, string>;
  /** The photo address by the stock item of a stocked product. */
  byInventoryItem: ReadonlyMap<string, string>;
  /**
   * The photo address by the product's name in lower case, for a list that
   * knows a kind of product but no record, such as a Simulator workflow.
   */
  byName: ReadonlyMap<string, string>;
}>;

export const NO_PHOTOS: ProductPhotoIndex = {
  byProduct: new Map(),
  byInventoryItem: new Map(),
  byName: new Map(),
};

/**
 * The photo of the first product whose name holds one of the words, in the
 * order of the words; null when no product matches.
 */
export function photoByNameWords(
  photos: ProductPhotoIndex,
  words: readonly string[],
): string | null {
  for (const word of words) {
    const needle = word.toLowerCase();
    for (const [name, url] of photos.byName)
      if (name.includes(needle)) return url;
  }
  return null;
}

const ProductPhotosContext = React.createContext<ProductPhotoIndex>(NO_PHOTOS);

/** Gives the rows of a page the photos that the page read. */
export const ProductPhotosIndexProvider = ProductPhotosContext.Provider;

/** The photos of the page; empty outside a provider. */
export function usePagePhotos(): ProductPhotoIndex {
  return React.useContext(ProductPhotosContext);
}
