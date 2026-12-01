// The fields of the two providers. They hold the card number in the provider's
// own frames: the frame's code never reads it, and what a provider says in the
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
type StripeConfiguration = VariantBy<
  CardConfiguration,
  "provider",
  "stripe_online"
>;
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
  /** Null: the part has its own button. */
  submit: (() => Promise<CardAnswer>) | null;
  destroy(): void;
}>;

type PartOptions = Readonly<{
  container: HTMLElement;
  theme: CheckoutTheme;
  locale: CheckoutLocale;
  returnUrl: string;
}>;

type CardOptions = PartOptions &
  Readonly<{
    /** Whether the fields can be submitted now. */
    onReady(ready: boolean): void;
    onLoadError(): void;
  }>;

type WalletOptions = PartOptions &
  Readonly<{
    wallet: "apple_pay" | "google_pay";
    /** The device has no such wallet. */
    onUnavailable(): void;
    /** The buyer approved, and the provider takes the payment now. */
    onConfirm(): void;
    onAnswer(answer: CardAnswer): void;
  }>;

type StripeResult = { error?: { type?: string; message?: string } };
type StripeElement = {
  mount(container: HTMLElement): void;
  on(event: string, handler: (event: never) => void): void;
  destroy(): void;
};
type StripeClient = {
  elements(options: object): {
    create(type: "payment" | "expressCheckout", options: object): StripeElement;
  };
  confirmPayment(options: object): Promise<StripeResult>;
};
type KomojuFields = HTMLElement & { submit(): Promise<unknown> };

declare global {
  interface Window {
    Stripe?: (key: string, options: object) => StripeClient;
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

async function stripeClient(
  configuration: StripeConfiguration,
  locale: CheckoutLocale,
): Promise<StripeClient> {
  await loadScript(PROVIDER_SCRIPTS.stripe, false);
  if (window.Stripe === undefined) throw new Error("Stripe.js did not start");
  return window.Stripe(configuration.publishableKey, {
    stripeAccount: configuration.connectedAccountId,
    locale,
  });
}

/** One theme as Stripe's `appearance`. */
function stripeAppearance(theme: CheckoutTheme): object {
  return {
    theme: "stripe",
    variables: {
      ...(theme.accent === undefined ? {} : { colorPrimary: theme.accent }),
      ...(theme.radius === undefined
        ? {}
        : { borderRadius: `${theme.radius}px` }),
      ...(theme.fontFamily === undefined
        ? {}
        : { fontFamily: `${theme.fontFamily}, system-ui, sans-serif` }),
    },
  };
}

function answerOf(result: StripeResult): CardAnswer {
  if (result.error === undefined) return { kind: "submitted" };
  return result.error.type === "validation_error"
    ? { kind: "invalid" }
    : { kind: "refused", message: result.error.message ?? null };
}

async function mountStripeCard(
  configuration: StripeConfiguration,
  options: CardOptions,
): Promise<ProviderPart> {
  const stripe = await stripeClient(configuration, options.locale);
  const { clientSecret } = configuration;
  const elements = stripe.elements({
    clientSecret,
    appearance: stripeAppearance(options.theme),
    locale: options.locale,
  });
  // A card only: each wallet has its own row in the list.
  const element = elements.create("payment", {
    layout: "tabs",
    wallets: { applePay: "never", googlePay: "never", link: "never" },
  });
  element.on("change", (event: { complete: boolean }) =>
    options.onReady(event.complete),
  );
  element.on("loaderror", () => options.onLoadError());
  element.mount(options.container);
  options.onReady(false);
  return {
    submit: async () =>
      answerOf(
        await stripe.confirmPayment({
          elements,
          clientSecret,
          confirmParams: { return_url: options.returnUrl },
          // The bank's check opens in Stripe's own frame, so this document stays.
          redirect: "if_required",
        }),
      ),
    destroy: () => element.destroy(),
  };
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
    case "stripe_online":
      return mountStripeCard(configuration, options);
    case "komoju_online":
      return mountKomojuCard(configuration, options);
    case "square_online":
    case "gmo_pg_online":
      return Promise.reject(new Error("The frame has no fields of it"));
  }
}

/** Mounts Stripe's button of one wallet. It opens the sheet of the device. */
export async function mountWallet(
  configuration: CardConfiguration,
  options: WalletOptions,
): Promise<ProviderPart> {
  if (configuration.provider !== "stripe_online")
    throw new Error("Only Stripe has a wallet button");
  const stripe = await stripeClient(configuration, options.locale);
  const { clientSecret } = configuration;
  const elements = stripe.elements({
    clientSecret,
    appearance: stripeAppearance(options.theme),
    locale: options.locale,
  });
  const element = elements.create("expressCheckout", {
    paymentMethods: {
      applePay: options.wallet === "apple_pay" ? "always" : "never",
      googlePay: options.wallet === "google_pay" ? "always" : "never",
      link: "never",
      paypal: "never",
      amazonPay: "never",
      klarna: "never",
    },
    // Stripe takes 40 to 55 pixels.
    buttonHeight: Math.min(55, Math.max(40, options.theme.buttonHeight ?? 48)),
  });
  element.on("ready", (event: { availablePaymentMethods?: unknown }) => {
    if (!event.availablePaymentMethods) options.onUnavailable();
  });
  element.on("loaderror", () => options.onUnavailable());
  element.on(
    "confirm",
    (event: { paymentFailed(payload: { reason: string }): void }) => {
      options.onConfirm();
      void stripe
        .confirmPayment({
          elements,
          clientSecret,
          confirmParams: { return_url: options.returnUrl },
          redirect: "if_required",
        })
        // The sheet of the device waits for an answer, also when a call fails.
        .catch((): StripeResult => ({ error: {} }))
        .then((result) => {
          if (result.error !== undefined)
            event.paymentFailed({ reason: "fail" });
          options.onAnswer(answerOf(result));
        });
    },
  );
  element.mount(options.container);
  return { submit: null, destroy: () => element.destroy() };
}
