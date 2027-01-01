import React from "react";

export type ShopProduct = Readonly<{
  name: string;
  photo: string | null;
  inventoryItemId: string | null;
}>;

export type ProductPhotoIndex = Readonly<{
  byRecord: ReadonlyMap<string, ShopProduct>;
  byName: ReadonlyMap<string, string>;
}>;

export const NO_PHOTOS: ProductPhotoIndex = {
  byRecord: new Map(),
  byName: new Map(),
};

export function photoOfRecord(
  photos: ProductPhotoIndex,
  id: string,
): string | undefined {
  return photos.byRecord.get(id)?.photo ?? undefined;
}

export function namesProduct(photos: ProductPhotoIndex, text: string): boolean {
  return [...photos.byRecord.values()].some(({ name }) => name === text);
}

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
