import { PROVIDER_SCRIPTS } from "./shared/provider-scripts.ts";
import { parseTheme, type CheckoutTheme } from "./shared/theme.ts";

export { CHECKOUT_PARENT_HEADER } from "./shared/parent-header.ts";

const ASSETS = "/assets/";
const FRAME_SCRIPT = "checkout-frame.js";
const KOMOJU_THEME = "komoju-theme.css";

const KOMOJU_FIELDS = new URL(PROVIDER_SCRIPTS.komoju).origin;

const FRAME_DOCUMENT = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Kiji Checkout</title>
    <script type="module" src="${ASSETS}${FRAME_SCRIPT}"></script>
  </head>
  <body></body>
</html>
`;

function checkoutFramePolicy(frameAncestors: readonly string[]): string {
  return [
    "default-src 'none'",
    `script-src 'self' ${KOMOJU_FIELDS}`,
    `style-src 'self' 'unsafe-inline' ${KOMOJU_FIELDS}`,
    `frame-src ${KOMOJU_FIELDS} https://komoju.com`,
    "connect-src 'self' https://komoju.com",
    "img-src 'self' data: https://komoju.com",
    "font-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${frameAncestors.length === 0 ? "'none'" : frameAncestors.join(" ")}`,
  ].join("; ");
}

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
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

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
