import React from "react";

export type ProductPhotoIndex = Readonly<{
  byProduct: ReadonlyMap<string, string>;
  byInventoryItem: ReadonlyMap<string, string>;
  byName: ReadonlyMap<string, string>;
}>;

export const NO_PHOTOS: ProductPhotoIndex = {
  byProduct: new Map(),
  byInventoryItem: new Map(),
  byName: new Map(),
};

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

export const ProductPhotosIndexProvider = ProductPhotosContext.Provider;

export function usePagePhotos(): ProductPhotoIndex {
  return React.useContext(ProductPhotosContext);
}
