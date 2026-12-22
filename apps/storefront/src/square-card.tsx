import React from "react";
import type { CommercePaymentPublicSessionV1 } from "@kiji-kinetics/commerce-client";
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";
import { decimalAmount, money } from "./storefront-basket.tsx";

type SquareError = Readonly<{ message?: string }>;

type SquareCard = Readonly<{
  attach: (selector: string) => Promise<void>;
  destroy: () => Promise<void>;
  tokenize: (
    details: Readonly<{
      amount: string;
      currencyCode: string;
      intent: "CHARGE";
      billingContact: Readonly<Record<string, never>>;
      customerInitiated: boolean;
      sellerKeyedIn: boolean;
    }>,
  ) => Promise<
    | Readonly<{ status: "OK"; token: string }>
    | Readonly<{ status: string; errors?: readonly SquareError[] }>
  >;
}>;

declare global {
  interface Window {
    Square?: Readonly<{
      payments: (
        applicationId: string,
        locationId: string,
      ) => Readonly<{ card: () => Promise<SquareCard> }>;
    }>;
  }
}

export type SquareConfiguration = VariantBy<
  Variant<
    CommercePaymentPublicSessionV1,
    "embedded_public_session"
  >["publicConfiguration"],
  "provider",
  "square_online"
>;

type SquareCardPaymentProps = Readonly<{
  configuration: SquareConfiguration;
  total: Readonly<{ amountMinor: number; currency: string }>;
  onToken: (sourceToken: string) => void;
}>;

type SquareCardPaymentState = Readonly<{
  kind: "loading" | "ready" | "submitting" | "failed";
  message: string | null;
}>;

/**
 * Square's card fields on the shop's page. The payment frame takes cards of
 * KOMOJU only: its policy names no other company's script.
 */
export class SquareCardPayment extends React.Component<
  SquareCardPaymentProps,
  SquareCardPaymentState
> {
  state: SquareCardPaymentState = { kind: "loading", message: null };
  #card: SquareCard | undefined;
  /** Counts the mounts: what an old one loads is not shown. */
  #mount = 0;

  componentDidMount(): void {
    void this.mountCard((this.#mount += 1));
  }

  componentWillUnmount(): void {
    this.#mount += 1;
    if (this.#card !== undefined) void this.#card.destroy();
    this.#card = undefined;
  }

  async mountCard(mount: number): Promise<void> {
    const { environment, applicationId, locationId } = this.props.configuration;
    try {
      await loadSquare(
        environment === "production"
          ? "https://web.squarecdn.com/v1/square.js"
          : "https://sandbox.web.squarecdn.com/v1/square.js",
      );
      if (window.Square === undefined)
        throw new Error("Square payment collection did not load.");
      const card = await window.Square.payments(
        applicationId,
        locationId,
      ).card();
      if (mount !== this.#mount) return void card.destroy();
      this.#card = card;
      await card.attach("#square-card-element");
      if (mount === this.#mount)
        this.setState({ kind: "ready", message: null });
    } catch (error) {
      if (mount === this.#mount)
        this.setState({ kind: "failed", message: squareMessage(error) });
    }
  }

  submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (this.state.kind === "ready") void this.tokenize();
  };

  async tokenize(): Promise<void> {
    const mount = this.#mount;
    if (this.#card === undefined) return;
    this.setState({ kind: "submitting", message: null });
    try {
      const { total } = this.props;
      const answer = await this.#card.tokenize({
        amount: decimalAmount(total),
        currencyCode: total.currency,
        intent: "CHARGE",
        // Square refuses a call without these three. The page gives it no
        // fact of the buyer that the card fields did not ask for.
        billingContact: {},
        customerInitiated: true,
        sellerKeyedIn: false,
      });
      // The buyer left these fields, so this answer pays nothing.
      if (mount !== this.#mount) return;
      if (answer.status === "OK" && "token" in answer)
        return this.props.onToken(answer.token);
      const error = "errors" in answer ? answer.errors?.[0] : undefined;
      this.setState({ kind: "ready", message: squareMessage(error) });
    } catch (error) {
      if (mount === this.#mount)
        this.setState({ kind: "ready", message: squareMessage(error) });
    }
  }

  render(): React.ReactNode {
    const { kind, message } = this.state;
    return (
      <form className="square-card-form" onSubmit={this.submit}>
        <div
          id="square-card-element"
          className="square-card-element"
          aria-label="Card details"
        />
        {message === null ? null : (
          <p className="form-error" role="alert">
            {message}
          </p>
        )}
        <button
          className="primary-button"
          type="submit"
          disabled={kind !== "ready"}
        >
          {kind === "loading"
            ? "Loading secure payment…"
            : kind === "submitting"
              ? "Confirming payment…"
              : `Pay ${money(this.props.total)}`}
        </button>
      </form>
    );
  }
}

function loadSquare(source: string): Promise<void> {
  if (window.Square !== undefined) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = source;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("The secure payment service could not load."));
    };
    document.head.append(script);
  });
}

function squareMessage(error: unknown): string {
  return (
    (error as SquareError | undefined)?.message?.trim() ||
    "Payment details could not be confirmed. Check them and try again."
  );
}
