export const JEV_PAID_USE_ID = "jev-paid-use";

export function microDollars(microusd: number): string {
  return "$" + (microusd / 1_000_000).toFixed(2);
}

export function cents(minor: number): string {
  return "$" + (minor / 100).toFixed(2);
}
