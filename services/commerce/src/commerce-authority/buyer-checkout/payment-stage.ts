import {
  parseCheckoutPaymentAttempt,
  requireCheckoutProfile,
  type CreateCommerceBuyerPaymentSessionV1,
  type ResolveCommerceCheckoutPaymentV1,
  type CommerceBuyerV1,
  type CommerceMutationErrorV1,
  type CommercePaymentCaptureResultV1,
} from "@kiji-kinetics/commerce-client";
import {
  isOnlinePaymentBinding,
  missingPayerField,
  paymentBindingMethods,
  paymentPolicyBindingId,
  type Checkout,
  type CheckoutPaymentAttempt,
} from "@kiji-kinetics/commerce-contracts";
import {
  AWAITING_BUYER_PAYMENT,
  PAYMENT_AUTHENTICATION_ABANDONED,
  PAYMENT_AUTHENTICATION_REQUIRED,
  PAYMENT_METHOD_CHANGED,
  PAYMENT_NOT_STARTED,
  PAYMENT_START_REFUSED,
  offeredPaymentMethods,
  offlineMethodFitsPromise,
} from "../../payments/payment-methods.ts";
import {
  END_ABANDONED_MS,
  END_UNANSWERED,
  dueRetryAt,
  endWasAsked,
  paymentAttemptDueAt,
  paymentDueSince,
} from "../../payments/due-payments.ts";
import type { PaymentCancelResult } from "../../payments/provider.ts";
import {
  readCheckout,
  readCheckoutPaymentAttempt,
} from "../../checkout-persistence.ts";
import {
  checkoutHasUnplacedCapture,
  openUnplacedCapture,
  readUnplacedCapture,
} from "../../payments/unplaced-captures.ts";
import { readProfile } from "../../checkout-profile-persistence.ts";
import { amountDue, timestampAfter } from "../checkout-shared.ts";
import { balanceCheckoutOrder } from "../order-changes.ts";
import {
  buyerCheckoutCanStartPayment,
  buyerPaymentAttemptConflicts,
  buyerPaymentIdentityDigest,
} from "./payments.ts";
import { orderBuyer } from "./placements.ts";
import type {
  BuyerCheckoutProfileClaims,
  BuyerCheckoutRecovery,
  BuyerPaymentSessionResult,
} from "./types.ts";
import { BuyerCheckoutRefreshStage } from "./refresh-stage.ts";

/**
 * Stage 6 of a buyer checkout: the payment session and the online settlement.
 */
export abstract class BuyerPaymentStage extends BuyerCheckoutRefreshStage {
  async createBuyerPaymentSession(
    input: Readonly<{
      claims: Readonly<{
        sessionId: string;
        merchantId: string;
        storefrontId: string;
      }> &
        Pick<BuyerCheckoutProfileClaims, "buyer">;
      checkoutId: string;
      command: CreateCommerceBuyerPaymentSessionV1;
    }>,
  ): Promise<BuyerPaymentSessionResult> {
    let merchant = this.options.readMerchant(input.claims.merchantId);
    if (merchant === undefined) {
      throw new Error("Verified buyer session lost its merchant");
    }
    const identityDigest = buyerPaymentIdentityDigest(input);
    const paymentAttemptId = `payment_attempt_${identityDigest}`;
    const method = input.command.method ?? "card";
    let checkout = readCheckout(
      this.options.database,
      input.claims.merchantId,
      input.checkoutId,
    );
    if (
      !buyerCheckoutCanStartPayment(
        checkout,
        input.claims.sessionId,
        input.claims.storefrontId,
        input.command,
      )
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentSession",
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
      ) ||
      // The same key with another method is another payment.
      (paymentAttempt !== undefined &&
        (paymentAttempt.binding.method ?? "card") !== method)
    ) {
      return {
        kind: "rejected",
        error: {
          code: "idempotency_conflict",
          idempotencyKey: input.command.idempotencyKey,
        },
      };
    }
    const checkoutProfile = readProfile(
      this.options.database,
      input.claims.merchantId,
      requireCheckoutProfile(checkout).checkoutProfileId,
      requireCheckoutProfile(checkout).revision,
    );
    if (
      checkoutProfile === undefined ||
      checkoutProfile.lifecycle.state === "draft"
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentBinding",
        },
      };
    }
    // Each method goes to its own binding (Plan 98). A method that the
    // profile does not route is refused before any provider call.
    const bindingId = paymentPolicyBindingId(
      checkoutProfile.configuration.paymentPolicy,
      method,
    );
    if (bindingId === null)
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentMethod",
        },
      };
    const paymentBinding = await this.options.paymentGateway.binding(
      bindingId,
      input.claims.merchantId,
    );
    if (paymentBinding === null) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentBinding",
        },
      };
    }
    const latestPayBy = checkoutLatestPayBy(checkout);
    if (paymentAttempt === undefined) {
      // Money of an earlier payment of this checkout has no order yet, so
      // the buyer must not pay again.
      if (
        checkoutHasUnplacedCapture(
          this.options.database,
          input.claims.merchantId,
          input.checkoutId,
        )
      )
        return {
          kind: "rejected",
          error: {
            code: "resource_relationship_invalid",
            field: "buyerCheckout.paymentReceived",
          },
        };
      // A first start: the method must suit the binding and the promise, and
      // the buyer must give what the provider needs. Each refusal leaves the
      // checkout quoted, so the buyer can still pay another way.
      if (!paymentBindingMethods(paymentBinding).includes(method))
        return {
          kind: "rejected",
          error: {
            code: "resource_relationship_invalid",
            field: "buyerCheckout.paymentMethod",
          },
        };
      if (!offlineMethodFitsPromise(method, latestPayBy, this.options.now()))
        return {
          kind: "rejected",
          error: {
            code: "resource_relationship_invalid",
            field: "buyerCheckout.paymentMethod.pickupTooSoon",
          },
        };
      const missing = missingPayerField(method, input.command.payer);
      if (missing !== undefined)
        return {
          kind: "rejected",
          error: { code: "invalid_command", field: `payer.${missing}` },
        };
    }
    if (checkout.lifecycle.state === "quoted") {
      const started = this.beginCheckoutPayment({
        schemaVersion: "commerce.begin-checkout-payment.v1",
        merchantId: input.claims.merchantId,
        expectedMerchantRevision: merchant.revision,
        idempotencyKey: `buyer_payment_start_${identityDigest}`,
        requestedAt: this.options.now(),
        checkoutId: input.checkoutId,
        checkoutRevision: input.command.checkoutRevision,
        quoteDigest: input.command.quoteDigest,
        paymentAttemptId,
        providerRequestId: `payment_request_${identityDigest}`,
        amount: amountDue(checkout.lifecycle.quote),
        paymentBinding,
        method,
      });
      if (started.outcome === "rejected")
        return { kind: "rejected", error: started.error };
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
    }
    if (
      merchant === undefined ||
      checkout?.lifecycle.state !== "payment_pending" ||
      checkout.lifecycle.paymentAttemptId !== paymentAttemptId ||
      paymentAttempt === undefined ||
      // A reload of an open attempt asks the provider again; the provider
      // reads the payment that it made, and makes no second one.
      (paymentAttempt.lifecycle.state !== "pending" &&
        paymentAttempt.lifecycle.state !== "processing" &&
        paymentAttempt.lifecycle.state !== "indeterminate")
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentSession",
        },
      };
    }
    const attemptPaymentBinding = paymentAttempt.binding.paymentBinding;
    if (
      !isOnlinePaymentBinding(attemptPaymentBinding) ||
      JSON.stringify(attemptPaymentBinding) !== JSON.stringify(paymentBinding)
    ) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentBinding",
        },
      };
    }
    // The order's buyer, so a provider notification can place the order
    // when the buyer does not come back (Plan 76 phase 3).
    this.options.database
      .prepare(
        `INSERT OR IGNORE INTO checkout_payment_settlement (
           merchant_id, payment_attempt_id, checkout_id, buyer_json, created_at
         ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.claims.merchantId,
        paymentAttemptId,
        input.checkoutId,
        JSON.stringify(orderBuyer(input.claims)),
        this.options.now(),
      );
    let providerSession;
    try {
      providerSession = await this.options.paymentGateway.createSession({
        merchantId: input.claims.merchantId,
        providerRequestId: paymentAttempt.binding.providerRequestId,
        paymentAttemptId,
        checkoutId: input.checkoutId,
        idempotencyKey: paymentAttempt.binding.idempotencyKey,
        money: paymentAttempt.binding.amount,
        paymentBinding: attemptPaymentBinding,
        expiresAt: checkout.lifecycle.quote.expiresAt,
        returnUrl: input.command.returnUrl,
        paymentMethod: method,
        ...(input.command.payer === undefined
          ? {}
          : { payer: input.command.payer }),
        latestPayBy,
      });
    } catch {
      providerSession = {
        schemaVersion: "commerce.payment-session-result.v1" as const,
        kind: "unavailable" as const,
        reason: "provider_transport_interrupted",
        retryAfter: timestampAfter(this.options.now(), 60),
      };
    }
    if (
      providerSession.kind === "unavailable" &&
      providerSession.reason === PAYMENT_START_REFUSED
    ) {
      // The provider made nothing, so the checkout does not wait for it: the
      // buyer corrects the details or takes another method at once.
      this.endOpenPayment(
        input.claims.merchantId,
        paymentAttemptId,
        PAYMENT_START_REFUSED,
      );
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentStart",
        },
      };
    }
    if (providerSession.kind === "unavailable") {
      return {
        kind: "resolved",
        result: {
          schemaVersion: "commerce.buyer-payment-session.v1",
          state: "unavailable",
          checkoutId: input.checkoutId,
          retryAfter: providerSession.retryAfter,
        },
      };
    }
    // Another tab can end the payment while the provider makes it, and even
    // pay with another one. Nobody may pay it then, so it ends at the provider
    // too. Without an answer it is asked again, one time: after that, the
    // provider's own deadline ends it, and its money would be a staff item.
    const started = readCheckout(
      this.options.database,
      input.claims.merchantId,
      input.checkoutId,
    );
    if (
      started?.lifecycle.state !== "payment_pending" ||
      started.lifecycle.paymentAttemptId !== paymentAttemptId
    ) {
      if (
        started?.lifecycle.state !== "accepted" ||
        started.lifecycle.paymentAttemptId !== paymentAttemptId
      ) {
        await this.endForSure(input.claims.merchantId, paymentAttempt);
      }
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentSession",
        },
      };
    }
    if (providerSession.paymentAttemptId !== paymentAttemptId) {
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.providerSession",
        },
      };
    }
    return {
      kind: "resolved",
      result: {
        schemaVersion: "commerce.buyer-payment-session.v1",
        state: "ready",
        checkoutId: input.checkoutId,
        checkoutRevision: input.command.checkoutRevision,
        paymentAttemptId,
        session: providerSession.session,
      },
    };
  }

  /** Asks the provider to end a payment that nobody paid (Plan 98). */
  protected async endAtProvider(
    merchantId: string,
    attempt: CheckoutPaymentAttempt,
  ): Promise<PaymentCancelResult["kind"]> {
    const { binding } = attempt;
    if (!isOnlinePaymentBinding(binding.paymentBinding)) return "not_supported";
    const ended = await this.options.paymentGateway.cancel?.({
      merchantId,
      providerRequestId: binding.providerRequestId,
      paymentAttemptId: attempt.paymentAttemptId,
      checkoutId: binding.checkoutId,
      idempotencyKey: binding.idempotencyKey,
      money: binding.amount,
      paymentBinding: binding.paymentBinding,
    });
    return ended?.kind ?? "not_supported";
  }

  /** Asks the provider one more time when the first answer does not come. */
  protected async endForSure(
    merchantId: string,
    attempt: CheckoutPaymentAttempt,
  ): Promise<PaymentCancelResult["kind"]> {
    const ended = await this.endAtProvider(merchantId, attempt);
    return ended === "unavailable"
      ? this.endAtProvider(merchantId, attempt)
      : ended;
  }

  /**
   * Ends the payment that a checkout waits for, after the provider ended it:
   * while the quote lasts, the checkout is quoted again. False: the checkout
   * does not wait for it any more.
   */
  protected endOpenPayment(
    merchantId: string,
    paymentAttemptId: string,
    reasonCode: string,
  ): boolean {
    const merchant = this.options.readMerchant(merchantId);
    const attempt = readCheckoutPaymentAttempt(
      this.options.database,
      merchantId,
      paymentAttemptId,
    );
    const checkout =
      attempt === undefined
        ? undefined
        : readCheckout(
            this.options.database,
            merchantId,
            attempt.binding.checkoutId,
          );
    if (
      merchant === undefined ||
      attempt === undefined ||
      checkout?.lifecycle.state !== "payment_pending" ||
      checkout.lifecycle.paymentAttemptId !== paymentAttemptId
    )
      return false;
    return (
      this.resolveCheckoutPayment({
        schemaVersion: "commerce.resolve-checkout-payment.v1",
        merchantId,
        expectedMerchantRevision: merchant.revision,
        idempotencyKey: `payment_end_${paymentAttemptId}_${attempt.revision}`,
        requestedAt: this.options.now(),
        checkoutId: checkout.checkoutId,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.lifecycle.quote.quoteDigest,
        paymentAttemptId,
        paymentAttemptRevision: attempt.revision,
        outcome: { kind: "cancelled", reasonCode },
      }).outcome !== "rejected"
    );
  }

  #openStaffItem(
    merchantId: string,
    attempt: CheckoutPaymentAttempt,
    reason: string,
    providerPaymentReference: string,
  ): void {
    openUnplacedCapture(this.options.database, merchantId, {
      paymentAttemptId: attempt.paymentAttemptId,
      checkoutId: attempt.binding.checkoutId,
      amount: attempt.binding.amount,
      providerPaymentReference,
      reason,
      openedAt: this.options.now(),
    });
  }

  /** The provider took the money of a payment that has ended meanwhile. */
  protected async keepLateMoney(
    merchantId: string,
    attempt: CheckoutPaymentAttempt,
    providerPaymentReference: string,
  ): Promise<void> {
    this.#openStaffItem(
      merchantId,
      attempt,
      "checkout_expired",
      providerPaymentReference,
    );
    await this.#endOtherPayment(merchantId, attempt.binding.checkoutId);
  }

  // Money came that has no order. Another payment of the same checkout must
  // not take more, so it ends too; one that is paid is settled as usual.
  async #endOtherPayment(
    merchantId: string,
    checkoutId: string,
  ): Promise<void> {
    const checkout = readCheckout(
      this.options.database,
      merchantId,
      checkoutId,
    );
    const attempt =
      checkout?.lifecycle.state === "payment_pending"
        ? readCheckoutPaymentAttempt(
            this.options.database,
            merchantId,
            checkout.lifecycle.paymentAttemptId,
          )
        : undefined;
    if (
      attempt === undefined ||
      (await this.endForSure(merchantId, attempt)) !== "cancelled"
    )
      return;
    this.endOpenPayment(
      merchantId,
      attempt.paymentAttemptId,
      PAYMENT_METHOD_CHANGED,
    );
  }

  /**
   * The buyer's checkout read, with the methods that the buyer can pay with
   * now (Plan 98), so the page can draw the list.
   */
  async readBuyerCheckout(
    claims: BuyerCheckoutProfileClaims,
    checkoutId: string,
  ): Promise<BuyerCheckoutRecovery | undefined> {
    const recovery = this.readBuyerRecoverableCheckout(claims, checkoutId);
    const checkout = readCheckout(
      this.options.database,
      claims.merchantId,
      checkoutId,
    );
    if (recovery === undefined || checkout === undefined) return recovery;
    const reference = requireCheckoutProfile(checkout);
    const profile = readProfile(
      this.options.database,
      claims.merchantId,
      reference.checkoutProfileId,
      reference.revision,
    );
    if (profile === undefined) return recovery;
    const paymentMethods = await offeredPaymentMethods(
      profile.configuration.paymentPolicy,
      (bindingId) =>
        this.options.paymentGateway.binding(bindingId, claims.merchantId),
      checkoutLatestPayBy(checkout),
      this.options.now(),
    );
    return { ...recovery, paymentMethods };
  }

  /**
   * Settles an online payment from a provider notification, or from the
   * `payment_due` pass when the payment is due. A captured payment places the
   * order that the buyer's reconcile makes, so the buyer later reads the same
   * placement. Any other answer is written only when the attempt is due: the
   * quote expired, and a slow or lost answer reached its `reconcileAfter`.
   * Before that the buyer can still try another card on the same session, so
   * a declined card keeps the holds. A capture that cannot become an order
   * is a staff item (spec section 12); Commerce does not refund it.
   */
  async settleOnlineCheckoutPayment(
    merchantId: string,
    paymentAttemptId: string,
  ): Promise<OnlineSettlement> {
    const settlement = this.options.database
      .prepare(
        `SELECT checkout_id AS checkoutId, buyer_json AS buyerJson
         FROM checkout_payment_settlement
         WHERE merchant_id = ? AND payment_attempt_id = ?`,
      )
      .get<Readonly<{ checkoutId: string; buyerJson: string }>>(
        merchantId,
        paymentAttemptId,
      );
    const prefix = "payment_attempt_";
    if (settlement === undefined || !paymentAttemptId.startsWith(prefix))
      return { state: "not_found" };
    if (
      readUnplacedCapture(
        this.options.database,
        merchantId,
        paymentAttemptId,
      ) !== undefined
    )
      return { state: "unplaced" };
    const identityDigest = paymentAttemptId.slice(prefix.length);
    const read = () => ({
      merchant: this.options.readMerchant(merchantId),
      checkout: readCheckout(
        this.options.database,
        merchantId,
        settlement.checkoutId,
      ),
      paymentAttempt: readCheckoutPaymentAttempt(
        this.options.database,
        merchantId,
        paymentAttemptId,
      ),
    });
    let { merchant, checkout, paymentAttempt } = read();
    if (
      merchant === undefined ||
      checkout === undefined ||
      paymentAttempt === undefined ||
      !isOnlinePaymentBinding(paymentAttempt.binding.paymentBinding)
    )
      return { state: "not_found" };
    const attempt = paymentAttempt;
    const binding = attempt.binding;
    const paymentBinding = binding.paymentBinding;
    const unplaced = (
      reason: string,
      providerPaymentReference: string,
    ): Readonly<{ state: "unplaced" }> => {
      this.#openStaffItem(
        merchantId,
        attempt,
        reason,
        providerPaymentReference,
      );
      return { state: "unplaced" };
    };
    const reconcile = async () => {
      try {
        return await this.options.paymentGateway.reconcile({
          merchantId,
          providerRequestId: binding.providerRequestId,
          paymentAttemptId,
          checkoutId: settlement.checkoutId,
          idempotencyKey: binding.idempotencyKey,
          paymentBinding,
          money: binding.amount,
          confirmation: { kind: "provider_ui_completed" },
        });
      } catch {
        return undefined;
      }
    };
    if (
      checkout.lifecycle.state === "accepted" &&
      checkout.lifecycle.paymentAttemptId === paymentAttemptId
    )
      return { state: "placed" };
    const waitsForPayment = (current: Checkout | undefined) =>
      current?.lifecycle.state === "payment_pending" &&
      current.lifecycle.paymentAttemptId === paymentAttemptId;
    if (
      checkout.lifecycle.state !== "payment_pending" ||
      !waitsForPayment(checkout)
    ) {
      // The checkout went on without this payment: it ended, it is quoted
      // again, or another payment placed it. If the buyer paid on the
      // provider after all, the money has no order.
      const late = await reconcile();
      if (late === undefined || late.kind === "indeterminate")
        return { state: "unanswered" };
      if (late.kind !== "captured") return { state: "not_found" };
      await this.keepLateMoney(
        merchantId,
        attempt,
        late.providerPaymentReference,
      );
      return { state: "unplaced" };
    }
    const quote = checkout.lifecycle.quote;
    const quoteDigest = quote.quoteDigest;
    if (paymentAttempt.lifecycle.state !== "captured") {
      let provider = await reconcile();
      if (provider === undefined)
        return {
          state: waitsForPayment(read().checkout) ? "pending" : "unanswered",
        };
      ({ merchant, checkout, paymentAttempt } = read());
      if (
        merchant === undefined ||
        checkout === undefined ||
        paymentAttempt === undefined
      )
        return { state: "not_found" };
      let outcome: DueOutcome | null = null;
      const revision = paymentAttempt.revision;
      const dueSince = paymentDueSince(
        paymentAttempt.lifecycle,
        quote.expiresAt,
        this.options.now(),
      );
      if (
        provider.kind !== "captured" &&
        checkout.lifecycle.state === "payment_pending" &&
        checkout.lifecycle.paymentAttemptId === paymentAttemptId &&
        dueSince !== null
      ) {
        outcome = dueOutcome(
          provider,
          quote.expiresAt,
          dueRetryAt(dueSince, this.options.now(), paymentBinding.provider),
          this.options.now(),
        );
        if (outcome.kind === "declined") {
          // The holds go back, so nobody may pay it any more: a page with open
          // card fields can be anywhere.
          const ended = await this.endAtProvider(merchantId, paymentAttempt);
          if (ended === "paid") provider = (await reconcile()) ?? provider;
          const now = this.options.now();
          const waited = Date.parse(now) - Date.parse(dueSince);
          // The first end without an answer is asked again, also when the
          // reads before it had none for long.
          const isFirst = !endWasAsked(paymentAttempt.lifecycle);
          // The provider has the money of a paid payment, so it never ends as
          // a decline.
          if (
            ended === "paid" ||
            (ended === "unavailable" && (isFirst || waited < END_ABANDONED_MS))
          )
            outcome = {
              kind: "indeterminate",
              reasonCode: END_UNANSWERED,
              reconcileAfter: dueRetryAt(
                isFirst ? now : dueSince,
                now,
                paymentBinding.provider,
              ),
            };
          ({ merchant, checkout, paymentAttempt } = read());
          if (
            merchant === undefined ||
            checkout === undefined ||
            paymentAttempt === undefined
          )
            return { state: "not_found" };
        }
      }
      // The buyer's own reconcile may have finished while the provider
      // answered.
      if (
        checkout.lifecycle.state === "accepted" &&
        checkout.lifecycle.paymentAttemptId === paymentAttemptId
      )
        return { state: "placed" };
      if (provider.kind !== "captured") {
        const now = this.options.now();
        if (
          !waitsForPayment(checkout) &&
          (provider.kind === "indeterminate" ||
            outcome?.kind === "indeterminate")
        )
          return { state: "unanswered" };
        if (
          outcome === null ||
          checkout.lifecycle.state !== "payment_pending" ||
          // A buyer's check recorded its answer while the provider ended it.
          paymentAttempt.revision !== revision
        )
          return { state: "pending", provider };
        const resolved = this.resolveCheckoutPayment({
          schemaVersion: "commerce.resolve-checkout-payment.v1",
          merchantId,
          expectedMerchantRevision: merchant.revision,
          idempotencyKey: `payment_due_resolve_${identityDigest}_${paymentAttempt.revision}_${outcome.kind}`,
          requestedAt: now,
          checkoutId: settlement.checkoutId,
          checkoutRevision: checkout.revision,
          quoteDigest,
          paymentAttemptId,
          paymentAttemptRevision: paymentAttempt.revision,
          outcome,
        });
        if (resolved.outcome === "rejected") {
          console.warn(
            "commerce.payment_due_refused",
            paymentAttemptId,
            JSON.stringify(resolved.error),
          );
          return { state: "pending" };
        }
        return outcome.kind === "declined"
          ? { state: "declined" }
          : { state: "pending", provider };
      }
      if (paymentAttempt.lifecycle.state !== "captured") {
        const recorded = this.recordCheckoutPaymentCapture({
          schemaVersion: "commerce.record-checkout-payment-capture.v1",
          merchantId,
          expectedMerchantRevision: merchant.revision,
          idempotencyKey: `payment_settlement_capture_${identityDigest}`,
          requestedAt: this.options.now(),
          checkoutId: settlement.checkoutId,
          checkoutRevision: checkout.revision,
          quoteDigest,
          paymentAttemptId,
          paymentAttemptRevision: paymentAttempt.revision,
          providerPaymentReference: provider.providerPaymentReference,
          capturedAt: provider.capturedAt,
        });
        if (recorded.outcome === "rejected")
          return unplaced(
            refusalReason(recorded.error),
            provider.providerPaymentReference,
          );
        ({ merchant, checkout, paymentAttempt } = read());
        if (
          merchant === undefined ||
          checkout === undefined ||
          paymentAttempt === undefined
        )
          return { state: "not_found" };
      }
    }
    if (paymentAttempt.lifecycle.state !== "captured")
      return { state: "pending" };
    const balance = balanceCheckoutOrder(checkout);
    const placed = this.placePaidCheckout({
      schemaVersion: "commerce.place-paid-checkout.v1",
      merchantId,
      expectedMerchantRevision: merchant.revision,
      idempotencyKey: `payment_settlement_place_${identityDigest}`,
      requestedAt: this.options.now(),
      checkoutId: settlement.checkoutId,
      checkoutRevision: checkout.revision,
      quoteDigest,
      paymentAttemptId,
      paymentAttemptRevision: paymentAttempt.revision,
      orderId: balance?.orderId ?? `order_${identityDigest}`,
      paymentId: `payment_${identityDigest}`,
      fulfillmentId: `fulfillment_${identityDigest}`,
      buyer: JSON.parse(settlement.buyerJson) as CommerceBuyerV1,
      placement:
        checkout.lifecycle.quote.fulfillment.kind === "pickup"
          ? { kind: "pickup" }
          : { kind: "shipping", shipmentId: `shipment_${identityDigest}` },
    });
    return placed.outcome === "rejected"
      ? unplaced(
          refusalReason(placed.error),
          paymentAttempt.lifecycle.providerPaymentReference,
        )
      : { state: "placed" };
  }

  /**
   * The `payment_due` pass of the alarm (Refactor 15, refactor 10): settles
   * each online payment that Commerce runs and that is due, so a checkout
   * whose buyer left after a declined card releases its holds. A capture
   * that the buyer's reconcile did not place is due at once. Returns when
   * the next payment is due, or null when no checkout waits for a payment.
   */
  async reconcileDuePayments(): Promise<string | null> {
    const now = this.options.now();
    let settled = 0;
    for (const payment of this.#openPayments()) {
      if (payment.dueAt > now || settled === DUE_PAYMENTS_PER_PASS) break;
      settled += 1;
      try {
        await this.settleOnlineCheckoutPayment(
          payment.merchantId,
          payment.paymentAttemptId,
        );
      } catch (error) {
        console.warn(
          "commerce.payment_due_failed",
          payment.paymentAttemptId,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return this.#openPayments()[0]?.dueAt ?? null;
  }

  // The online payments that Commerce runs for checkouts that wait for
  // them, with no staff item, the earliest due first.
  #openPayments(): readonly Readonly<{
    merchantId: string;
    paymentAttemptId: string;
    dueAt: string;
  }>[] {
    return this.options.database
      .prepare(
        `SELECT checkout.merchant_id AS merchantId,
                attempt.payment_attempt_id AS paymentAttemptId,
                json_extract(checkout.checkout_json, '$.lifecycle.quote.expiresAt')
                  AS expiresAt,
                attempt.payment_attempt_json AS attemptJson
         FROM buyer_checkout AS checkout
         JOIN checkout_payment_settlement AS settlement
           ON settlement.merchant_id = checkout.merchant_id
          AND settlement.checkout_id = checkout.checkout_id
         JOIN checkout_payment_attempt AS attempt
           ON attempt.merchant_id = settlement.merchant_id
          AND attempt.payment_attempt_id = settlement.payment_attempt_id
         WHERE checkout.lifecycle_state = 'payment_pending'
           AND attempt.payment_attempt_id =
             json_extract(checkout.checkout_json, '$.lifecycle.paymentAttemptId')
           AND NOT EXISTS (
             SELECT 1 FROM checkout_capture_unplaced AS unplaced
             WHERE unplaced.merchant_id = attempt.merchant_id
               AND unplaced.payment_attempt_id = attempt.payment_attempt_id
           )`,
      )
      .all<
        Readonly<{
          merchantId: string;
          paymentAttemptId: string;
          expiresAt: string;
          attemptJson: string;
        }>
      >()
      .map((row) => ({
        merchantId: row.merchantId,
        paymentAttemptId: row.paymentAttemptId,
        dueAt: paymentAttemptDueAt(
          parseCheckoutPaymentAttempt(JSON.parse(row.attemptJson)).lifecycle,
          row.expiresAt,
        ),
      }))
      .sort(
        (left, right) =>
          left.dueAt.localeCompare(right.dueAt) ||
          left.paymentAttemptId.localeCompare(right.paymentAttemptId),
      );
  }
}

/**
 * A pickup promises a time, so a payment that the buyer completes later must
 * be due before it; nothing is promised for a shipment.
 */
export function checkoutLatestPayBy(checkout: Checkout): string | null {
  const fulfillment = checkout.lifecycle.quote.fulfillment;
  return fulfillment.kind === "pickup" ? fulfillment.promise.readyAt : null;
}

/** `provider`: what the provider answered, when it took no money. */
type OnlineSettlement =
  | Readonly<{
      state: "placed" | "declined" | "unplaced" | "unanswered" | "not_found";
    }>
  | Readonly<{
      state: "pending";
      provider?: Exclude<
        CommercePaymentCaptureResultV1,
        Readonly<{ kind: "captured" }>
      >;
    }>;

/** The payments that one alarm pass settles; the rest wait for the next. */
const DUE_PAYMENTS_PER_PASS = 20;

/**
 * A buyer who leaves a card authentication that the provider still waits
 * for: an hour after the quote expired, the payment is declined.
 */
const AUTHENTICATION_ABANDONED_MS = 3_600_000;

type DueOutcome = ResolveCommerceCheckoutPaymentV1["outcome"];

// What a due attempt records for an answer other than a capture.
function dueOutcome(
  provider: Exclude<
    CommercePaymentCaptureResultV1,
    Readonly<{ kind: "captured" }>
  >,
  quoteExpiresAt: string,
  retryAt: string,
  now: string,
): DueOutcome {
  if (provider.kind === "declined")
    return { kind: "declined", reasonCode: provider.reason };
  const abandonedAt = new Date(
    Date.parse(quoteExpiresAt) + AUTHENTICATION_ABANDONED_MS,
  ).toISOString();
  if (
    provider.kind === "processing" &&
    provider.reason === PAYMENT_AUTHENTICATION_REQUIRED &&
    now >= abandonedAt
  )
    return { kind: "declined", reasonCode: PAYMENT_AUTHENTICATION_ABANDONED };
  if (
    provider.kind === "indeterminate" &&
    provider.reason === PAYMENT_NOT_STARTED
  )
    return { kind: "declined", reasonCode: PAYMENT_NOT_STARTED };
  if (provider.kind === "indeterminate")
    return {
      kind: "indeterminate",
      reasonCode: provider.reason,
      reconcileAfter: retryAt,
    };
  return {
    kind: "processing",
    reasonCode: provider.reason,
    reconcileAfter:
      provider.reason === AWAITING_BUYER_PAYMENT
        ? provider.reconcileAfter
        : provider.reason === PAYMENT_AUTHENTICATION_REQUIRED
          ? earlier(retryAt, abandonedAt)
          : retryAt,
  };
}

function earlier(left: string, right: string): string {
  return left < right ? left : right;
}

function refusalReason(error: CommerceMutationErrorV1): string {
  return "field" in error && typeof error.field === "string"
    ? `${error.code} ${error.field}`
    : error.code;
}
