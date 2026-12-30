import { createHmac, timingSafeEqual } from "node:crypto";

import { isRecord } from "@kiji-kinetics/std";

import type { KomojuPaymentAccounts } from "./komoju-accounts.ts";
import {
  isKomojuDisputeEvent,
  parseKomojuDisputeEvent,
  type KomojuDisputeObservation,
} from "./komoju-disputes.ts";

export type KomojuDisputeOfAttempt = KomojuDisputeObservation &
  Readonly<{ paymentAttemptId: string; amountMinor: number }>;

export type KomojuWebhookResult =
  | Readonly<{ status: 200; body: Readonly<{ received: true; state: string }> }>
  | Readonly<{ status: 400 | 404 | 500; body: Readonly<{ message: string }> }>;

function komojuSignatureValid(
  body: string,
  signature: string | null,
  secret: string,
): boolean {
  if (signature === null || !/^[0-9a-f]{64}$/iu.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

export async function receiveKomojuWebhook(
  deps: Readonly<{
    accounts: KomojuPaymentAccounts;
    settle: (
      merchantId: string,
      paymentAttemptId: string,
    ) => Promise<Readonly<{ state: string }>>;
    observeDispute: (
      merchantId: string,
      dispute: KomojuDisputeOfAttempt,
    ) => Readonly<{ outcome: string }>;
  }>,
  merchantId: string,
  paymentProviderBindingId: string,
  body: string,
  signature: string | null,
): Promise<KomojuWebhookResult> {
  const secret = deps.accounts.webhookSecret(
    merchantId,
    paymentProviderBindingId,
  );
  if (secret === undefined)
    return { status: 404, body: { message: "KOMOJU account not found" } };
  if (!komojuSignatureValid(body, signature, secret))
    return { status: 400, body: { message: "Invalid KOMOJU signature" } };
  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return { status: 400, body: { message: "Invalid KOMOJU event" } };
  }
  if (isKomojuDisputeEvent(event))
    return receiveDispute(
      deps,
      merchantId,
      paymentProviderBindingId,
      parseKomojuDisputeEvent(event, deps.accounts.now()),
    );
  const data = isRecord(event) && isRecord(event.data) ? event.data : {};
  const paymentAttemptId = data.external_order_num;
  if (
    !isRecord(event) ||
    typeof event.type !== "string" ||
    !event.type.startsWith("payment.") ||
    typeof paymentAttemptId !== "string" ||
    deps.accounts.bindingOfPayment(merchantId, paymentAttemptId) !==
      paymentProviderBindingId
  )
    return { status: 200, body: { received: true, state: "ignored" } };
  try {
    const settled = await deps.settle(merchantId, paymentAttemptId);
    if (settled.state === "unanswered")
      return { status: 500, body: { message: "Settlement failed" } };
    return { status: 200, body: { received: true, state: settled.state } };
  } catch (error) {
    console.warn(
      "commerce.komoju_webhook_failed",
      error instanceof Error ? error.name : "unknown",
    );
    return { status: 500, body: { message: "Settlement failed" } };
  }
}

async function receiveDispute(
  deps: Parameters<typeof receiveKomojuWebhook>[0],
  merchantId: string,
  paymentProviderBindingId: string,
  dispute: KomojuDisputeObservation | undefined,
): Promise<KomojuWebhookResult> {
  if (dispute === undefined)
    return { status: 200, body: { received: true, state: "ignored" } };
  const read = await deps.accounts.readPayment(
    merchantId,
    paymentProviderBindingId,
    dispute.providerPaymentReference,
  );
  if (read?.kind === "unavailable" || read === undefined)
    return { status: 500, body: { message: "KOMOJU payment unavailable" } };
  const payment = read.kind === "ok" ? read.body : {};
  const paymentAttemptId = payment.external_order_num;
  if (
    typeof paymentAttemptId !== "string" ||
    payment.id !== dispute.providerPaymentReference ||
    deps.accounts.bindingOfPayment(merchantId, paymentAttemptId) !==
      paymentProviderBindingId
  )
    return { status: 200, body: { received: true, state: "ignored" } };
  const amountMinor = dispute.amountMinor ?? payment.amount;
  if (typeof amountMinor !== "number")
    return { status: 200, body: { received: true, state: "ignored" } };
  const result = deps.observeDispute(merchantId, {
    ...dispute,
    paymentAttemptId,
    amountMinor,
  });
  return {
    status: 200,
    body: {
      received: true,
      state: result.outcome === "rejected" ? "refused" : "recorded",
    },
  };
}
