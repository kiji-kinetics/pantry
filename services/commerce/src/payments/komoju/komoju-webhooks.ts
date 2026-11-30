// KOMOJU's webhooks for one payment binding (Plan 98). KOMOJU signs the raw
// body with HMAC-SHA256 (hex, `x-komoju-signature`) and signs no time, so a
// replayed event must not decide anything: a valid `payment.*` event only
// asks the merchant's object to settle the attempt that it names, and the
// settlement reads the payment from KOMOJU first.
import { createHmac, timingSafeEqual } from "node:crypto";

import { isRecord } from "@purin-labs/std";

import type { KomojuPaymentAccounts } from "./komoju-accounts.ts";

export type KomojuWebhookResult =
  | Readonly<{ status: 200; body: Readonly<{ received: true; state: string }> }>
  | Readonly<{ status: 400 | 404 | 500; body: Readonly<{ message: string }> }>;

/** Whether `signature` is KOMOJU's signature of `body` with `secret`. */
function komojuSignatureValid(
  body: string,
  signature: string | null,
  secret: string,
): boolean {
  if (signature === null || !/^[0-9a-f]{64}$/iu.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

/**
 * Checks a webhook of a binding and settles the attempt that a `payment.*`
 * event names. An event that is not a payment, or a payment of another
 * binding or of no Commerce attempt, is acknowledged and changes nothing. A
 * settlement that fails answers 500, so KOMOJU sends the event again.
 */
export async function receiveKomojuWebhook(
  deps: Readonly<{
    accounts: KomojuPaymentAccounts;
    settle: (
      merchantId: string,
      paymentAttemptId: string,
    ) => Promise<Readonly<{ state: string }>>;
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
    return { status: 200, body: { received: true, state: settled.state } };
  } catch (error) {
    console.warn(
      "commerce.komoju_webhook_failed",
      error instanceof Error ? error.name : "unknown",
    );
    return { status: 500, body: { message: "Settlement failed" } };
  }
}
