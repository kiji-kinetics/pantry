import type { ReactNode } from "react";

import { CheckoutPreview } from "../checkout-preview.tsx";
import { isCheckoutPreview } from "../shop-storage.ts";
import { StorefrontApp, storefrontConfiguration } from "../storefront.tsx";

export function StorefrontRoute(): ReactNode {
  const Shop = isCheckoutPreview() ? CheckoutPreview : StorefrontApp;
  return (
    <Shop
      config={storefrontConfiguration(
        window.location.pathname,
        document
          .querySelector('meta[name="commerce-shop"]')
          ?.getAttribute("content") ?? null,
      )}
    />
  );
}
