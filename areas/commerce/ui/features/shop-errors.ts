import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The refusals that each shop setting of the Portal can meet: the Checkout
 * sites, the payment accounts, the API keys and the webhooks (Plan 101).
 * Each feature names its own refusals; these two are the same for all.
 */
const SHOP_ERRORS = defineMessages({
  en: {
    noShop: "This workspace has no shop yet.",
    unreachable: "Pantry could not reach the shop. Try again.",
  },
  ja: {
    noShop: "このワークスペースにはまだショップがありません。",
    unreachable:
      "Pantry からショップに接続できませんでした。再試行してください。",
  },
});

/** The shared refusals in the Portal's language. */
export function shopErrorText(): (typeof SHOP_ERRORS)["en"] {
  return SHOP_ERRORS[portalLanguage()];
}

/** The `error` code of a refused control request, or null for another failure. */
export function shopRefusalCode(error: unknown): string | null {
  return error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
    ? error.details.error
    : null;
}
