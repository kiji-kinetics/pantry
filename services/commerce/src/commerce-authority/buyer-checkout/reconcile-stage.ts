import type {
  CommercePaymentCaptureResultV1,
  ReconcileCommerceBuyerPaymentV1,
} from "@kiji-kinetics/commerce-client";
import { isOnlinePaymentBinding } from "@kiji-kinetics/commerce-contracts";
import {
  readCheckout,
  readCheckoutPaymentAttempt,
} from "../../checkout-persistence.ts";
import { balanceCheckoutOrder } from "../order-changes.ts";
import {
  buyerCheckoutCanReconcilePayment,
  buyerPaymentAttemptConflicts,
  buyerPaymentAttemptResult,
  buyerPaymentIdentityDigest,
} from "./payments.ts";
import { orderBuyer } from "./placements.ts";
import { timestampAfter } from "../checkout-shared.ts";
import { providerResolutionOutcome } from "../checkout-payment-planning.ts";
import { END_UNANSWERED, isDuePayment } from "../../payments/due-payments.ts";
import type {
  BuyerCheckoutProfileClaims,
  BuyerPaymentResult,
} from "./types.ts";
import { BuyerPlacementStage } from "./placement-stage.ts";

/**
 * Stage 8 of a buyer checkout: the reconciliation of a payment with the provider.
 */
export abstract class BuyerReconcileStage extends BuyerPlacementStage {
  async reconcileBuyerCheckoutPayment(
    input: Readonly<{
      claims: BuyerCheckoutProfileClaims;
      checkoutId: string;
      command: ReconcileCommerceBuyerPaymentV1;
    }>,
  ): Promise<BuyerPaymentResult> {
    let merchant = this.options.readMerchant(input.claims.merchantId);
    if (merchant === undefined) {
      throw new Error("Verified buyer session lost its merchant");
    }
    const identityDigest = buyerPaymentIdentityDigest(input);
    const paymentAttemptId = `payment_attempt_${identityDigest}`;
    const paymentId = `payment_${identityDigest}`;
    const fulfillmentId = `fulfillment_${identityDigest}`;
    const shipmentId = `shipment_${identityDigest}`;
    let checkout = readCheckout(
      this.options.database,
      input.claims.merchantId,
      input.checkoutId,
    );
    // A balance checkout pays an order that exists, so it names that order.
    const balance =
      checkout === undefined ? undefined : balanceCheckoutOrder(checkout);
    const orderId = balance?.orderId ?? `order_${identityDigest}`;
    const readPlacement = () =>
      balance === undefined
        ? this.readBuyerOrderPlacement(
            input.claims.merchantId,
            input.checkoutId,
            input.claims.sessionId,
            input.claims.storefrontId,
            orderId,
            paymentId,
            fulfillmentId,
          )
        : this.readBuyerBalancePlacement(
            input.claims.merchantId,
            input.checkoutId,
            input.claims.sessionId,
            input.claims.storefrontId,
            paymentId,
          );
    if (
      checkout !== undefined &&
      (checkout.lifecycle.quote.checkoutRevision !==
        input.command.checkoutRevision ||
        checkout.lifecycle.quote.quoteDigest !== input.command.quoteDigest)
    ) {
      return {
        kind: "rejected",
        error: {
          code: "idempotency_conflict",
          idempotencyKey: input.command.idempotencyKey,
        },
      };
    }
    let paymentAttempt = readCheckoutPaymentAttempt(
      this.options.database,
      input.claims.merchantId,
      paymentAttemptId,
    );
    if (
      buyerPaymentAttemptConflicts(
        paymentAttempt,
        input.checkoutId,
        input.command,
      )
    ) {
      return {
        kind: "rejected",
        error: {
          code: "idempotency_conflict",
          idempotencyKey: input.command.idempotencyKey,
        },
      };
    }
    const existing = readPlacement();
    if (existing !== undefined) return { kind: "resolved", result: existing };
    const priorResult = buyerPaymentAttemptResult(
      checkout,
      paymentAttempt,
      paymentAttemptId,
      input.claims.sessionId,
      input.claims.storefrontId,
    );
    const waits =
      priorResult !== undefined &&
      priorResult.state !== "declined" &&
      Date.parse(this.options.now()) < Date.parse(priorResult.reconcileAfter);
    // A due payment waits longer than its buyer should, so the buyer can ask
    // at any time. Only a final answer counts before then.
    const asksEarly =
      waits &&
      paymentAttempt !== undefined &&
      isDuePayment(paymentAttempt.lifecycle);
    if (
      priorResult !== undefined &&
      (priorResult.state === "declined" || (waits && !asksEarly))
    ) {
      return { kind: "resolved", result: priorResult };
    }
    if (
      !buyerCheckoutCanReconcilePayment(
        checkout,
        input.claims.sessionId,
        input.claims.storefrontId,
        input.command,
        paymentAttemptId,
      )
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.payment",
        },
      };
    }
    if (
      merchant === undefined ||
      checkout?.lifecycle.state !== "payment_pending" ||
      checkout.lifecycle.paymentAttemptId !== paymentAttemptId ||
      paymentAttempt === undefined ||
      (paymentAttempt.lifecycle.state !== "pending" &&
        paymentAttempt.lifecycle.state !== "processing" &&
        paymentAttempt.lifecycle.state !== "indeterminate" &&
        paymentAttempt.lifecycle.state !== "captured")
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentAttempt",
        },
      };
    }
    const paymentBinding = paymentAttempt.binding.paymentBinding;
    if (!isOnlinePaymentBinding(paymentBinding)) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentBinding",
        },
      };
    }
    if (paymentAttempt.lifecycle.state !== "captured") {
      const { binding } = paymentAttempt;
      const read = async (): Promise<CommercePaymentCaptureResultV1> => {
        try {
          return await this.options.paymentGateway.reconcile({
            merchantId: input.claims.merchantId,
            providerRequestId: binding.providerRequestId,
            paymentAttemptId,
            checkoutId: input.checkoutId,
            idempotencyKey: binding.idempotencyKey,
            paymentBinding,
            money: binding.amount,
            confirmation: input.command.confirmation,
          });
        } catch {
          return unanswered("provider_transport_interrupted");
        }
      };
      const unanswered = (reason: string): CommercePaymentCaptureResultV1 => ({
        schemaVersion: "commerce.payment-capture-result.v1",
        kind: "indeterminate",
        reason,
        reconcileAfter: timestampAfter(this.options.now(), 60),
      });
      let provider = await read();
      if (provider.kind === "declined") {
        // The stock goes back, so nobody may pay it any more: another page can
        // have its card fields open.
        const ended = await this.endForSure(
          input.claims.merchantId,
          paymentAttempt,
        );
        if (ended === "paid") provider = await read();
        if (
          ended === "unavailable" ||
          (ended === "paid" && provider.kind !== "captured")
        )
          provider = unanswered(END_UNANSWERED);
      }
      const placedMeanwhile = readPlacement();
      if (placedMeanwhile !== undefined)
        return { kind: "resolved", result: placedMeanwhile };
      if (
        readCheckout(
          this.options.database,
          input.claims.merchantId,
          input.checkoutId,
        )?.lifecycle.state === "accepted"
      )
        return {
          kind: "rejected",
          error: {
            code: "resource_relationship_invalid",
            field: "buyerCheckout.payment",
          },
        };
      const readAttemptResult = () =>
        buyerPaymentAttemptResult(
          readCheckout(
            this.options.database,
            input.claims.merchantId,
            input.checkoutId,
          ),
          readCheckoutPaymentAttempt(
            this.options.database,
            input.claims.merchantId,
            paymentAttemptId,
          ),
          paymentAttemptId,
          input.claims.sessionId,
          input.claims.storefrontId,
        );
      const meanwhile = readAttemptResult();
      const movedMeanwhile =
        readCheckoutPaymentAttempt(
          this.options.database,
          input.claims.merchantId,
          paymentAttemptId,
        )?.revision !== paymentAttempt.revision;
      // Another check of the same payment recorded its answer first.
      if (
        meanwhile !== undefined &&
        movedMeanwhile &&
        provider.kind !== "captured"
      )
        return { kind: "resolved", result: meanwhile };
      if (asksEarly && provider.kind !== "captured") {
        if (provider.kind === "declined")
          this.endOpenPayment(
            input.claims.merchantId,
            paymentAttemptId,
            provider.reason,
          );
        return {
          kind: "resolved",
          result: readAttemptResult() ?? priorResult,
        };
      }
      if (provider.kind !== "captured") {
        merchant = this.options.readMerchant(input.claims.merchantId);
        checkout = readCheckout(
          this.options.database,
          input.claims.merchantId,
          input.checkoutId,
        );
        paymentAttempt = readCheckoutPaymentAttempt(
          this.options.database,
          input.claims.merchantId,
          paymentAttemptId,
        );
        if (
          merchant === undefined ||
          checkout === undefined ||
          paymentAttempt === undefined
        ) {
          throw new Error("Payment resources disappeared before resolution");
        }
        const resolved = this.resolveCheckoutPayment({
          schemaVersion: "commerce.resolve-checkout-payment.v1",
          merchantId: input.claims.merchantId,
          expectedMerchantRevision: merchant.revision,
          idempotencyKey: `buyer_payment_resolve_${identityDigest}_${paymentAttempt.revision}_${provider.kind}`,
          requestedAt: this.options.now(),
          checkoutId: input.checkoutId,
          checkoutRevision: checkout.revision,
          quoteDigest: input.command.quoteDigest,
          paymentAttemptId,
          paymentAttemptRevision: paymentAttempt.revision,
          outcome: providerResolutionOutcome(provider),
        });
        if (resolved.outcome === "rejected")
          return { kind: "rejected", error: resolved.error };
        const result = readAttemptResult();
        if (result === undefined)
          throw new Error("Applied buyer payment result is unavailable");
        return { kind: "resolved", result };
      }
      merchant = this.options.readMerchant(input.claims.merchantId);
      checkout = readCheckout(
        this.options.database,
        input.claims.merchantId,
        input.checkoutId,
      );
      paymentAttempt = readCheckoutPaymentAttempt(
        this.options.database,
        input.claims.merchantId,
        paymentAttemptId,
      );
      if (
        merchant === undefined ||
        checkout === undefined ||
        paymentAttempt === undefined
      ) {
        throw new Error(
          "Payment resources disappeared before capture recording",
        );
      }
      const recorded = this.recordCheckoutPaymentCapture({
        schemaVersion: "commerce.record-checkout-payment-capture.v1",
        merchantId: input.claims.merchantId,
        expectedMerchantRevision: merchant.revision,
        idempotencyKey: `buyer_payment_capture_record_${identityDigest}`,
        requestedAt: this.options.now(),
        checkoutId: input.checkoutId,
        checkoutRevision: checkout.revision,
        quoteDigest: input.command.quoteDigest,
        paymentAttemptId,
        paymentAttemptRevision: paymentAttempt.revision,
        providerPaymentReference: provider.providerPaymentReference,
        capturedAt: provider.capturedAt,
      });
      if (recorded.outcome === "rejected") {
        // The payment ended while the provider took the money.
        if (paymentAttempt.lifecycle.state === "declined")
          await this.keepLateMoney(
            input.claims.merchantId,
            paymentAttempt,
            provider.providerPaymentReference,
          );
        return { kind: "rejected", error: recorded.error };
      }
    }
    merchant = this.options.readMerchant(input.claims.merchantId);
    checkout = readCheckout(
      this.options.database,
      input.claims.merchantId,
      input.checkoutId,
    );
    paymentAttempt = readCheckoutPaymentAttempt(
      this.options.database,
      input.claims.merchantId,
      paymentAttemptId,
    );
    if (
      merchant === undefined ||
      checkout === undefined ||
      paymentAttempt === undefined ||
      paymentAttempt.lifecycle.state !== "captured"
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.payment",
        },
      };
    }
    const placed = this.placePaidCheckout({
      schemaVersion: "commerce.place-paid-checkout.v1",
      merchantId: input.claims.merchantId,
      expectedMerchantRevision: merchant.revision,
      idempotencyKey: `buyer_paid_checkout_place_${identityDigest}`,
      requestedAt: this.options.now(),
      checkoutId: input.checkoutId,
      checkoutRevision: checkout.revision,
      quoteDigest: input.command.quoteDigest,
      paymentAttemptId,
      paymentAttemptRevision: paymentAttempt.revision,
      orderId,
      paymentId,
      fulfillmentId,
      buyer: orderBuyer(input.claims),
      placement:
        checkout.lifecycle.quote.fulfillment.kind === "pickup"
          ? { kind: "pickup" }
          : { kind: "shipping", shipmentId },
    });
    if (placed.outcome === "rejected")
      return { kind: "rejected", error: placed.error };
    const placement = readPlacement();
    if (placement === undefined)
      throw new Error("Applied buyer placement is unavailable");
    return { kind: "resolved", result: placement };
  }
}
