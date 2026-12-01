import type {
  Money,
  PaymentDispute,
  PaymentDisputeLifecycle,
} from "@kiji-kinetics/commerce-contracts";
import { decodeRecord } from "./entity-plane/record-decoding.ts";
import {
  parseCommercePaymentDisputesV1,
  parseObserveCommercePaymentDisputeV1 as parseObserveCommercePaymentDisputeV1Record,
  parseWirePaymentDispute as parsePaymentDisputeRecord,
  type CommercePaymentDisputesV1,
} from "@kiji-kinetics/commerce-contracts/records/api-payment-dispute";
import {
  parseCommerceUnplacedCaptureV1,
  parseCommerceUnplacedCapturesV1,
  type CommerceUnplacedCaptureV1,
  type CommerceUnplacedCapturesV1,
  type ResolveCommerceUnplacedCaptureV1,
} from "@kiji-kinetics/commerce-contracts/records/api-unplaced-captures";

// The payments that need staff (Plan 98): disputes, and captures that placed
// no order.
export type {
  CommercePaymentDisputesV1,
  CommerceUnplacedCaptureV1,
  CommerceUnplacedCapturesV1,
  ResolveCommerceUnplacedCaptureV1,
};

export type ObserveCommercePaymentDisputeV1 = Readonly<{
  schemaVersion: "commerce.observe-payment-dispute.v1";
  organisationId: string;
  merchantId: string;
  providerDeliveryId: string;
  receivedAt: string;
  checkoutId: string;
  paymentAttemptId: string;
  providerPaymentReference: string;
  providerDisputeReference: string;
  amount: Money;
  reason: string;
  evidenceReferences: readonly string[];
  lifecycle: PaymentDisputeLifecycle;
}>;

export function parseObservePaymentDisputeCommand(
  raw: unknown,
): ObserveCommercePaymentDisputeV1 {
  return decodeRecord(parseObserveCommercePaymentDisputeV1Record, raw);
}

export function parsePaymentDispute(raw: unknown): PaymentDispute {
  return decodeRecord(parsePaymentDisputeRecord, raw);
}

export function parsePaymentDisputes(raw: unknown): CommercePaymentDisputesV1 {
  return decodeRecord(parseCommercePaymentDisputesV1, raw);
}

export function parseUnplacedCaptures(
  raw: unknown,
): CommerceUnplacedCapturesV1 {
  return decodeRecord(parseCommerceUnplacedCapturesV1, raw);
}

export function parseUnplacedCapture(raw: unknown): CommerceUnplacedCaptureV1 {
  return decodeRecord(parseCommerceUnplacedCaptureV1, raw);
}
