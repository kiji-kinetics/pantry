import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";

/**
 * What a shop pays for Kiji AI, and what it gets for free. An amount in
 * "micro" is in millionths of its currency, so each sum here is a whole number.
 */

/** A shop pays two times what the models cost Kiji. */
const CHARGE_FOR_COST = 2;

/** The fixed rate. A person changes it by hand if the yen moves much. */
const UNITS_FOR_ONE_DOLLAR: Readonly<Record<AiCurrency, number>> = {
  JPY: 160,
  USD: 1,
};

/** The trial, in whole yen and whole dollars. */
const TRIAL: Readonly<Record<AiCurrency, number>> = { JPY: 500, USD: 3 };

const MICRO = 1_000_000;

/** The currency of the amounts that a shop with no wallet sees. */
export const CURRENCY_WITH_NO_WALLET: AiCurrency = "JPY";

export function chargeMicro(
  costMicrousd: number,
  currency: AiCurrency,
): number {
  return costMicrousd * CHARGE_FOR_COST * UNITS_FOR_ONE_DOLLAR[currency];
}

export function trialMicro(currency: AiCurrency): number {
  return TRIAL[currency] * MICRO;
}

/** An amount of one currency in another one, at the fixed rate. */
export function convertMicro(
  micro: number,
  from: AiCurrency,
  to: AiCurrency,
): number {
  return Math.round(
    (micro * UNITS_FOR_ONE_DOLLAR[to]) / UNITS_FOR_ONE_DOLLAR[from],
  );
}

/** The millionths of an amount in whole yen or cents. */
export function microOfMinor(minor: number, currency: AiCurrency): number {
  return minor * (currency === "JPY" ? MICRO : MICRO / 100);
}

/** Whole yen, or cents. An amount above zero is at least one, so it shows. */
export function minorOf(micro: number, currency: AiCurrency): number {
  const minor = Math.round(micro / (currency === "JPY" ? MICRO : MICRO / 100));
  return micro > 0 ? Math.max(1, minor) : 0;
}
