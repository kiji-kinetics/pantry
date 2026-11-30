import React from "react";
import {
  COMMERCE_PAYER_FIELDS,
  missingPayerField,
  type CommerceBuyerPayerV1,
  type CommerceKonbiniStoreV1,
  type CommercePaymentMethodV1,
} from "@purin-labs/commerce-client";
import { FormField } from "./storefront-views.tsx";

/** The method that the buyer chose, and what its provider needs. */
export type PaymentChoice = Readonly<{
  method: CommercePaymentMethodV1;
  payer?: CommerceBuyerPayerV1;
}>;

type PayerField = keyof CommerceBuyerPayerV1;

const METHOD_LABELS: Readonly<Record<CommercePaymentMethodV1, string>> = {
  card: "Card",
  konbini: "Pay at a convenience store",
  bank_transfer: "Bank transfer",
  pay_easy: "Pay-easy",
  paypay: "PayPay",
  rakuten_pay: "Rakuten Pay",
  merpay: "Merpay",
  au_pay: "au PAY",
  d_barai: "d払い",
  paidy: "Paidy",
};

const STORES: readonly Readonly<{
  value: CommerceKonbiniStoreV1;
  label: string;
}>[] = [
  { value: "seven_eleven", label: "7-Eleven" },
  { value: "lawson", label: "Lawson" },
  { value: "family_mart", label: "FamilyMart" },
  { value: "ministop", label: "Ministop" },
  { value: "daily_yamazaki", label: "Daily Yamazaki" },
  { value: "seicomart", label: "Seicomart" },
];

const TEXT_FIELDS: Readonly<
  Record<
    Exclude<PayerField, "konbiniStore">,
    Readonly<{
      label: string;
      type?: "email" | "tel";
      autoComplete: string;
    }>
  >
> = {
  familyName: { label: "Family name", autoComplete: "family-name" },
  givenName: { label: "Given name", autoComplete: "given-name" },
  familyNameKana: { label: "Family name (kana)", autoComplete: "off" },
  givenNameKana: { label: "Given name (kana)", autoComplete: "off" },
  email: { label: "Email", type: "email", autoComplete: "email" },
  phone: { label: "Phone", type: "tel", autoComplete: "tel" },
};

type PaymentMethodChoiceProps = Readonly<{
  /** The methods that the checkout read offers (Plan 98). */
  load: () => Promise<readonly CommercePaymentMethodV1[] | undefined>;
  payLabel: string;
  onPay: (choice: PaymentChoice) => void;
}>;

type PaymentMethodChoiceState = Readonly<{
  methods: readonly CommercePaymentMethodV1[] | undefined;
  method: CommercePaymentMethodV1 | undefined;
  payer: Readonly<Record<string, string>>;
  error: string | null;
}>;

/**
 * The payment methods of a quote: a list when the shop offers more than a
 * card, with the details that the chosen method needs. A shop that offers
 * only a card keeps the one Pay button.
 */
export class PaymentMethodChoice extends React.Component<
  PaymentMethodChoiceProps,
  PaymentMethodChoiceState
> {
  state: PaymentMethodChoiceState = {
    methods: undefined,
    method: undefined,
    payer: {},
    error: null,
  };

  componentDidMount(): void {
    void this.props.load().then(
      (methods) => {
        this.setState({ methods: methods ?? ["card"], method: methods?.[0] });
      },
      () => {
        this.setState({ methods: ["card"], method: "card" });
      },
    );
  }

  changeMethod = (event: React.ChangeEvent<HTMLInputElement>): void => {
    this.setState({
      method: event.currentTarget.value as CommercePaymentMethodV1,
      error: null,
    });
  };

  changePayer = (
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ): void => {
    // Each control's name is `payer-<field>`.
    const field = event.currentTarget.name.replace(/^payer-/u, "");
    const { value } = event.currentTarget;
    this.setState((state) => ({
      payer: { ...state.payer, [field]: value },
      error: null,
    }));
  };

  pay = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const method = this.state.method ?? "card";
    const fields = COMMERCE_PAYER_FIELDS[method];
    const payer: Record<string, string> = {};
    for (const field of fields) payer[field] = this.state.payer[field] ?? "";
    const missing = missingPayerField(method, payer);
    if (missing !== undefined) {
      this.setState({ error: `Enter ${fieldLabel(missing).toLowerCase()}.` });
      return;
    }
    this.props.onPay(
      fields.length === 0
        ? { method }
        : { method, payer: payer as CommerceBuyerPayerV1 },
    );
  };

  render(): React.ReactNode {
    const { methods, method } = this.state;
    if (methods === undefined)
      return (
        <button className="primary-button" type="button" disabled>
          {this.props.payLabel}
        </button>
      );
    if (methods.length === 0)
      return (
        <p className="form-error" role="alert">
          This shop has no way to pay for this order now.
        </p>
      );
    return (
      <form className="payment-method-form" onSubmit={this.pay}>
        {methods.length === 1 ? null : (
          <fieldset className="payment-method-options">
            <legend>How do you want to pay?</legend>
            <div>
              {methods.map((item) => (
                <label key={item}>
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={item}
                    checked={item === method}
                    onChange={this.changeMethod}
                  />
                  <span>{METHOD_LABELS[item]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {method === undefined ? null : this.renderPayer(method)}
        {this.state.error === null ? null : (
          <p className="form-error" role="alert">
            {this.state.error}
          </p>
        )}
        <button className="primary-button" type="submit">
          {this.props.payLabel}
        </button>
      </form>
    );
  }

  renderPayer(method: CommercePaymentMethodV1): React.ReactNode {
    return COMMERCE_PAYER_FIELDS[method].map((field) =>
      field === "konbiniStore" ? (
        <label className="field" htmlFor="payer-konbiniStore" key={field}>
          <span>Store</span>
          <select
            id="payer-konbiniStore"
            name="payer-konbiniStore"
            value={this.state.payer.konbiniStore ?? ""}
            onChange={this.changePayer}
            required
          >
            <option value="" disabled>
              Choose a store
            </option>
            {STORES.map((store) => (
              <option key={store.value} value={store.value}>
                {store.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <FormField
          key={field}
          id={`payer-${field}`}
          label={TEXT_FIELDS[field].label}
          {...(TEXT_FIELDS[field].type === undefined
            ? {}
            : { type: TEXT_FIELDS[field].type })}
          autoComplete={TEXT_FIELDS[field].autoComplete}
          value={this.state.payer[field] ?? ""}
          onChange={this.changePayer}
        />
      ),
    );
  }
}

function fieldLabel(field: PayerField): string {
  return field === "konbiniStore" ? "Store" : TEXT_FIELDS[field].label;
}
