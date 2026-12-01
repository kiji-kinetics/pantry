import type {
  CommerceBuyerPayerV1,
  CommercePaymentClientConfirmationV1,
  CommerceInPersonCollectionResultV1,
  CommercePaymentRefundResultV1,
  CommercePaymentSessionResultV1,
  CommercePaymentCaptureResultV1,
} from "@kiji-kinetics/commerce-client";
import type {
  CheckoutPaymentProviderBinding,
  CommercePaymentMethodV1,
  InPersonPaymentBinding,
  InPersonPaymentMethod,
  OnlinePaymentBinding,
} from "@kiji-kinetics/commerce-contracts";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import type { CommerceDatabase } from "../database.ts";
import { TEMPLATE_PAYMENT_BINDING_ID } from "../working-payment-bindings.ts";

/** A provider is asked again this long after a slow or lost answer. */
const PROVIDER_RETRY_SECONDS = 60;

type MerchantPaymentRequestBase<
  TBinding extends CheckoutPaymentProviderBinding,
> = Readonly<{
  merchantId: string;
  providerRequestId: string;
  paymentAttemptId: string;
  checkoutId: string;
  idempotencyKey: string;
  money: Readonly<{ amountMinor: number; currency: string }>;
  paymentBinding: TBinding;
}>;

export type MerchantPaymentSessionCommand =
  MerchantPaymentRequestBase<OnlinePaymentBinding> &
    Readonly<{
      expiresAt: string;
      returnUrl: string;
      /** The method that the buyer chose; the binding takes it (Plan 98). */
      paymentMethod: CommercePaymentMethodV1;
      /**
       * What the provider needs to start the method. It is passed only on
       * the request that starts the payment, and Commerce keeps none of it.
       */
      payer?: CommerceBuyerPayerV1;
      /**
       * The latest time that a payment the buyer completes later may wait
       * for: a pickup's ready time, or null when nothing is promised.
       */
      latestPayBy: string | null;
    }>;

export type MerchantPaymentReconciliationCommand =
  MerchantPaymentRequestBase<CheckoutPaymentProviderBinding> &
    Readonly<{
      confirmation: CommercePaymentClientConfirmationV1;
    }>;

export type MerchantInPersonCollectionCommand = Readonly<{
  merchantId: string;
  providerRequestId: string;
  paymentAttemptId: string;
  checkoutId: string;
  idempotencyKey: string;
  money: Readonly<{ amountMinor: number; currency: string }>;
  paymentBinding: InPersonPaymentBinding;
  paymentMethod?: InPersonPaymentMethod;
  expiresAt: string;
  receiptSummary: Readonly<{
    merchantName: string;
    lineCount: number;
  }>;
}>;

export type MerchantPaymentRefundCommand =
  MerchantPaymentRequestBase<CheckoutPaymentProviderBinding> &
    Readonly<{
      orderId: string;
      refundAttemptId: string;
      providerPaymentReference: string;
      refundMoney: Readonly<{ amountMinor: number; currency: string }>;
      reason: string;
      /**
       * What an earlier try of this refund left: the provider's refund while
       * it is pending, or nothing known when its answer was lost. A gateway
       * reads that refund before it asks for a new one.
       */
      earlierTry?:
        | Readonly<{ kind: "processing"; providerRefundReference: string }>
        | Readonly<{ kind: "unknown" }>;
    }>;

/** A payment that the buyer has not paid yet, to end (Plan 98). */
export type MerchantPaymentCancelCommand =
  MerchantPaymentRequestBase<OnlinePaymentBinding>;

/**
 * `cancelled`: the payment can bring no money any more. `paid`: the provider
 * refused because the buyer paid. `not_supported`: the provider cannot end a
 * payment. `unavailable`: no answer now.
 */
export type PaymentCancelResult = Readonly<{
  kind: "cancelled" | "paid" | "not_supported" | "unavailable";
}>;

export interface PaymentGateway {
  /** Ends a payment that the buyer has not paid. Stripe and KOMOJU have it. */
  cancel?(request: MerchantPaymentCancelCommand): Promise<PaymentCancelResult>;
  binding(
    paymentProviderBindingId: string,
    merchantId: string,
  ): Promise<OnlinePaymentBinding | null>;
  createSession(
    request: MerchantPaymentSessionCommand,
  ): Promise<CommercePaymentSessionResultV1>;
  reconcile(
    request: MerchantPaymentReconciliationCommand,
  ): Promise<CommercePaymentCaptureResultV1>;
}

export interface PaymentRefundGateway {
  refund(
    request: MerchantPaymentRefundCommand,
  ): Promise<CommercePaymentRefundResultV1>;
}

/**
 * The port of an outside payment provider (Plan 77 step 2): start a session,
 * reconcile what the buyer did, and refund. A refund first reads the
 * provider's refund of an earlier try (`earlierTry`), so a lost answer is
 * found again. KOMOJU, Stripe, Square and the deterministic test gateway
 * implement it; GMO waits for its own plan. A session request comes again
 * for an open attempt when the buyer reloads the page: a gateway reads the
 * payment that it made, and never makes a second one. Stored value and manual tenders are
 * not providers: the refund engine resolves them in its own transaction.
 */
export type PaymentProvider = PaymentGateway & PaymentRefundGateway;

type BindingAccounts = Readonly<{
  activeBinding(
    merchantId: string,
    paymentProviderBindingId: string,
  ): OnlinePaymentBinding | null;
}>;

/**
 * A gateway of the chain (KOMOJU, Square, Stripe): it claims the bindings of
 * its own accounts and passes every other request to the next gateway.
 */
export abstract class ChainedPaymentGateway<
  Accounts extends BindingAccounts,
> implements PaymentProvider {
  protected readonly accounts: Accounts;
  protected readonly database: CommerceDatabase;
  protected readonly fallback: PaymentProvider;
  protected readonly now: () => string;

  constructor(
    options: Readonly<{
      accounts: Accounts;
      database: CommerceDatabase;
      fallback: PaymentProvider;
      now: () => string;
    }>,
  ) {
    this.accounts = options.accounts;
    this.database = options.database;
    this.fallback = options.fallback;
    this.now = options.now;
  }

  async binding(
    paymentProviderBindingId: string,
    merchantId: string,
  ): Promise<OnlinePaymentBinding | null> {
    return (
      this.accounts.activeBinding(merchantId, paymentProviderBindingId) ??
      this.fallback.binding(paymentProviderBindingId, merchantId)
    );
  }

  abstract createSession(
    request: MerchantPaymentSessionCommand,
  ): Promise<CommercePaymentSessionResultV1>;

  /** A gateway that cannot end a payment passes the request on. */
  async cancel(
    request: MerchantPaymentCancelCommand,
  ): Promise<PaymentCancelResult> {
    return (await this.fallback.cancel?.(request)) ?? { kind: "not_supported" };
  }

  abstract reconcile(
    request: MerchantPaymentReconciliationCommand,
  ): Promise<CommercePaymentCaptureResultV1>;

  abstract refund(
    request: MerchantPaymentRefundCommand,
  ): Promise<CommercePaymentRefundResultV1>;

  protected later(): string {
    return providerRetryAt(this.now());
  }

  protected unavailableSession(reason: string): CommercePaymentSessionResultV1 {
    return unavailableSession(reason, this.now());
  }

  protected indeterminate(reason: string): CommercePaymentCaptureResultV1 {
    return indeterminatePayment(reason, this.now());
  }
}

/** When a provider is asked again after a slow or lost answer. */
export function providerRetryAt(now: string): string {
  return new Date(
    Date.parse(now) + PROVIDER_RETRY_SECONDS * 1_000,
  ).toISOString();
}

/**
 * The answer that a payment app on the counter device returns through the
 * browser (the Square Point of Sale app, Plan 90 Phase 3B). It is a hint: the
 * gateway reads the payment from the provider before it records a capture.
 */
export type InPersonClientHandoffResult = Readonly<{
  handoffReference: string;
  status: "ok" | "error";
  transactionId: string | null;
  clientTransactionId: string | null;
  errorCode: string | null;
}>;

export type InPersonClientHandoffOutcome =
  | "recorded"
  | "already_recorded"
  | "not_found"
  | "reference_mismatch"
  | "result_invalid"
  | "result_conflict"
  | "transaction_already_used";

export interface InPersonCollectionGateway {
  createInPersonCollection(
    request: MerchantInPersonCollectionCommand,
  ): Promise<CommerceInPersonCollectionResultV1>;
  /** Keeps the first answer of a client app handoff for its attempt. */
  recordClientHandoffResult?(
    merchantId: string,
    paymentAttemptId: string,
    result: InPersonClientHandoffResult,
  ): InPersonClientHandoffOutcome;
}

/**
 * The end of the gateway chain: a payment that no provider here runs. Stripe
 * and Square run inside Commerce (Plan 80); any other binding, such as GMO,
 * is refused as unavailable, and no payment goes to another service.
 */
export class UnavailablePaymentGateway
  implements PaymentGateway, PaymentRefundGateway, InPersonCollectionGateway
{
  async binding(): Promise<OnlinePaymentBinding | null> {
    return null;
  }

  async createSession(): Promise<CommercePaymentSessionResultV1> {
    return unavailableSession(
      "payment_provider_unavailable",
      currentTimestamp(),
    );
  }

  async reconcile(): Promise<CommercePaymentCaptureResultV1> {
    return indeterminatePayment(
      "payment_provider_unavailable",
      currentTimestamp(),
    );
  }

  async createInPersonCollection(): Promise<CommerceInPersonCollectionResultV1> {
    return unavailableInPersonCollection("payment_provider_unavailable");
  }

  async refund(): Promise<CommercePaymentRefundResultV1> {
    return rejectedRefund("payment_provider_unavailable");
  }
}

export class DeterministicPaymentGateway
  implements PaymentGateway, PaymentRefundGateway
{
  async cancel(): Promise<PaymentCancelResult> {
    return { kind: "cancelled" };
  }

  readonly #now: () => string;
  readonly #paymentBinding: OnlinePaymentBinding;
  readonly #paymentProviderBindingId: string;

  constructor(
    now: () => string = currentTimestamp,
    paymentBinding: OnlinePaymentBinding = deterministicStripeBinding(),
    paymentProviderBindingId = TEMPLATE_PAYMENT_BINDING_ID,
  ) {
    this.#now = now;
    this.#paymentBinding = paymentBinding;
    this.#paymentProviderBindingId = paymentProviderBindingId;
  }

  async binding(
    paymentProviderBindingId: string,
  ): Promise<OnlinePaymentBinding | null> {
    return paymentProviderBindingId === this.#paymentProviderBindingId
      ? this.#paymentBinding
      : null;
  }

  async createSession(
    request: MerchantPaymentSessionCommand,
  ): Promise<CommercePaymentSessionResultV1> {
    return {
      schemaVersion: "commerce.payment-session-result.v1",
      kind: "ready",
      paymentAttemptId: request.paymentAttemptId,
      session: {
        kind: "embedded_public_session",
        providerSessionReference: `pi_test_${request.providerRequestId}`,
        publicConfiguration: {
          provider: "stripe_online",
          clientSecret: `pi_test_${request.providerRequestId}_secret_deterministic`,
          publishableKey: "pk_test_deterministic",
          connectedAccountId: request.paymentBinding.account.providerAccountId,
        },
        expiresAt: request.expiresAt,
      },
    };
  }

  async reconcile(
    request: MerchantPaymentReconciliationCommand,
  ): Promise<CommercePaymentCaptureResultV1> {
    return {
      schemaVersion: "commerce.payment-capture-result.v1",
      kind: "captured",
      providerPaymentReference: `pi_test_${request.providerRequestId}`,
      capturedAt: this.#now(),
    };
  }

  async refund(
    request: MerchantPaymentRefundCommand,
  ): Promise<CommercePaymentRefundResultV1> {
    return {
      schemaVersion: "commerce.payment-refund-result.v1",
      kind: "refunded",
      providerRefundReference: `re_test_${request.refundAttemptId}`,
      money: request.refundMoney,
      refundedAt: this.#now(),
    };
  }
}

function unavailableInPersonCollection(
  reason: string,
): CommerceInPersonCollectionResultV1 {
  return {
    schemaVersion: "commerce.in-person-collection-result.v1",
    kind: "unavailable",
    reason,
    retryAfter: providerRetryAt(currentTimestamp()),
  };
}

function unavailableSession(
  reason: string,
  now: string,
): CommercePaymentSessionResultV1 {
  return {
    schemaVersion: "commerce.payment-session-result.v1",
    kind: "unavailable",
    reason,
    retryAfter: providerRetryAt(now),
  };
}

function indeterminatePayment(
  reason: string,
  now: string,
): CommercePaymentCaptureResultV1 {
  return {
    schemaVersion: "commerce.payment-capture-result.v1",
    kind: "indeterminate",
    reason,
    reconcileAfter: providerRetryAt(now),
  };
}

/** A refund that the provider refused, or that cannot go to it. */
export function rejectedRefund(reason: string): CommercePaymentRefundResultV1 {
  return {
    schemaVersion: "commerce.payment-refund-result.v1",
    kind: "rejected",
    reason,
  };
}

function deterministicStripeBinding(): VariantBy<
  OnlinePaymentBinding,
  "provider",
  "stripe_online"
> {
  return {
    provider: "stripe_online",
    account: {
      integrationAccountId: "integration_stripe_deterministic",
      providerAccountId: "acct_deterministic",
      environment: "development",
      capabilityRevision: 1,
      country: "JP",
      currency: "JPY",
    },
    collection: "embedded_tokenization",
  };
}

function currentTimestamp(): string {
  return new Date().toISOString();
}
