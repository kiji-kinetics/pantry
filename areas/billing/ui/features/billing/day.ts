import { portalLocale } from "@kiji-kinetics/ui/language-state";

/** A day of billing, such as "24 January". Stripe counts its months in UTC. */
export function billingDay(at: number): string {
  return new Date(at).toLocaleDateString(portalLocale(), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}
