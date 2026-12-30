import { portalLocale } from "@kiji-kinetics/ui/language-state";

export function billingDay(at: number): string {
  return new Date(at).toLocaleDateString(portalLocale(), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}
