const MERCHANT_ID = /^[a-z0-9][a-z0-9_-]{2,79}$/u;

export function isMerchantId(value: string): boolean {
  return MERCHANT_ID.test(value);
}
