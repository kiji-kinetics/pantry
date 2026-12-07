/**
 * The only script of another company in the payment frame. It loads when a
 * method needs it, and the frame's policy names the same host.
 */
export const PROVIDER_SCRIPTS = {
  komoju: "https://multipay.komoju.com/fields.js",
} as const;
