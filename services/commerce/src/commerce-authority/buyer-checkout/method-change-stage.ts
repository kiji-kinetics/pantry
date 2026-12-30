import {
  checkoutOnlineSource,
  type CancelCommerceBuyerPaymentV1,
  type CommerceBuyerPaymentCancellationV1,
  type CommerceMutationErrorV1,
} from "@kiji-kinetics/commerce-client";
import { isOnlinePaymentBinding } from "@kiji-kinetics/commerce-contracts";

import { buyerSessionDigest } from "../../buyer-session.ts";
import {
  readCheckout,
  readCheckoutPaymentAttempt,
} from "../../checkout-persistence.ts";
import { PAYMENT_METHOD_CHANGED } from "../../payments/payment-methods.ts";
import { timestampAfter } from "../checkout-shared.ts";
import { BuyerReconcileStage } from "./reconcile-stage.ts";
import type { BuyerCheckoutProfileClaims } from "./types.ts";

export type BuyerPaymentCancellationResult =
  | Readonly<{ kind: "resolved"; result: CommerceBuyerPaymentCancellationV1 }>
  | Readonly<{ kind: "rejected"; error: CommerceMutationErrorV1 }>;

const RETRY_SECONDS = 60;

export abstract class BuyerMethodChangeStage extends BuyerReconcileStage {
  async cancelBuyerPayment(
    input: Readonly<{
      claims: BuyerCheckoutProfileClaims;
      checkoutId: string;
      command: CancelCommerceBuyerPaymentV1;
    }>,
  ): Promise<BuyerPaymentCancellationResult> {
    const { merchantId, sessionId, storefrontId } = input.claims;
    const { paymentAttemptId } = input.command;
    const answer = (
      state: "cancelled" | "placed",
    ): BuyerPaymentCancellationResult => ({
      kind: "resolved",
      result: {
        schemaVersion: "commerce.buyer-payment-cancellation.v1",
        state,
        checkoutId: input.checkoutId,
        paymentAttemptId,
      },
    });
    const refused = (field: string): BuyerPaymentCancellationResult => ({
      kind: "rejected",
      error: { code: "resource_relationship_invalid", field },
    });
    const checkout = readCheckout(
      this.options.database,
      merchantId,
      input.checkoutId,
    );
    const attempt = readCheckoutPaymentAttempt(
      this.options.database,
      merchantId,
      paymentAttemptId,
    );
    const source =
      checkout === undefined ? undefined : checkoutOnlineSource(checkout);
    if (
      checkout === undefined ||
      attempt === undefined ||
      source?.storefrontId !== storefrontId ||
      source.buyerSessionDigest !== buyerSessionDigest(sessionId) ||
      attempt.binding.checkoutId !== input.checkoutId
    )
      return refused("buyerCheckout.paymentCancellation");
    if (
      checkout.lifecycle.state === "accepted" &&
      checkout.lifecycle.paymentAttemptId === paymentAttemptId
    )
      return answer("placed");
    if (attempt.lifecycle.state === "declined") return answer("cancelled");
    const paymentBinding = attempt.binding.paymentBinding;
    if (
      checkout.lifecycle.state !== "payment_pending" ||
      checkout.lifecycle.paymentAttemptId !== paymentAttemptId ||
      !isOnlinePaymentBinding(paymentBinding)
    )
      return refused("buyerCheckout.paymentCancellation");
    const now = this.options.now();
    const ended =
      attempt.lifecycle.state === "captured"
        ? "paid"
        : await this.endAtProvider(merchantId, attempt);
    switch (ended) {
      case "not_supported":
        return refused("buyerCheckout.paymentMethodChange");
      case "unavailable":
        return {
          kind: "resolved",
          result: {
            schemaVersion: "commerce.buyer-payment-cancellation.v1",
            state: "unavailable",
            checkoutId: input.checkoutId,
            paymentAttemptId,
            retryAfter: timestampAfter(now, RETRY_SECONDS),
          },
        };
      case "paid": {
        const settled = await this.settleOnlineCheckoutPayment(
          merchantId,
          paymentAttemptId,
        );
        return settled.state === "placed"
          ? answer("placed")
          : refused("buyerCheckout.paymentCaptured");
      }
      case "cancelled": {
        if (
          this.endOpenPayment(
            merchantId,
            paymentAttemptId,
            PAYMENT_METHOD_CHANGED,
          )
        )
          return answer("cancelled");
        return readCheckoutPaymentAttempt(
          this.options.database,
          merchantId,
          paymentAttemptId,
        )?.lifecycle.state === "declined"
          ? answer("cancelled")
          : refused("buyerCheckout.paymentCancellation");
      }
    }
  }
}
