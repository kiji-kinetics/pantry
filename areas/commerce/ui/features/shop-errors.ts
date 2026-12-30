import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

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

export function shopErrorText(): (typeof SHOP_ERRORS)["en"] {
  return SHOP_ERRORS[portalLanguage()];
}
