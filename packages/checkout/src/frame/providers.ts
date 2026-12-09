// The card fields of KOMOJU. They hold the card number in the provider's own
// frames: the frame's code never reads it, and what a provider says in the
// browser is only a hint.
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";

import { komojuThemePath } from "../frame-origin.ts";
import { PROVIDER_SCRIPTS } from "../shared/provider-scripts.ts";
import type { CheckoutLocale } from "../shared/protocol.ts";
import type { CheckoutTheme } from "../shared/theme.ts";
import type { Session } from "./engine.ts";

type CardConfiguration = Variant<
  Session,
  "embedded_public_session"
>["publicConfiguration"];
type KomojuConfiguration = VariantBy<
  CardConfiguration,
  "provider",
  "komoju_online"
>;

export type CardAnswer =
  /** The provider took the card. The engine asks what became of it. */
  | Readonly<{ kind: "submitted" }>
  /** The provider refused the card. `message` is its own text, or null. */
  | Readonly<{ kind: "refused"; message: string | null }>
  /** The input is not complete. The provider's fields show what is missing. */
  | Readonly<{ kind: "invalid" }>;

export type ProviderPart = Readonly<{
  submit(): Promise<CardAnswer>;
  destroy(): void;
}>;

type CardOptions = Readonly<{
  container: HTMLElement;
  theme: CheckoutTheme;
  locale: CheckoutLocale;
  /** Whether the fields can be submitted now. */
  onReady(ready: boolean): void;
  onLoadError(): void;
}>;

type KomojuFields = HTMLElement & { submit(): Promise<unknown> };

declare global {
  interface Window {
    /** KOMOJU's script loads an error reporter of another company without it. */
    komojuErrorReporting?: boolean;
  }
}

const scripts = new Map<string, Promise<void>>();

/** Loads a script of a provider, only when a method needs it. */
function loadScript(address: string, module: boolean): Promise<void> {
  const known = scripts.get(address);
  if (known !== undefined) return known;
  const loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    if (module) script.type = "module";
    script.src = address;
    script.onload = () => resolve();
    script.onerror = () => {
      // The buyer can try again.
      scripts.delete(address);
      script.remove();
      reject(new Error(`${address} did not load`));
    };
    document.head.append(script);
  });
  scripts.set(address, loading);
  return loading;
}

async function mountKomojuCard(
  configuration: KomojuConfiguration,
  options: CardOptions,
): Promise<ProviderPart> {
  window.komojuErrorReporting = false;
  await loadScript(PROVIDER_SCRIPTS.komoju, true);
  await customElements.whenDefined("komoju-fields");
  const fields = document.createElement("komoju-fields") as KomojuFields;
  fields.setAttribute("session-id", configuration.sessionId);
  fields.setAttribute("publishable-key", configuration.publishableKey);
  fields.setAttribute("payment-type", "credit_card");
  fields.setAttribute("locale", options.locale);
  fields.setAttribute(
    "theme",
    new URL(komojuThemePath(options.theme), location.origin).toString(),
  );
  let answer: CardAnswer | null = null;
  fields.addEventListener("komoju-error", (event) => {
    const error = (event as CustomEvent<{ error?: unknown } | null>).detail
      ?.error;
    const message =
      typeof error === "string"
        ? error
        : (error as { message?: unknown } | null | undefined)?.message;
    answer = {
      kind: "refused",
      message: typeof message === "string" ? message : null,
    };
    // The frame shows the refusal in its own error line.
    event.preventDefault();
  });
  fields.addEventListener("komoju-invalid", () => {
    answer = { kind: "invalid" };
  });
  options.container.append(fields);
  // The fields report no state before a submit, so the pay button is always on.
  options.onReady(true);
  return {
    async submit() {
      answer = null;
      await fields.submit();
      // After a payment, the fields send the frame to its return page.
      return answer ?? { kind: "submitted" };
    },
    destroy: () => fields.remove(),
  };
}

/** Mounts the card fields of the provider that takes this payment. */
export function mountCard(
  configuration: CardConfiguration,
  options: CardOptions,
): Promise<ProviderPart> {
  switch (configuration.provider) {
    case "komoju_online":
      return mountKomojuCard(configuration, options);
    case "square_online":
    case "gmo_pg_online":
      return Promise.reject(new Error("The frame has no fields of it"));
  }
}
