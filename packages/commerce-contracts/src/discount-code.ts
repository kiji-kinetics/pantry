// The form of a discount code: 3 to 40 letters, digits, `-` or `_`. Codes
// match in any case, so Commerce keeps and compares them in upper case.

export function normalizeDiscountCode(value: string): string {
  return value.trim().toUpperCase();
}

export function isDiscountCode(value: string): boolean {
  return /^[A-Z0-9_-]{3,40}$/u.test(normalizeDiscountCode(value));
}
