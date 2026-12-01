import {
  checkoutOnlineSource,
  type CancelCommerceBuyerPaymentV1,
  type CommerceBuyerPaymentCancellationV1,
  type CommerceMutationErrorV1,
} from "@purin-labs/commerce-client";
import { isOnlinePaymentBinding } from "@purin-labs/commerce-contracts";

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

/** How long a buyer waits before asking again after no provider answer. */
const RETRY_SECONDS = 60;

/**
 * Stage 9 of a buyer checkout (Plan 98): a change of method. A buyer whose
 * payment is not paid (card fields, a voucher, a bank transfer or a wallet
 * app) can pay another way. The provider ends the payment first. If the
 * provider refuses because the buyer already paid, the payment is taken as
 * usual and the order is placed. After the end, the attempt is declined
 * (`payment_method_changed`). While the quote lasts, the checkout is quoted
 * again under its next revision and keeps its holds; later the checkout ends,
 * so the buyer's page quotes again. A payment that the provider still takes
 * later becomes an unplaced capture.
 */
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
    // A repeat answers what happened the first time.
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
        ? { kind: "paid" as const }
        : ((await this.options.paymentGateway.cancel?.({
            merchantId,
            providerRequestId: attempt.binding.providerRequestId,
            paymentAttemptId,
            checkoutId: input.checkoutId,
            idempotencyKey: attempt.binding.idempotencyKey,
            money: attempt.binding.amount,
            paymentBinding,
          })) ?? { kind: "not_supported" as const });
    switch (ended.kind) {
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
        // The buyer paid before the change: the payment is taken as usual.
        const settled = await this.settleOnlineCheckoutPayment(
          merchantId,
          paymentAttemptId,
        );
        return settled.state === "placed"
          ? answer("placed")
          : refused("buyerCheckout.paymentCaptured");
      }
      case "cancelled": {
        const merchant = this.options.readMerchant(merchantId);
        if (merchant === undefined)
          throw new Error("Verified buyer session lost its merchant");
        const resolved = this.resolveCheckoutPayment({
          schemaVersion: "commerce.resolve-checkout-payment.v1",
          merchantId,
          expectedMerchantRevision: merchant.revision,
          idempotencyKey: `buyer_payment_cancel_${paymentAttemptId}_${attempt.revision}`,
          requestedAt: this.options.now(),
          checkoutId: input.checkoutId,
          checkoutRevision: checkout.revision,
          quoteDigest: checkout.lifecycle.quote.quoteDigest,
          paymentAttemptId,
          paymentAttemptRevision: attempt.revision,
          outcome: { kind: "cancelled", reasonCode: PAYMENT_METHOD_CHANGED },
        });
        if (resolved.outcome !== "rejected") return answer("cancelled");
        // Another tab or the provider's webhook moved the payment meanwhile.
        const ended = readCheckoutPaymentAttempt(
          this.options.database,
          merchantId,
          paymentAttemptId,
        );
        return ended?.lifecycle.state === "declined"
          ? answer("cancelled")
          : { kind: "rejected", error: resolved.error };
      }
    }
  }
}
