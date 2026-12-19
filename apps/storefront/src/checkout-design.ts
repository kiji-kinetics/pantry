// The shop's design of the checkout page and of the order page (Plan 170
// phase 3), as the CSS tokens of checkout.css and the theme of the frame.
import type { CSSProperties } from "react";
import {
  DEFAULT_CHECKOUT_DESIGN,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-client";

import type { StorefrontState } from "./storefront-types.ts";

const RADIUS: Readonly<Record<CheckoutDesign["corners"], number>> = {
  square: 0,
  soft: 10,
  round: 22,
};

/** Fonts that the buyer's device has: the page loads no font for a design. */
const FONT: Readonly<Record<CheckoutDesign["font"], string | null>> = {
  sans: null,
  serif: "Hiragino Mincho ProN, Yu Mincho, Noto Serif JP, Georgia, serif",
  rounded:
    "Hiragino Maru Gothic ProN, ui-rounded, M PLUS Rounded 1c, Noto Sans JP, sans-serif",
};

/** The design of the session's checkout, or of the checkout of an order. */
export function designOfState(state: StorefrontState): CheckoutDesign {
  const design =
    "context" in state
      ? state.context.session.checkoutProfileConfiguration.presentationPolicy
          .design
      : "order" in state
        ? state.order.summary?.design
        : undefined;
  return design ?? DEFAULT_CHECKOUT_DESIGN;
}

export function checkoutDesignStyle(design: CheckoutDesign): CSSProperties {
  const font = FONT[design.font];
  return {
    ...(design.accentColor === null
      ? {}
      : {
          "--checkout-accent": design.accentColor,
          "--checkout-accent-hover": `color-mix(in oklch, ${design.accentColor} 85%, black)`,
          "--checkout-on-accent": "#fff",
        }),
    "--checkout-radius": `${RADIUS[design.corners]}px`,
    ...(font === null ? {} : { "--checkout-font": font }),
  } as CSSProperties;
}

/** What the payment frame takes of the design. */
export function checkoutFrameDesign(
  design: CheckoutDesign,
): Readonly<{ radius: number; fontFamily?: string }> {
  const fontFamily = FONT[design.font];
  return {
    radius: RADIUS[design.corners],
    ...(fontFamily === null ? {} : { fontFamily }),
  };
}
