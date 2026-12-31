import type { ShopProduct } from "@kiji-kinetics/ui/product-photos";
import React from "react";

export function ProductPhoto({
  product,
}: Readonly<{ product: ShopProduct | null }>): React.ReactNode {
  const [failed, setFailed] = React.useState<string | null>(null);
  const photo = product?.photo ?? null;
  return product === null || photo === null || photo === failed ? null : (
    <img
      className="kitchen-mode-photo"
      src={photo}
      alt={product.name}
      onError={() => setFailed(photo)}
    />
  );
}
