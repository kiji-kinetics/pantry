import type {
  CommerceKonbiniStoreV1,
  CommercePaymentMethodV1,
  PaymentEnvironment,
} from "@kiji-kinetics/commerce-contracts";
import {
  parseCancelCommerceBuyerPaymentV1,
  parseCommerceBuyerCheckoutPaymentV1,
  parseCommerceBuyerPaymentCancellationV1,
  parseCommerceBuyerPaymentRefreshV1,
  parseRefreshCommerceBuyerPaymentV1,
  type CancelCommerceBuyerPaymentV1,
  type CommerceBuyerCheckoutPaymentV1,
  type CommerceBuyerPaymentCancellationV1,
  type CommerceBuyerPaymentRefreshV1,
  type RefreshCommerceBuyerPaymentV1,
  parseCreateCommerceBuyerPaymentSessionV1 as parseCreateCommerceBuyerPaymentSessionV1Record,
  parseReconcileCommerceBuyerPaymentV1 as parseReconcileCommerceBuyerPaymentV1Record,
  parseCommerceBuyerPaymentSessionV1 as parseCommerceBuyerPaymentSessionV1Record,
} from "@kiji-kinetics/commerce-contracts/records/api-payment-session";
import { decodeRecord } from "./entity-plane/record-decoding.ts";

export type CommercePaymentMoneyV1 = Readonly<{
  amountMinor: number;
  currency: string;
}>;

export type CommercePaymentPublicConfigurationV1 =
  | Readonly<{
      provider: "stripe_online";
      clientSecret: string;
      publishableKey: string;
      connectedAccountId: string;
    }>
  | Readonly<{
      provider: "gmo_pg_online";
      shopId: string;
    }>
  | Readonly<{
      provider: "square_online";
      applicationId: string;
      locationId: string;
      environment: PaymentEnvironment;
    }>
  | Readonly<{
      provider: "komoju_online";
      publishableKey: string;
      sessionId: string;
    }>;

export type CommercePaymentPublicSessionV1 =
  | Readonly<{
      kind: "embedded_public_session";
      providerSessionReference: string;
      publicConfiguration: CommercePaymentPublicConfigurationV1;
      expiresAt: string;
    }>
  | Readonly<{
      kind: "hosted_redirect";
      providerSessionReference: string;
      redirectUrl: string;
      returnUrl: string;
      expiresAt: string;
    }>
  | Readonly<{
      kind: "voucher";
      providerSessionReference: string;
      payBy: string;
      instructionsUrl: string | null;
      codes: Readonly<{
        stores: CommerceKonbiniStoreV1[];
        paymentCode: string | null;
        confirmationCode: string | null;
      }>[];
    }>
  | Readonly<{
      kind: "bank_details";
      providerSessionReference: string;
      payBy: string | null;
      instructionsUrl: string | null;
      bankName: string;
      branchName: string;
      accountType: string;
      accountNumber: string;
      accountHolder: string;
    }>;

export type CommercePaymentSessionResultV1 =
  | Readonly<{
      schemaVersion: "commerce.payment-session-result.v1";
      kind: "ready";
      paymentAttemptId: string;
      session: CommercePaymentPublicSessionV1;
    }>
  | Readonly<{
      schemaVersion: "commerce.payment-session-result.v1";
      kind: "unavailable";
      reason: string;
      retryAfter: string;
    }>;

export type CommerceInPersonCollectionSessionV1 =
  | Readonly<{
      kind: "server_terminal_checkout";
      providerCheckoutReference: string;
      deviceId: string;
      expiresAt: string;
    }>
  | Readonly<{
      kind: "gateway_terminal_checkout";
      gatewayId: string;
      deviceSourceKey: string;
      expiresAt: string;
    }>
  | Readonly<{
      kind: "client_app_handoff";
      app: "square_point_of_sale";
      clientId: string;
      locationId: string;
      amountMinor: number;
      currency: string;
      tenderTypes: ("CREDIT_CARD" | "PAYPAY")[];
      handoffReference: string;
      note: string;
      expiresAt: string;
    }>;

export type CommerceInPersonCollectionResultV1 =
  | Readonly<{
      schemaVersion: "commerce.in-person-collection-result.v1";
      kind: "ready";
      paymentAttemptId: string;
      session: CommerceInPersonCollectionSessionV1;
    }>
  | Readonly<{
      schemaVersion: "commerce.in-person-collection-result.v1";
      kind: "unavailable";
      reason: string;
      retryAfter: string;
    }>;

export type CommercePaymentClientConfirmationV1 =
  | Readonly<{ kind: "provider_ui_completed" }>
  | Readonly<{ kind: "square_source_token"; sourceToken: string }>;

export type CommercePaymentRefundResultV1 =
  | Readonly<{
      schemaVersion: "commerce.payment-refund-result.v1";
      kind: "refunded";
      providerRefundReference: string;
      money: CommercePaymentMoneyV1;
      refundedAt: string;
    }>
  | Readonly<{
      schemaVersion: "commerce.payment-refund-result.v1";
      kind: "processing";
      reconciliationIdentity: string;
      reconcileAfter: string;
    }>
  | Readonly<{
      schemaVersion: "commerce.payment-refund-result.v1";
      kind: "rejected";
      reason: string;
    }>
  | Readonly<{
      schemaVersion: "commerce.payment-refund-result.v1";
      kind: "indeterminate";
      reconciliationIdentity: string;
      reconcileAfter: string;
    }>;

export type CommerceBuyerPayerV1 = Readonly<{
  familyName?: string;
  givenName?: string;
  familyNameKana?: string;
  givenNameKana?: string;
  email?: string;
  phone?: string;
  konbiniStore?: CommerceKonbiniStoreV1;
}>;

export type CreateCommerceBuyerPaymentSessionV1 = Readonly<{
  schemaVersion: "commerce.create-buyer-payment-session.v1";
  idempotencyKey: string;
  checkoutRevision: number;
  quoteDigest: string;
  returnUrl: string;
  method?: CommercePaymentMethodV1;
  payer?: CommerceBuyerPayerV1;
}>;

export type ReconcileCommerceBuyerPaymentV1 = Readonly<{
  schemaVersion: "commerce.reconcile-buyer-payment.v1";
  idempotencyKey: string;
  checkoutRevision: number;
  quoteDigest: string;
  confirmation: CommercePaymentClientConfirmationV1;
}>;

export type CommerceBuyerPaymentSessionV1 =
  | Readonly<{
      schemaVersion: "commerce.buyer-payment-session.v1";
      state: "ready";
      checkoutId: string;
      checkoutRevision: number;
      paymentAttemptId: string;
      session: CommercePaymentPublicSessionV1;
    }>
  | Readonly<{
      schemaVersion: "commerce.buyer-payment-session.v1";
      state: "unavailable";
      checkoutId: string;
      retryAfter: string;
    }>;

export function parseCreateBuyerPaymentSessionCommand(
  raw: unknown,
): CreateCommerceBuyerPaymentSessionV1 {
  return decodeRecord(parseCreateCommerceBuyerPaymentSessionV1Record, raw);
}

export function parseReconcileBuyerPaymentCommand(
  raw: unknown,
): ReconcileCommerceBuyerPaymentV1 {
  return decodeRecord(parseReconcileCommerceBuyerPaymentV1Record, raw);
}

// A change of method (Plan 98): the buyer ends a payment that waits.
export type {
  CancelCommerceBuyerPaymentV1,
  CommerceBuyerPaymentCancellationV1,
};

export function parseCancelBuyerPaymentCommand(
  raw: unknown,
): CancelCommerceBuyerPaymentV1 {
  return decodeRecord(parseCancelCommerceBuyerPaymentV1, raw);
}

export function parseBuyerPaymentCancellation(
  raw: unknown,
): CommerceBuyerPaymentCancellationV1 {
  return decodeRecord(parseCommerceBuyerPaymentCancellationV1, raw);
}

export type {
  CommerceBuyerCheckoutPaymentV1,
  CommerceBuyerPaymentRefreshV1,
  RefreshCommerceBuyerPaymentV1,
};

/** Where the payment of a buyer's checkout stands, for the payment frame. */
export function parseBuyerCheckoutPayment(
  raw: unknown,
): CommerceBuyerCheckoutPaymentV1 {
  return decodeRecord(parseCommerceBuyerCheckoutPaymentV1, raw);
}

export function parseRefreshBuyerPaymentCommand(
  raw: unknown,
): RefreshCommerceBuyerPaymentV1 {
  return decodeRecord(parseRefreshCommerceBuyerPaymentV1, raw);
}

export function parseBuyerPaymentRefresh(
  raw: unknown,
): CommerceBuyerPaymentRefreshV1 {
  return decodeRecord(parseCommerceBuyerPaymentRefreshV1, raw);
}

export function parseBuyerPaymentSession(
  raw: unknown,
): CommerceBuyerPaymentSessionV1 {
  return decodeRecord(parseCommerceBuyerPaymentSessionV1Record, raw);
}
