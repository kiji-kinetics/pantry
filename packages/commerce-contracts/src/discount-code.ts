export function normalizeDiscountCode(value: string): string {
  return value.trim().toUpperCase();
}

export function isDiscountCode(value: string): boolean {
  return /^[A-Z0-9_-]{3,40}$/u.test(normalizeDiscountCode(value));
}
