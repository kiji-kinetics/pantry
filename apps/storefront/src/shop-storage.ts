export type StorageShop = Readonly<{
  merchantId: string;
  storefrontId: string;
}>;

export function orderStatusStorageKey(shop: StorageShop): string {
  return shopStorageKey("order-status", shop);
}

export function checkoutStorageKey(shop: StorageShop): string {
  return shopStorageKey("checkout", shop);
}

export function kioskStorageKey(shop: StorageShop): string {
  return shopStorageKey("kiosk", shop);
}

export function usualStorageKey(shop: StorageShop): string {
  return shopStorageKey("usual", shop);
}

function shopStorageKey(kind: string, shop: StorageShop): string {
  return `pantry.${kind}.${shop.merchantId}.${shop.storefrontId}`;
}

export function isCheckoutPreview(): boolean {
  return (
    window.parent !== window &&
    new URLSearchParams(window.location.search).has("checkout-preview")
  );
}
