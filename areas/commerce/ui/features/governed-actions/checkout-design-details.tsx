import React from "react";

import type { CommerceActionDetails } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import {
  changedDesignFields,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";
import type { Variant } from "@kiji-kinetics/type-utils";
import { useMessages } from "@kiji-kinetics/ui/language";
import { BUILDER_MESSAGES } from "../checkout-builder/builder-messages";
import { GOVERNED_ACTION_MESSAGES } from "./governed-action-messages";

/**
 * Each field of the checkout's design that changes, before and after, as the
 * approval signs it (Plan 170), in the words of the checkout builder.
 */
export function CheckoutDesignDetails(input: {
  readonly details: Variant<CommerceActionDetails, "change_checkout_design">;
}): React.JSX.Element {
  const text = useMessages(GOVERNED_ACTION_MESSAGES).design;
  const builder = useMessages(BUILDER_MESSAGES);
  const { before, after, profileName, storefrontId } = input.details;
  const names: Readonly<Record<keyof CheckoutDesign, string>> = {
    accentColor: builder.accent,
    corners: builder.corners,
    font: builder.font,
    orderPictures: builder.orderPictures,
    postalCodeFill: builder.postalCodeFill,
    addressProblem: builder.addressProblem,
    trackButton: builder.trackButton,
    discountCode: builder.discountCode,
    gift: builder.gift,
  };
  const value = (design: CheckoutDesign, field: keyof CheckoutDesign) => {
    if (field === "accentColor")
      return design.accentColor ?? builder.shopColour;
    const chosen = design[field];
    return typeof chosen === "boolean"
      ? chosen
        ? text.on
        : text.off
      : builder[chosen];
  };
  return (
    <>
      <p className="action-summary">
        {text.heading(<bdi>{profileName}</bdi>, <bdi>{storefrontId}</bdi>)}
      </p>
      <dl className="action-change-facts">
        {changedDesignFields(before, after).map((field) => (
          <div key={field}>
            <dt>{names[field]}</dt>
            <dd>
              {value(before, field)} → <strong>{value(after, field)}</strong>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
