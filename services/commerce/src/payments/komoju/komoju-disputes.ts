// KOMOJU's chargeback notifications for the payments that Commerce runs
// (Plan 98 Slice 3). A `chargeback_request.*` event names the dispute and its
// payment. The webhook reads that payment from KOMOJU, whose
// `external_order_num` names the attempt, and the merchant's object records
// the dispute on the attempt's payment, as it does for Stripe. KOMOJU's field
// names come from KOMOJU's public docs and the old Seams rail; no test account
// proved them yet.
import type { PaymentDisputeLifecycle } from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

export type KomojuDisputeObservation = Readonly<{
  eventId: string;
  providerDisputeReference: string;
  providerPaymentReference: string;
  /** The disputed amount in yen, when the event names one. */
  amountMinor: number | undefined;
  reason: string;
  lifecycle: PaymentDisputeLifecycle;
}>;

const WON = new Set(["won", "merchant_won", "rejected"]);
const LOST = new Set(["lost", "merchant_lost", "accepted", "refunded"]);

/** Whether an event is a chargeback, whatever its other fields hold. */
export function isKomojuDisputeEvent(event: unknown): boolean {
  return (
    isRecord(event) &&
    typeof event.type === "string" &&
    event.type.startsWith("chargeback_request.")
  );
}

/**
 * The dispute of a chargeback event, or undefined when the event lacks the
 * dispute or the payment. A closed status or a `.won` / `.lost` event closes
 * the dispute; an open one needs an answer when KOMOJU names a due time,
 * else it is under review.
 */
export function parseKomojuDisputeEvent(
  event: unknown,
  receivedAt: string,
): KomojuDisputeObservation | undefined {
  if (!isKomojuDisputeEvent(event) || !isRecord(event)) return undefined;
  const data = isRecord(event.data) ? event.data : {};
  const eventId = reference(event.id);
  const providerDisputeReference = reference(data.id);
  const providerPaymentReference = reference(data.payment_id);
  if (
    eventId === undefined ||
    providerDisputeReference === undefined ||
    providerPaymentReference === undefined
  )
    return undefined;
  const observedAt = timestamp(event.created_at) ?? receivedAt;
  const status = `${String(event.type).slice("chargeback_request.".length)} ${
    typeof data.status === "string" ? data.status : ""
  }`
    .trim()
    .split(/\s+/u);
  const dueAt =
    timestamp(data.response_due_at) ??
    timestamp(data.due_at) ??
    timestamp(data.respond_by);
  const lifecycle: PaymentDisputeLifecycle = status.some((word) =>
    WON.has(word),
  )
    ? { state: "won", resolvedAt: observedAt }
    : status.some((word) => LOST.has(word))
      ? { state: "lost", resolvedAt: observedAt }
      : dueAt !== undefined && Date.parse(dueAt) > Date.parse(observedAt)
        ? { state: "action_required", observedAt, responseDueAt: dueAt }
        : { state: "under_review", observedAt };
  const amount = data.amount;
  return {
    eventId,
    providerDisputeReference,
    providerPaymentReference,
    amountMinor:
      typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0
        ? amount
        : undefined,
    reason: reasonText(data.reason),
    lifecycle,
  };
}

function reference(raw: unknown): string | undefined {
  return typeof raw === "string" &&
    raw.length > 0 &&
    raw.length <= 255 &&
    raw === raw.trim()
    ? raw
    : undefined;
}

function timestamp(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
}

function reasonText(raw: unknown): string {
  if (typeof raw !== "string") return "chargeback";
  const text = raw.normalize("NFKC").trim();
  return text.length > 0 && text.length <= 512 ? text : "chargeback";
}
