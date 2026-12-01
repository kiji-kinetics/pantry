import {
  checkoutOnlineSource,
  type CommerceBuyerCheckoutPaymentV1,
  type CommerceBuyerPaymentRefreshV1,
  requireCheckoutProfile,
  type RefreshCommerceBuyerPaymentV1,
} from "@purin-labs/commerce-client";
import {
  paymentPolicyBindingId,
  type Checkout,
  type CheckoutQuoteSnapshot,
} from "@purin-labs/commerce-contracts";

import type { VariantBy } from "@purin-labs/type-utils";

import { buyerSessionDigest } from "../../buyer-session.ts";
import {
  readCheckout,
  readCheckoutPaymentAttempt,
  readCheckoutPaymentAttemptForCheckout,
} from "../../checkout-persistence.ts";
import { readProfile } from "../../checkout-profile-persistence.ts";
import { offeredPaymentMethods } from "../../payments/payment-methods.ts";
import { checkoutHasUnplacedCapture } from "../../payments/unplaced-captures.ts";
import { amountDue } from "../checkout-shared.ts";
import { BuyerMethodChangeStage } from "./method-change-stage.ts";
import { checkoutLatestPayBy } from "./payment-stage.ts";
import type {
  BuyerCheckoutProfileClaims,
  WithoutOrderRecovery,
} from "./types.ts";

/** The state of a buyer's payment; the route adds the order recovery token. */
export type BuyerCheckoutPayment =
  | Exclude<CommerceBuyerCheckoutPaymentV1, Readonly<{ state: "placed" }>>
  | WithoutOrderRecovery<
      VariantBy<CommerceBuyerCheckoutPaymentV1, "state", "placed">
    >;

type BuyerPaymentRefresh = Readonly<{
  answer: CommerceBuyerPaymentRefreshV1["answer"];
  payment: BuyerCheckoutPayment;
}>;

/**
 * Stage 10 of a buyer checkout (Plan 98): what the payment frame reads. It
 * names each state of the checkout, so a reload, a second tab and a buyer who
 * comes back after a webhook read the same thing.
 */
export abstract class BuyerPaymentStateStage extends BuyerMethodChangeStage {
  async readBuyerCheckoutPayment(
    claims: BuyerCheckoutProfileClaims,
    checkoutId: string,
  ): Promise<BuyerCheckoutPayment | undefined> {
    const checkout = this.#ownCheckout(claims, checkoutId);
    if (checkout === undefined) return undefined;
    const { merchantId } = claims;
    const quote = checkout.lifecycle.quote;
    const due = amountDue(quote);
    const base = {
      schemaVersion: "commerce.buyer-checkout-payment.v1" as const,
      checkoutId,
      amountDue: { amountMinor: due.amountMinor, currency: due.currency },
      lines: quote.lines.map((line) => ({
        title: line.title ?? null,
        quantity: line.quantity.amount,
        lineTotal: line.lineTotal,
      })),
      charges: quoteCharges(quote),
    };
    if (checkout.lifecycle.state === "accepted")
      return {
        ...base,
        state: "placed",
        orderId: checkout.lifecycle.orderId,
        placedAt: checkout.lifecycle.acceptedAt,
      };
    if (
      checkoutHasUnplacedCapture(this.options.database, merchantId, checkoutId)
    )
      return { ...base, state: "ended", reason: "payment_received" };
    if (checkout.lifecycle.state === "expired") {
      const last = readCheckoutPaymentAttemptForCheckout(
        this.options.database,
        merchantId,
        checkoutId,
      );
      return {
        ...base,
        state: "ended",
        reason:
          last?.lifecycle.state === "declined" &&
          last.binding.quoteDigest === quote.quoteDigest
            ? "declined"
            : "expired",
      };
    }
    if (
      checkout.lifecycle.state === "quoted" &&
      Date.parse(quote.expiresAt) <= Date.parse(this.options.now())
    )
      return { ...base, state: "ended", reason: "expired" };
    const payable = {
      ...base,
      checkoutRevision: quote.checkoutRevision,
      quoteDigest: quote.quoteDigest,
      quoteExpiresAt: quote.expiresAt,
      methods: await this.#offeredMethods(merchantId, checkout),
    };
    if (checkout.lifecycle.state === "quoted")
      return { ...payable, state: "open" };
    const { paymentAttemptId } = checkout.lifecycle;
    const attempt = readCheckoutPaymentAttempt(
      this.options.database,
      merchantId,
      paymentAttemptId,
    );
    return {
      ...payable,
      state: "paying",
      paymentAttemptId,
      method: attempt?.binding.method ?? "card",
      received: attempt?.lifecycle.state === "captured",
    };
  }

  /**
   * Asks the provider about the payment that the checkout waits for, as its
   * webhook would. A captured payment places the order. A payment that can
   * bring no money any more ends as a change of method does, so the buyer can
   * pay another way. A card that the provider refused changes nothing: the
   * same payment takes the next card.
   */
  async refreshBuyerPayment(
    input: Readonly<{
      claims: BuyerCheckoutProfileClaims;
      checkoutId: string;
      command: RefreshCommerceBuyerPaymentV1;
    }>,
  ): Promise<BuyerPaymentRefresh | undefined> {
    const { claims, checkoutId } = input;
    const { paymentAttemptId } = input.command;
    const checkout = this.#ownCheckout(claims, checkoutId);
    if (checkout === undefined) return undefined;
    const answered = async (answer: BuyerPaymentRefresh["answer"]) => {
      const payment = await this.readBuyerCheckoutPayment(claims, checkoutId);
      return payment === undefined ? undefined : { answer, payment };
    };
    if (
      checkout.lifecycle.state !== "payment_pending" ||
      checkout.lifecycle.paymentAttemptId !== paymentAttemptId
    )
      return answered("settled");
    const settled = await this.settleOnlineCheckoutPayment(
      claims.merchantId,
      paymentAttemptId,
    );
    if (settled.state !== "pending") return answered("settled");
    switch (settled.provider?.kind) {
      case undefined:
      case "indeterminate":
        return answered("unavailable");
      case "processing":
        return answered("waiting");
      case "declined":
        if (settled.provider.reason === PAYMENT_METHOD_REQUIRED)
          return answered("no_payment");
        return (await this.#endPayment(
          claims.merchantId,
          checkoutId,
          paymentAttemptId,
          settled.provider.reason,
        ))
          ? answered("ended")
          : answered("settled");
    }
  }

  // The provider says that the payment can bring no money any more.
  async #endPayment(
    merchantId: string,
    checkoutId: string,
    paymentAttemptId: string,
    reasonCode: string,
  ): Promise<boolean> {
    const merchant = this.options.readMerchant(merchantId);
    const checkout = readCheckout(
      this.options.database,
      merchantId,
      checkoutId,
    );
    const attempt = readCheckoutPaymentAttempt(
      this.options.database,
      merchantId,
      paymentAttemptId,
    );
    if (
      merchant === undefined ||
      checkout?.lifecycle.state !== "payment_pending" ||
      checkout.lifecycle.paymentAttemptId !== paymentAttemptId ||
      attempt === undefined
    )
      return false;
    return (
      this.resolveCheckoutPayment({
        schemaVersion: "commerce.resolve-checkout-payment.v1",
        merchantId,
        expectedMerchantRevision: merchant.revision,
        idempotencyKey: `buyer_payment_end_${paymentAttemptId}_${attempt.revision}`,
        requestedAt: this.options.now(),
        checkoutId,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.lifecycle.quote.quoteDigest,
        paymentAttemptId,
        paymentAttemptRevision: attempt.revision,
        outcome: { kind: "cancelled", reasonCode },
      }).outcome !== "rejected"
    );
  }

  // The checkout of this buyer's session on this storefront.
  #ownCheckout(
    claims: BuyerCheckoutProfileClaims,
    checkoutId: string,
  ): Checkout | undefined {
    const checkout = readCheckout(
      this.options.database,
      claims.merchantId,
      checkoutId,
    );
    const source =
      checkout === undefined ? undefined : checkoutOnlineSource(checkout);
    return source?.storefrontId === claims.storefrontId &&
      source.buyerSessionDigest === buyerSessionDigest(claims.sessionId)
      ? checkout
      : undefined;
  }

  async #offeredMethods(merchantId: string, checkout: Checkout) {
    const reference = requireCheckoutProfile(checkout);
    const profile = readProfile(
      this.options.database,
      merchantId,
      reference.checkoutProfileId,
      reference.revision,
    );
    if (profile === undefined) return [];
    const policy = profile.configuration.paymentPolicy;
    const bindingOf = (bindingId: string) =>
      this.options.paymentGateway.binding(bindingId, merchantId);
    const methods = await offeredPaymentMethods(
      policy,
      bindingOf,
      checkoutLatestPayBy(checkout),
      this.options.now(),
    );
    const offered = [];
    for (const method of methods) {
      const bindingId = paymentPolicyBindingId(policy, method);
      const binding = bindingId === null ? null : await bindingOf(bindingId);
      if (binding !== null)
        offered.push({ method, provider: binding.provider });
    }
    return offered;
  }
}

/** The provider waits for a card: none was charged, or the card was refused. */
const PAYMENT_METHOD_REQUIRED = "payment_method_required";

/** What makes the amount due of the line totals of a quote. */
function quoteCharges(
  quote: CheckoutQuoteSnapshot,
): CommerceBuyerCheckoutPaymentV1["charges"] {
  const { totals } = quote;
  const paid = totals.total.amountMinor - amountDue(quote).amountMinor;
  const charges = [
    {
      kind: "tax" as const,
      // The listed prices can include the tax.
      amountMinor: totals.taxIncluded === true ? 0 : totals.tax.amountMinor,
    },
    { kind: "shipping" as const, amountMinor: totals.shipping.amountMinor },
    { kind: "duty" as const, amountMinor: totals.duty.amountMinor },
    { kind: "stored_value" as const, amountMinor: paid },
  ];
  return charges.flatMap(({ kind, amountMinor }) =>
    amountMinor === 0
      ? []
      : [{ kind, amount: { amountMinor, currency: totals.total.currency } }],
  );
}
