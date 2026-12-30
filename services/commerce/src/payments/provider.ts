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
      paymentMethod: CommercePaymentMethodV1;
      payer?: CommerceBuyerPayerV1;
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
      earlierTry?:
        | Readonly<{ kind: "processing"; providerRefundReference: string }>
        | Readonly<{ kind: "unknown" }>;
    }>;

export type MerchantPaymentCancelCommand =
  MerchantPaymentRequestBase<OnlinePaymentBinding>;

export type PaymentCancelResult = Readonly<{
  kind: "cancelled" | "paid" | "not_supported" | "unavailable";
}>;

export interface PaymentGateway {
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

export type PaymentProvider = PaymentGateway & PaymentRefundGateway;

type BindingAccounts = Readonly<{
  activeBinding(
    merchantId: string,
    paymentProviderBindingId: string,
  ): OnlinePaymentBinding | null;
}>;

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

export function providerRetryAt(now: string): string {
  return new Date(
    Date.parse(now) + PROVIDER_RETRY_SECONDS * 1_000,
  ).toISOString();
}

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
  recordClientHandoffResult?(
    merchantId: string,
    paymentAttemptId: string,
    result: InPersonClientHandoffResult,
  ): InPersonClientHandoffOutcome;
}

export class UnavailablePaymentGateway
  implements PaymentGateway, PaymentRefundGateway, InPersonCollectionGateway
{
  readonly #now: () => string;

  constructor(now: () => string) {
    this.#now = now;
  }

  async binding(): Promise<OnlinePaymentBinding | null> {
    return null;
  }

  async createSession(): Promise<CommercePaymentSessionResultV1> {
    return unavailableSession("payment_provider_unavailable", this.#now());
  }

  async reconcile(): Promise<CommercePaymentCaptureResultV1> {
    return indeterminatePayment("payment_provider_unavailable", this.#now());
  }

  async createInPersonCollection(): Promise<CommerceInPersonCollectionResultV1> {
    return unavailableInPersonCollection(
      "payment_provider_unavailable",
      this.#now(),
    );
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
    now: () => string,
    paymentBinding: OnlinePaymentBinding = deterministicCardBinding(),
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
        providerSessionReference: `session_test_${request.providerRequestId}`,
        publicConfiguration: {
          provider: "komoju_online",
          publishableKey: "pk_test_deterministic",
          sessionId: `session_test_${request.providerRequestId}`,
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
      providerPaymentReference: `payment_test_${request.providerRequestId}`,
      capturedAt: this.#now(),
    };
  }

  async refund(
    request: MerchantPaymentRefundCommand,
  ): Promise<CommercePaymentRefundResultV1> {
    return {
      schemaVersion: "commerce.payment-refund-result.v1",
      kind: "refunded",
      providerRefundReference: `refund_test_${request.refundAttemptId}`,
      money: request.refundMoney,
      refundedAt: this.#now(),
    };
  }
}

function unavailableInPersonCollection(
  reason: string,
  now: string,
): CommerceInPersonCollectionResultV1 {
  return {
    schemaVersion: "commerce.in-person-collection-result.v1",
    kind: "unavailable",
    reason,
    retryAfter: providerRetryAt(now),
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

export function rejectedRefund(reason: string): CommercePaymentRefundResultV1 {
  return {
    schemaVersion: "commerce.payment-refund-result.v1",
    kind: "rejected",
    reason,
  };
}

function deterministicCardBinding(): VariantBy<
  OnlinePaymentBinding,
  "provider",
  "komoju_online"
> {
  return {
    provider: "komoju_online",
    account: {
      integrationAccountId: "integration_deterministic",
      providerAccountId: "account_deterministic",
      environment: "development",
      capabilityRevision: 1,
      country: "JP",
      currency: "JPY",
    },
    methods: ["card"],
  };
}
