import { isNormalizedText, isRecord } from "@kiji-kinetics/std";
import { neededByDateInput } from "./needed-by";

/**
 * A delivery that this tab sent and that has no answer yet: its number, the
 * key of its request and the change that the request held. The engine
 * records one line of one delivery number one time.
 */
export type SentDelivery = Readonly<{
  number: string;
  key: string;
  change: string;
}>;

export type DeliveryScope = Readonly<{
  userId: string;
  organisationId: string;
  positionId: string;
}>;

/** The number that Pantry gives a delivery: its day and six random signs. */
export function newDeliveryNumber(now: Date): string {
  const day = neededByDateInput(now).replaceAll("-", "");
  return `${day}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
}

/**
 * The delivery that this tab sent and that has no answer yet. A form that
 * opens again sends the same number, so the engine records it one time.
 */
export function unansweredDelivery(scope: DeliveryScope): SentDelivery | null {
  const stored = sessionStorage.getItem(storageKey(scope));
  if (stored === null) return null;
  const raw: unknown = JSON.parse(stored);
  return isRecord(raw) &&
    isNormalizedText(raw.number) &&
    isNormalizedText(raw.key) &&
    typeof raw.change === "string"
    ? { number: raw.number, key: raw.key, change: raw.change }
    : null;
}

export function keepDelivery(
  scope: DeliveryScope,
  delivery: SentDelivery,
): void {
  sessionStorage.setItem(storageKey(scope), JSON.stringify(delivery));
}

export function forgetDelivery(scope: DeliveryScope): void {
  sessionStorage.removeItem(storageKey(scope));
}

function storageKey(scope: DeliveryScope): string {
  return `pantry:inventory-delivery:${JSON.stringify([scope.userId, scope.organisationId, scope.positionId])}`;
}
