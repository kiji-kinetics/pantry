// What the commerce engine serves on the checkout origin: the document of the
// payment frame with its policy, and the theme of KOMOJU's card fields.
import { PROVIDER_SCRIPTS } from "./shared/provider-scripts.ts";
import { parseTheme, type CheckoutTheme } from "./shared/theme.ts";

export { CHECKOUT_PARENT_HEADER } from "./shared/parent-header.ts";

/** The folder of the frame's built files on the checkout origin. */
const ASSETS = "/assets/";
const FRAME_SCRIPT = "checkout-frame.js";
const KOMOJU_THEME = "komoju-theme.css";

const STRIPE_HOSTS = "https://js.stripe.com https://*.js.stripe.com";
const KOMOJU_FIELDS = new URL(PROVIDER_SCRIPTS.komoju).origin;

/**
 * The document of the frame. It is static: the page that embeds it gives it
 * the checkout. The same document answers at `return`, where a provider sends
 * the buyer back.
 */
const FRAME_DOCUMENT = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Purin Checkout</title>
    <script type="module" src="${ASSETS}${FRAME_SCRIPT}"></script>
  </head>
  <body></body>
</html>
`;

/**
 * The Content-Security-Policy of the document. Scripts come only from the
 * checkout origin, Stripe.js and KOMOJU Fields: no analytics and no other
 * company. `frameAncestors` are Purin's own pages and the sites of the
 * storefront, so only they can embed the frame.
 */
export function checkoutFramePolicy(frameAncestors: readonly string[]): string {
  return [
    "default-src 'none'",
    `script-src 'self' ${STRIPE_HOSTS} ${KOMOJU_FIELDS}`,
    // KOMOJU Fields put a style element into the document. A style cannot
    // read a card number: it is in a frame of the provider.
    `style-src 'self' 'unsafe-inline' ${KOMOJU_FIELDS}`,
    `frame-src ${STRIPE_HOSTS} https://hooks.stripe.com ${KOMOJU_FIELDS} https://komoju.com`,
    "connect-src 'self' https://api.stripe.com https://komoju.com",
    "img-src 'self' data: https://*.stripe.com https://komoju.com",
    "font-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${frameAncestors.length === 0 ? "'none'" : frameAncestors.join(" ")}`,
  ].join("; ");
}

/** What a request of the checkout origin asks for. */
type CheckoutOriginRequest =
  | Readonly<{ kind: "document"; merchantId: string; storefrontId: string }>
  | Readonly<{ kind: "script" }>
  | Readonly<{ kind: "komoju_theme"; theme: CheckoutTheme }>
  | Readonly<{ kind: "other" }>;

export function checkoutOriginRequest(url: URL): CheckoutOriginRequest {
  if (url.pathname === `${ASSETS}${FRAME_SCRIPT}`) return { kind: "script" };
  if (url.pathname === `${ASSETS}${KOMOJU_THEME}`)
    return { kind: "komoju_theme", theme: themeOfQuery(url.searchParams) };
  const frame = /^\/frame\/([^/]+)\/([^/]+)\/(?:return)?$/u.exec(url.pathname);
  if (frame?.[1] === undefined || frame[2] === undefined)
    return { kind: "other" };
  try {
    return {
      kind: "document",
      merchantId: decodeURIComponent(frame[1]),
      storefrontId: decodeURIComponent(frame[2]),
    };
  } catch {
    return { kind: "other" };
  }
}

/** The frame's document, for the sites that may embed it. */
export function checkoutFrameDocument(
  frameAncestors: readonly string[],
): Response {
  return new Response(FRAME_DOCUMENT, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": checkoutFramePolicy(frameAncestors),
      "cache-control": "no-store",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-content-type-options": "nosniff",
    },
  });
}

/**
 * The theme of KOMOJU's card fields, which take a stylesheet address. KOMOJU
 * has one variable, for the chosen colour; the font and the radius override
 * its own rules.
 */
export function komojuThemeStylesheet(theme: CheckoutTheme): Response {
  const root = [
    ...(theme.accent === undefined ? [] : [`--selected-color:${theme.accent}`]),
    ...(theme.fontFamily === undefined
      ? []
      : [`font-family:${theme.fontFamily},sans-serif`]),
  ];
  const radius =
    theme.radius === undefined
      ? ""
      : `.field input,.radio{border-radius:${theme.radius}px}`;
  return new Response(`:root,:host{${root.join(";")}}${radius}`, {
    headers: {
      "content-type": "text/css; charset=utf-8",
      "cache-control": "public, max-age=3600",
      // KOMOJU reads it from its own frame.
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

/** The address of the theme on the checkout origin. */
export function komojuThemePath(theme: CheckoutTheme): string {
  const query = new URLSearchParams();
  if (theme.accent !== undefined) query.set("accent", theme.accent);
  if (theme.radius !== undefined) query.set("radius", String(theme.radius));
  if (theme.fontFamily !== undefined) query.set("font", theme.fontFamily);
  return `${ASSETS}${KOMOJU_THEME}?${query.toString()}`;
}

function themeOfQuery(query: URLSearchParams): CheckoutTheme {
  const radius = query.get("radius");
  return parseTheme({
    accent: query.get("accent"),
    ...(radius === null ? {} : { radius: Number(radius) }),
    fontFamily: query.get("font"),
  });
}
