/**
 * The only scripts of other companies in the payment frame. Each loads when a
 * method needs it, and the frame's policy names the same hosts.
 */
export const PROVIDER_SCRIPTS = {
  stripe: "https://js.stripe.com/clover/stripe.js",
  komoju: "https://multipay.komoju.com/fields.js",
} as const;
