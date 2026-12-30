import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";

const CHARGE_FOR_COST = 2;

const UNITS_FOR_ONE_DOLLAR: Readonly<Record<AiCurrency, number>> = {
  JPY: 160,
  USD: 1,
};

const TRIAL: Readonly<Record<AiCurrency, number>> = { JPY: 500, USD: 3 };

const MICRO = 1_000_000;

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

export function convertMicro(
  micro: number,
  from: AiCurrency,
  to: AiCurrency,
): number {
  return Math.round(
    (micro * UNITS_FOR_ONE_DOLLAR[to]) / UNITS_FOR_ONE_DOLLAR[from],
  );
}

export function microOfMinor(minor: number, currency: AiCurrency): number {
  return minor * (currency === "JPY" ? MICRO : MICRO / 100);
}

export function minorOf(micro: number, currency: AiCurrency): number {
  const minor = Math.round(micro / (currency === "JPY" ? MICRO : MICRO / 100));
  return micro > 0 ? Math.max(1, minor) : 0;
}
