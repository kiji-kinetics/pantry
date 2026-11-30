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
}>;

export const NO_PHOTOS: ProductPhotoIndex = {
  byProduct: new Map(),
  byInventoryItem: new Map(),
};

const ProductPhotosContext = React.createContext<ProductPhotoIndex>(NO_PHOTOS);

/** Gives the rows of a page the photos that the page read. */
export const ProductPhotosIndexProvider = ProductPhotosContext.Provider;

/** The photos of the page; empty outside a provider. */
export function usePagePhotos(): ProductPhotoIndex {
  return React.useContext(ProductPhotosContext);
}
