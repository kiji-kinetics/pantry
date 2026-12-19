import {
  controlRefusalCode,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import type { DiscountText } from "./discount-messages";

/** Why a change did not happen, in words for the person. */
export function discountFailure(error: unknown, text: DiscountText): string {
  switch (controlRefusalCode(error)) {
    case "discount_code_taken":
      return text.failure.discount_code_taken;
    case "discount_invalid":
      return text.failure.discount_invalid;
    case "discount_not_found":
      return text.failure.discount_not_found;
    case "discount_changed":
      return text.failure.discount_changed;
    default:
      return refusalMessage(error) ?? text.failure.other;
  }
}
