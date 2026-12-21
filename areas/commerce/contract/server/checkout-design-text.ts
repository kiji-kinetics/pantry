import {
  changedDesignFields,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";

const FIELDS: Readonly<Record<keyof CheckoutDesign, string>> = {
  accentColor: "Accent colour",
  corners: "Corners",
  font: "Font",
  orderPictures: "Product pictures",
  postalCodeFill: "Address from the postal code",
  addressProblem: "Address problem",
  trackButton: "Track button",
  discountCode: "Discount code field",
  gift: "Gift options",
};

/** A design change in words, such as "Corners: soft → round". */
export function checkoutDesignChangeText(
  before: CheckoutDesign,
  after: CheckoutDesign,
): string {
  const words = (value: string | boolean | null): string =>
    value === null ? "shop's own" : value === true ? "on" : value || "off";
  return changedDesignFields(before, after)
    .map(
      (field) =>
        `${FIELDS[field]}: ${words(before[field])} → ${words(after[field])}`,
    )
    .join(" · ");
}
