import type { PaymentDisputeLifecycle } from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

export type KomojuDisputeObservation = Readonly<{
  eventId: string;
  providerDisputeReference: string;
  providerPaymentReference: string;
  amountMinor: number | undefined;
  reason: string;
  lifecycle: PaymentDisputeLifecycle;
}>;

const WON = new Set(["won", "merchant_won", "rejected"]);
const LOST = new Set(["lost", "merchant_lost", "accepted", "refunded"]);

export function isKomojuDisputeEvent(event: unknown): boolean {
  return (
    isRecord(event) &&
    typeof event.type === "string" &&
    event.type.startsWith("chargeback_request.")
  );
}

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
