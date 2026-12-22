/** What Settings › Jev and Settings › Billing share: money, and one address. */

/** The id of the Paid use section of Settings › Jev; `#jev-paid-use` opens it. */
export const JEV_PAID_USE_ID = "jev-paid-use";

export function microDollars(microusd: number): string {
  return "$" + (microusd / 1_000_000).toFixed(2);
}

export function cents(minor: number): string {
  return "$" + (minor / 100).toFixed(2);
}
