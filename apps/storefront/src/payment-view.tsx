import React from "react";
import {
  createCheckout,
  type CheckoutResult,
} from "@kiji-kinetics/checkout/client";
import { CheckoutHost } from "@kiji-kinetics/checkout/react";
import type { CafeLanguage } from "./checkout-errors.ts";
import { SquareCardPayment } from "./square-card.tsx";
import type {
  BuyerContext,
  PaymentCollection,
  QuotedCheckout,
  StorefrontConfiguration,
} from "./storefront-types.ts";

/** Where the payment frame is. Only a local run or a journey changes it. */
const CHECKOUT_ORIGIN: unknown = import.meta.env.VITE_CHECKOUT_ORIGIN;

const COPY: Readonly<
  Record<
    CafeLanguage,
    Readonly<{
      heading: string;
      card: string;
      edit: string;
      /** While a payment waits, both end it. */
      cardInstead: string;
      editInstead: string;
    }>
  >
> = {
  en: {
    heading: "Payment",
    card: "Pay by card",
    edit: "Edit order",
    cardInstead: "Cancel this payment and pay by card",
    editInstead: "Cancel this payment and edit the order",
  },
  ja: {
    heading: "お支払い",
    card: "クレジットカードで支払う",
    edit: "注文内容を変更",
    cardInstead: "このお支払いを取り消して、クレジットカードで支払う",
    editInstead: "このお支払いを取り消して、注文内容を変更",
  },
};

type PaymentViewProps = Readonly<{
  config: StorefrontConfiguration;
  context: BuyerContext;
  quote: QuotedCheckout;
  collection: PaymentCollection;
  language: CafeLanguage;
  onResult: (result: CheckoutResult) => void;
  /** Square takes the card of this shop. */
  onSquareCard: () => void;
  onSquareToken: (sourceToken: string) => void;
  onEdit: () => void;
}>;

/** The payment step: the payment frame of Kiji, or Square's card. */
export class PaymentView extends React.Component<
  PaymentViewProps,
  Readonly<{ pending: boolean }>
> {
  state = { pending: false };
  readonly #checkout = createCheckout({
    merchantId: this.props.config.merchantId,
    storefrontId: this.props.config.storefrontId,
    ...(typeof CHECKOUT_ORIGIN === "string" && CHECKOUT_ORIGIN.length > 0
      ? { checkoutOrigin: CHECKOUT_ORIGIN }
      : {}),
  });

  readonly #theme = frameTheme();

  setPending = (pending: boolean): void => this.setState({ pending });

  render(): React.ReactNode {
    const { collection, context, language, quote } = this.props;
    const copy = COPY[language];
    const { pending } = this.state;
    return (
      <section
        className="checkout-card payment-card"
        aria-labelledby="payment-heading"
      >
        <h1 id="payment-heading" tabIndex={-1}>
          {copy.heading}
        </h1>
        {collection.kind === "square" ? (
          <SquareCardPayment
            key={quote.quote.quoteDigest}
            configuration={collection.configuration}
            total={quote.quote.totals.total}
            onToken={this.props.onSquareToken}
          />
        ) : (
          <>
            {collection.squareCard ? (
              <button
                className="primary-button"
                type="button"
                onClick={this.props.onSquareCard}
              >
                {pending ? copy.cardInstead : copy.card}
              </button>
            ) : null}
            <CheckoutHost
              className="payment-frame"
              checkout={this.#checkout}
              checkoutId={quote.checkoutId}
              token={context.session.token}
              locale={language}
              payer={payerOf(context)}
              theme={this.#theme}
              onResult={this.props.onResult}
              onPending={this.setPending}
            />
          </>
        )}
        {collection.kind === "frame" && collection.closed === true ? null : (
          <button
            className="text-button"
            type="button"
            onClick={this.props.onEdit}
          >
            {pending ? copy.editInstead : copy.edit}
          </button>
        )}
      </section>
    );
  }
}

function payerOf(context: BuyerContext) {
  const { email, phone } = context.basket.buyerContact;
  return {
    ...(email.length === 0 ? {} : { email }),
    ...(phone.length === 0 ? {} : { phone }),
  };
}

/** The shop's own look: the colour and the font of its buttons. */
function frameTheme() {
  const button = document.createElement("button");
  button.className = "primary-button";
  button.hidden = true;
  (document.querySelector(".storefront") ?? document.body).append(button);
  const { backgroundColor } = getComputedStyle(button);
  button.remove();
  const pen = document.createElement("canvas").getContext("2d");
  if (pen === null) return {};
  // The theme has colours of another form than the frame takes.
  pen.fillStyle = backgroundColor;
  pen.fillRect(0, 0, 1, 1);
  const accent = [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("");
  return { accent: `#${accent}`, radius: 12, buttonHeight: 52 };
}
