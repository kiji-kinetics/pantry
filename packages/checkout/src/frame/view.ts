import { CURRENCY_MINOR_UNITS } from "@kiji-kinetics/commerce-client";

import type { CheckoutLocale, OpenMessage } from "../shared/protocol.ts";
import type { CheckoutTheme } from "../shared/theme.ts";

export type Child = Node | string | null;

/** Makes an element with its properties, its attributes and its children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<Omit<HTMLElementTagNameMap[K], "attributes">> & {
    readonly attributes?: Readonly<Record<string, string>>;
  } = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[K] {
  const { attributes, ...rest } = properties;
  const element = Object.assign(document.createElement(tag), rest);
  for (const [name, value] of Object.entries(attributes ?? {}))
    element.setAttribute(name, value);
  element.append(...children.filter((child) => child !== null));
  return element;
}

/** Black or white: the text with the larger contrast on the accent (WCAG). */
function textOn(accent: string): string {
  const hex = accent.slice(1);
  const pairs =
    hex.length === 3
      ? [...hex].map((digit) => digit + digit)
      : (hex.match(/../gu) ?? []);
  const [red = 0, green = 0, blue = 0] = pairs.map((pair) => {
    const value = Number.parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.179
    ? "#000000"
    : "#ffffff";
}

function applyTheme(root: HTMLElement, theme: CheckoutTheme): void {
  const set = (name: string, value: string | undefined): void => {
    if (value !== undefined) root.style.setProperty(name, value);
  };
  set("--accent", theme.accent);
  set(
    "--on-accent",
    theme.accent === undefined ? undefined : textOn(theme.accent),
  );
  set("--radius", theme.radius === undefined ? undefined : `${theme.radius}px`);
  set(
    "--button-height",
    theme.buttonHeight === undefined ? undefined : `${theme.buttonHeight}px`,
  );
  set(
    "--font",
    theme.fontFamily === undefined
      ? undefined
      : `${theme.fontFamily}, system-ui, sans-serif`,
  );
}

/**
 * Puts the root into the document with the page's theme and language, and
 * tells the page each new height of it.
 */
export function showRoot(
  root: HTMLElement,
  open: Pick<OpenMessage, "theme" | "locale">,
  onHeight: (height: number) => void,
): void {
  applyTheme(root, open.theme);
  document.documentElement.lang = open.locale;
  document.body.replaceChildren(root);
  new ResizeObserver(() => {
    onHeight(Math.max(1, root.getBoundingClientRect().height));
  }).observe(root);
}

/** An amount of minor units as text for a person. */
export function formatAmount(
  amountMinor: number,
  currency: string,
  locale: CheckoutLocale,
): string {
  const digits =
    (CURRENCY_MINOR_UNITS as Readonly<Record<string, number>>)[currency] ?? 2;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
}
