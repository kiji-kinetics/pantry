import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The refusals that a shop setting of the Portal can meet, which are the same
 * for each setting (Plan 101). Each feature names its own other refusals.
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
